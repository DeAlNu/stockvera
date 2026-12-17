package finance

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

type MarginSummary struct {
	FromDate          string          `json:"from_date"`
	ToDate            string          `json:"to_date"`
	OrderCount        int             `json:"order_count"`
	GrossRevenue      decimal.Decimal `json:"gross_revenue"`
	NetRevenue        decimal.Decimal `json:"net_revenue"`
	TotalTaxCollected decimal.Decimal `json:"total_tax_collected"`
	TotalCOGS         decimal.Decimal `json:"total_cogs"`
	GrossProfit       decimal.Decimal `json:"gross_profit"`
	GrossMarginPct    decimal.Decimal `json:"gross_margin_pct"`
}

type ABCItem struct {
	ProductID       uuid.UUID       `json:"product_id"`
	SKU             string          `json:"sku"`
	Name            string          `json:"name"`
	CategoryName    string          `json:"category_name"`
	BaseUomCode     string          `json:"base_uom_code"`
	QtySoldBase     decimal.Decimal `json:"qty_sold_base"`
	NetRevenue      decimal.Decimal `json:"net_revenue"`
	TotalCOGS       decimal.Decimal `json:"total_cogs"`
	GrossProfit     decimal.Decimal `json:"gross_profit"`
	RevenueSharePct decimal.Decimal `json:"revenue_share_pct"`
	CumulativePct   decimal.Decimal `json:"cumulative_pct"`
	ABCClass        string          `json:"abc_class"`
}

type MarginAndABCReport struct {
	Summary MarginSummary `json:"summary"`
	Items   []ABCItem     `json:"items"`
}

type CoretaxTaxRow struct {
	TaxCode          string          `json:"tax_code"`
	TaxName          string          `json:"tax_name"`
	StatutoryRate    decimal.Decimal `json:"statutory_rate"`
	DPPFactor        decimal.Decimal `json:"dpp_factor"`
	EffectiveRate    decimal.Decimal `json:"effective_rate"`
	InvoiceCount     int             `json:"invoice_count"`
	DPPAmount        decimal.Decimal `json:"dpp_amount"`
	DPPOtherValAmt   decimal.Decimal `json:"dpp_other_val_amount"`
	TaxAmount        decimal.Decimal `json:"tax_amount"`
	GrossTotal       decimal.Decimal `json:"gross_total"`
}

type CoretaxRecapReport struct {
	FromDate         string          `json:"from_date"`
	ToDate           string          `json:"to_date"`
	TotalInvoices    int             `json:"total_invoices"`
	TotalDPP         decimal.Decimal `json:"total_dpp"`
	TotalDPPOtherVal decimal.Decimal `json:"total_dpp_other_val"`
	TotalTax         decimal.Decimal `json:"total_tax"`
	TotalGross       decimal.Decimal `json:"total_gross"`
	Profiles         []CoretaxTaxRow `json:"profiles"`
}

// GetMarginAndABCReport computes exact decimal revenue, COGS, margin, and Pareto ABC ranking.
func (s *Service) GetMarginAndABCReport(ctx context.Context, tenantID uuid.UUID, from, to time.Time) (MarginAndABCReport, error) {
	var rep MarginAndABCReport
	rep.Summary = MarginSummary{
		FromDate:          from.UTC().Format("2006-01-02"),
		ToDate:            to.UTC().Format("2006-01-02"),
		GrossRevenue:      decimal.Zero.Round(2),
		NetRevenue:        decimal.Zero.Round(2),
		TotalTaxCollected: decimal.Zero.Round(2),
		TotalCOGS:         decimal.Zero.Round(2),
		GrossProfit:       decimal.Zero.Round(2),
		GrossMarginPct:    decimal.Zero.Round(2),
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var ordCount int
		var grossRev, dppAmt, taxAmt decimal.Decimal
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*),
			       COALESCE(SUM(grand_total), 0),
			       COALESCE(SUM(dpp_amount), 0),
			       COALESCE(SUM(tax_amount), 0)
			FROM sales_orders
			WHERE tenant_id = $1
			  AND status = 'COMPLETED'
			  AND occurred_at >= $2
			  AND occurred_at <= $3
		`, tenantID, from, to).Scan(&ordCount, &grossRev, &dppAmt, &taxAmt); err != nil {
			return fmt.Errorf("aggregate order totals: %w", err)
		}

		rep.Summary.OrderCount = ordCount
		rep.Summary.GrossRevenue = grossRev.Round(2)
		rep.Summary.TotalTaxCollected = taxAmt.Round(2)

		rows, err := tx.Query(ctx, `
			SELECT p.id, p.sku, p.name, p.category_name, p.base_uom_code,
			       COALESCE(SUM(soi.qty_base), 0) AS qty_sold_base,
			       COALESCE(SUM(soi.line_total - soi.tax_amount), 0) AS net_revenue,
			       COALESCE(SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0) AS total_cogs
			FROM sales_order_items soi
			JOIN sales_orders so ON so.id = soi.sales_order_id
			JOIN products p ON p.id = soi.product_id
			WHERE soi.tenant_id = $1
			  AND so.status = 'COMPLETED'
			  AND so.occurred_at >= $2
			  AND so.occurred_at <= $3
			GROUP BY p.id, p.sku, p.name, p.category_name, p.base_uom_code
		`, tenantID, from, to)
		if err != nil {
			return fmt.Errorf("query item margin breakdown: %w", err)
		}
		defer rows.Close()

		var totalNet, totalCOGS decimal.Decimal
		var items []ABCItem
		for rows.Next() {
			var it ABCItem
			if err := rows.Scan(
				&it.ProductID, &it.SKU, &it.Name, &it.CategoryName, &it.BaseUomCode,
				&it.QtySoldBase, &it.NetRevenue, &it.TotalCOGS,
			); err != nil {
				return err
			}
			it.QtySoldBase = it.QtySoldBase.Round(4)
			it.NetRevenue = it.NetRevenue.Round(2)
			it.TotalCOGS = it.TotalCOGS.Round(2)
			it.GrossProfit = it.NetRevenue.Sub(it.TotalCOGS).Round(2)
			totalNet = totalNet.Add(it.NetRevenue)
			totalCOGS = totalCOGS.Add(it.TotalCOGS)
			items = append(items, it)
		}
		if err := rows.Err(); err != nil {
			return err
		}

		// Sort descending by NetRevenue, breaking ties cleanly by SKU.
		sort.Slice(items, func(i, j int) bool {
			if !items[i].NetRevenue.Equal(items[j].NetRevenue) {
				return items[i].NetRevenue.GreaterThan(items[j].NetRevenue)
			}
			return items[i].SKU < items[j].SKU
		})

		hundred := decimal.NewFromInt(100)
		classALimit := decimal.NewFromInt(80)
		classBLimit := decimal.NewFromInt(95)
		cumulative := decimal.Zero

		for idx := range items {
			if totalNet.GreaterThan(decimal.Zero) {
				share := items[idx].NetRevenue.Div(totalNet).Mul(hundred).Round(2)
				cumulative = cumulative.Add(share).Round(2)
				if idx == len(items)-1 && cumulative.LessThan(hundred) {
					cumulative = hundred.Round(2)
				}
				items[idx].RevenueSharePct = share
				items[idx].CumulativePct = cumulative
			} else {
				items[idx].RevenueSharePct = decimal.Zero.Round(2)
				items[idx].CumulativePct = decimal.Zero.Round(2)
			}

			switch {
			case items[idx].CumulativePct.LessThanOrEqual(classALimit) || idx == 0:
				items[idx].ABCClass = "A"
			case items[idx].CumulativePct.LessThanOrEqual(classBLimit):
				items[idx].ABCClass = "B"
			default:
				items[idx].ABCClass = "C"
			}
		}

		if totalNet.IsZero() && dppAmt.GreaterThan(decimal.Zero) {
			totalNet = dppAmt
		}
		rep.Summary.NetRevenue = totalNet.Round(2)
		rep.Summary.TotalCOGS = totalCOGS.Round(2)
		rep.Summary.GrossProfit = totalNet.Sub(totalCOGS).Round(2)
		if totalNet.GreaterThan(decimal.Zero) {
			rep.Summary.GrossMarginPct = rep.Summary.GrossProfit.Div(totalNet).Mul(hundred).Round(2)
		}
		rep.Items = items
		return nil
	})
	return rep, err
}

// GetCoretaxPPNRecap aggregates Indonesian PMK 131/2024 DPP 11/12 & PPN figures by tax profile.
func (s *Service) GetCoretaxPPNRecap(ctx context.Context, tenantID uuid.UUID, from, to time.Time) (CoretaxRecapReport, error) {
	rep := CoretaxRecapReport{
		FromDate:         from.UTC().Format("2006-01-02"),
		ToDate:           to.UTC().Format("2006-01-02"),
		TotalDPP:         decimal.Zero.Round(2),
		TotalDPPOtherVal: decimal.Zero.Round(2),
		TotalTax:         decimal.Zero.Round(2),
		TotalGross:       decimal.Zero.Round(2),
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT tp.code, tp.name, tp.statutory_rate, tp.dpp_factor, tp.effective_rate,
			       COUNT(DISTINCT so.id) AS invoice_count,
			       COALESCE(SUM(soi.line_total - soi.tax_amount), 0) AS dpp_amount,
			       COALESCE(SUM(ROUND((soi.line_total - soi.tax_amount) * tp.dpp_factor, 2)), 0) AS dpp_other_val_amount,
			       COALESCE(SUM(soi.tax_amount), 0) AS tax_amount,
			       COALESCE(SUM(soi.line_total), 0) AS gross_total
			FROM sales_order_items soi
			JOIN sales_orders so ON so.id = soi.sales_order_id
			JOIN products p ON p.id = soi.product_id
			JOIN tax_profiles tp ON tp.id = p.tax_profile_id
			WHERE soi.tenant_id = $1
			  AND so.status = 'COMPLETED'
			  AND so.occurred_at >= $2
			  AND so.occurred_at <= $3
			GROUP BY tp.code, tp.name, tp.statutory_rate, tp.dpp_factor, tp.effective_rate
			ORDER BY tp.code ASC
		`, tenantID, from, to)
		if err != nil {
			return fmt.Errorf("query coretax ppn recap: %w", err)
		}
		defer rows.Close()

		var totalInv int
		for rows.Next() {
			var row CoretaxTaxRow
			if err := rows.Scan(
				&row.TaxCode, &row.TaxName, &row.StatutoryRate, &row.DPPFactor, &row.EffectiveRate,
				&row.InvoiceCount, &row.DPPAmount, &row.DPPOtherValAmt, &row.TaxAmount, &row.GrossTotal,
			); err != nil {
				return err
			}
			row.DPPAmount = row.DPPAmount.Round(2)
			row.DPPOtherValAmt = row.DPPOtherValAmt.Round(2)
			row.TaxAmount = row.TaxAmount.Round(2)
			row.GrossTotal = row.GrossTotal.Round(2)
			rep.TotalDPP = rep.TotalDPP.Add(row.DPPAmount).Round(2)
			rep.TotalDPPOtherVal = rep.TotalDPPOtherVal.Add(row.DPPOtherValAmt).Round(2)
			rep.TotalTax = rep.TotalTax.Add(row.TaxAmount).Round(2)
			rep.TotalGross = rep.TotalGross.Add(row.GrossTotal).Round(2)
			totalInv += row.InvoiceCount
			rep.Profiles = append(rep.Profiles, row)
		}
		rep.TotalInvoices = totalInv
		return rows.Err()
	})
	return rep, err
}

// RenderCoretaxCSV formats the PMK 131/2024 recap into UTF-8 CSV for Coretax upload preparation.
func RenderCoretaxCSV(rep CoretaxRecapReport) ([]byte, error) {
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	if err := w.Write([]string{
		"from_date", "to_date", "tax_code", "tax_name",
		"statutory_rate", "dpp_factor", "effective_rate",
		"invoice_count", "dpp_amount", "dpp_other_val_amount", "tax_amount", "gross_total",
	}); err != nil {
		return nil, err
	}
	for _, p := range rep.Profiles {
		if err := w.Write([]string{
			rep.FromDate,
			rep.ToDate,
			p.TaxCode,
			p.TaxName,
			p.StatutoryRate.StringFixed(4),
			p.DPPFactor.StringFixed(6),
			p.EffectiveRate.StringFixed(4),
			fmt.Sprintf("%d", p.InvoiceCount),
			p.DPPAmount.StringFixed(2),
			p.DPPOtherValAmt.StringFixed(2),
			p.TaxAmount.StringFixed(2),
			p.GrossTotal.StringFixed(2),
		}); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}
