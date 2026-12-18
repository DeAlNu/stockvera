package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

type DashboardKPIs struct {
	TotalSKUs           int             `json:"total_skus"`
	TotalValuation      decimal.Decimal `json:"total_valuation"`
	RevenuePeriod       decimal.Decimal `json:"revenue_period"`
	GrossProfitPeriod   decimal.Decimal `json:"gross_profit_period"`
	GrossMarginPct      decimal.Decimal `json:"gross_margin_pct"`
	OrdersPeriod        int             `json:"orders_period"`
	LowStockCount       int             `json:"low_stock_count"`
	OutOfStockCount     int             `json:"out_of_stock_count"`
	CriticalExpiryCount int             `json:"critical_expiry_count"`
	NearExpiryCount     int             `json:"near_expiry_count"`
	InTransitCount      int             `json:"in_transit_count"`
}

type SmartSignal struct {
	Code     string `json:"code"`
	Severity string `json:"severity"` // CRITICAL | WARNING | INFO | HEALTHY
	TitleEN  string `json:"title_en"`
	TitleID  string `json:"title_id"`
	DetailEN string `json:"detail_en"`
	DetailID string `json:"detail_id"`
	Count    int    `json:"count"`
	Href     string `json:"href"`
}

type DailySalesPoint struct {
	Date    string          `json:"date"`
	Revenue decimal.Decimal `json:"revenue"`
	Profit  decimal.Decimal `json:"profit"`
	Orders  int             `json:"orders"`
}

type CategoryValuation struct {
	Category  string          `json:"category"`
	Valuation decimal.Decimal `json:"valuation"`
	SKUCount  int             `json:"sku_count"`
	TotalQty  decimal.Decimal `json:"total_qty"`
}

type LocationValuation struct {
	LocationCode string          `json:"location_code"`
	LocationName string          `json:"location_name"`
	Valuation    decimal.Decimal `json:"valuation"`
	SKUCount     int             `json:"sku_count"`
}

type MovementSummary struct {
	TxType      string          `json:"tx_type"`
	Count       int             `json:"count"`
	TotalQtyAbs decimal.Decimal `json:"total_qty_abs"`
}

type DashboardSummary struct {
	Days                int                 `json:"days"`
	FromDate            string              `json:"from_date"`
	ToDate              string              `json:"to_date"`
	KPIs                DashboardKPIs       `json:"kpis"`
	Alerts              []SmartSignal       `json:"alerts"`
	DailySales          []DailySalesPoint   `json:"daily_sales"`
	ValuationByCategory []CategoryValuation `json:"valuation_by_category"`
	ValuationByLocation []LocationValuation `json:"valuation_by_location"`
	MovementsByType     []MovementSummary   `json:"movements_by_type"`
}

func (s *Service) GetDashboardSummary(ctx context.Context, tenantID uuid.UUID, days int) (DashboardSummary, error) {
	if days < 7 {
		days = 7
	}
	if days > 90 {
		days = 90
	}

	now := time.Now().UTC()
	from := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).AddDate(0, 0, -(days - 1))
	to := time.Date(now.Year(), now.Month(), now.Day(), 23, 59, 59, int(time.Second-time.Nanosecond), time.UTC)

	out := DashboardSummary{
		Days:                days,
		FromDate:            from.Format("2006-01-02"),
		ToDate:              to.Format("2006-01-02"),
		KPIs:                DashboardKPIs{TotalValuation: decimal.Zero.Round(2), RevenuePeriod: decimal.Zero.Round(2), GrossProfitPeriod: decimal.Zero.Round(2), GrossMarginPct: decimal.Zero.Round(2)},
		Alerts:              []SmartSignal{},
		DailySales:          []DailySalesPoint{},
		ValuationByCategory: []CategoryValuation{},
		ValuationByLocation: []LocationValuation{},
		MovementsByType:     []MovementSummary{},
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		// 1. Thresholds from tenant_settings (defaults match schema)
		lowWarnPct := 150
		expWarnDays := 30
		expCritDays := 7
		_ = tx.QueryRow(ctx, `
			SELECT low_stock_warn_pct, expiry_warn_days, expiry_critical_days
			FROM tenant_settings
			WHERE tenant_id = $1
		`, tenantID).Scan(&lowWarnPct, &expWarnDays, &expCritDays)

		// 2. Total SKUs & Stock Health Counts
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM products
			WHERE deleted_at IS NULL
		`).Scan(&out.KPIs.TotalSKUs); err != nil {
			return fmt.Errorf("count skus: %w", err)
		}

		if err := tx.QueryRow(ctx, `
			SELECT COALESCE(SUM(ROUND(qty_on_hand * avg_cost, 2)), 0),
			       COUNT(*) FILTER (WHERE qty_on_hand <= 0),
			       COUNT(*) FILTER (WHERE qty_on_hand > 0 AND reorder_point > 0 AND qty_on_hand <= (reorder_point * $1 / 100.0))
			FROM stock_balances
		`, lowWarnPct).Scan(&out.KPIs.TotalValuation, &out.KPIs.OutOfStockCount, &out.KPIs.LowStockCount); err != nil {
			return fmt.Errorf("balance health metrics: %w", err)
		}
		out.KPIs.TotalValuation = out.KPIs.TotalValuation.Round(2)

		// 3. Batch Expiry Alerts & In-Transit Transfers
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*) FILTER (WHERE expiry_date <= CURRENT_DATE + make_interval(days => $1)),
			       COUNT(*) FILTER (WHERE expiry_date > CURRENT_DATE + make_interval(days => $1) AND expiry_date <= CURRENT_DATE + make_interval(days => $2))
			FROM inventory_batches
			WHERE qty_remaining > 0
		`, expCritDays, expWarnDays).Scan(&out.KPIs.CriticalExpiryCount, &out.KPIs.NearExpiryCount); err != nil {
			return fmt.Errorf("expiry alert metrics: %w", err)
		}

		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM stock_transfers
			WHERE status = 'IN_TRANSIT'
		`).Scan(&out.KPIs.InTransitCount); err != nil {
			return fmt.Errorf("in-transit metrics: %w", err)
		}

		// 4. Period Sales Revenue, Profit & Daily Trend
		var netSales, totalCogs decimal.Decimal
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*),
			       COALESCE(SUM(grand_total), 0),
			       COALESCE(SUM(grand_total - tax_amount), 0)
			FROM sales_orders
			WHERE status = 'COMPLETED'
			  AND occurred_at >= $1
			  AND occurred_at <= $2
		`, from, to).Scan(&out.KPIs.OrdersPeriod, &out.KPIs.RevenuePeriod, &netSales); err != nil {
			return fmt.Errorf("period revenue summary: %w", err)
		}

		if err := tx.QueryRow(ctx, `
			SELECT COALESCE(SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0)
			FROM sales_order_items soi
			JOIN sales_orders so ON so.id = soi.sales_order_id
			WHERE so.status = 'COMPLETED'
			  AND so.occurred_at >= $1
			  AND so.occurred_at <= $2
		`, from, to).Scan(&totalCogs); err != nil {
			return fmt.Errorf("period cogs summary: %w", err)
		}

		out.KPIs.RevenuePeriod = out.KPIs.RevenuePeriod.Round(2)
		out.KPIs.GrossProfitPeriod = netSales.Sub(totalCogs).Round(2)
		if netSales.IsPositive() {
			out.KPIs.GrossMarginPct = out.KPIs.GrossProfitPeriod.Div(netSales).Mul(decimal.NewFromInt(100)).Round(2)
		}

		// 5. Daily Sales Series
		if err := func() error {
			rows, qErr := tx.Query(ctx, `
				WITH daily_orders AS (
					SELECT to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
					       COALESCE(SUM(grand_total), 0) AS revenue,
					       COALESCE(SUM(grand_total - tax_amount), 0) AS net_sales,
					       COUNT(*) AS orders
					FROM sales_orders
					WHERE status = 'COMPLETED'
					  AND occurred_at >= $1
					  AND occurred_at <= $2
					GROUP BY day_key
				),
				daily_cogs AS (
					SELECT to_char(so.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
					       COALESCE(SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0) AS cogs
					FROM sales_order_items soi
					JOIN sales_orders so ON so.id = soi.sales_order_id
					WHERE so.status = 'COMPLETED'
					  AND so.occurred_at >= $1
					  AND so.occurred_at <= $2
					GROUP BY day_key
				)
				SELECT o.day_key,
				       o.revenue,
				       o.net_sales - COALESCE(c.cogs, 0) AS profit,
				       o.orders
				FROM daily_orders o
				LEFT JOIN daily_cogs c ON c.day_key = o.day_key
				ORDER BY o.day_key ASC
			`, from, to)
			if qErr != nil {
				return qErr
			}
			defer rows.Close()

			for rows.Next() {
				var pt DailySalesPoint
				if sErr := rows.Scan(&pt.Date, &pt.Revenue, &pt.Profit, &pt.Orders); sErr != nil {
					return sErr
				}
				pt.Revenue = pt.Revenue.Round(2)
				pt.Profit = pt.Profit.Round(2)
				out.DailySales = append(out.DailySales, pt)
			}
			return rows.Err()
		}(); err != nil {
			return fmt.Errorf("daily sales trend: %w", err)
		}

		// 6. Valuation by Category
		if err := func() error {
			rows, qErr := tx.Query(ctx, `
				SELECT COALESCE(NULLIF(p.category_name, ''), 'Uncategorized') AS category,
				       COALESCE(SUM(ROUND(sb.qty_on_hand * sb.avg_cost, 2)), 0) AS valuation,
				       COUNT(DISTINCT sb.product_id) AS sku_count,
				       COALESCE(SUM(sb.qty_on_hand), 0) AS total_qty
				FROM stock_balances sb
				JOIN products p ON p.id = sb.product_id
				GROUP BY category
				ORDER BY valuation DESC, category ASC
				LIMIT 12
			`)
			if qErr != nil {
				return qErr
			}
			defer rows.Close()

			for rows.Next() {
				var cv CategoryValuation
				if sErr := rows.Scan(&cv.Category, &cv.Valuation, &cv.SKUCount, &cv.TotalQty); sErr != nil {
					return sErr
				}
				cv.Valuation = cv.Valuation.Round(2)
				cv.TotalQty = cv.TotalQty.Round(2)
				out.ValuationByCategory = append(out.ValuationByCategory, cv)
			}
			return rows.Err()
		}(); err != nil {
			return fmt.Errorf("valuation by category: %w", err)
		}

		// 7. Valuation by Location
		if err := func() error {
			rows, qErr := tx.Query(ctx, `
				SELECT l.code, l.name,
				       COALESCE(SUM(ROUND(sb.qty_on_hand * sb.avg_cost, 2)), 0) AS valuation,
				       COUNT(DISTINCT sb.product_id) AS sku_count
				FROM locations l
				LEFT JOIN stock_balances sb ON sb.location_id = l.id
				GROUP BY l.code, l.name
				ORDER BY valuation DESC, l.code ASC
			`)
			if qErr != nil {
				return qErr
			}
			defer rows.Close()

			for rows.Next() {
				var lv LocationValuation
				if sErr := rows.Scan(&lv.LocationCode, &lv.LocationName, &lv.Valuation, &lv.SKUCount); sErr != nil {
					return sErr
				}
				lv.Valuation = lv.Valuation.Round(2)
				out.ValuationByLocation = append(out.ValuationByLocation, lv)
			}
			return rows.Err()
		}(); err != nil {
			return fmt.Errorf("valuation by location: %w", err)
		}

		// 8. Stock Movements Summary (Last Period)
		if err := func() error {
			rows, qErr := tx.Query(ctx, `
				SELECT tx_type, COUNT(*), COALESCE(SUM(ABS(qty_delta)), 0)
				FROM stock_ledger
				WHERE occurred_at >= $1 AND occurred_at <= $2
				GROUP BY tx_type
				ORDER BY COUNT(*) DESC, tx_type ASC
			`, from, to)
			if qErr != nil {
				return qErr
			}
			defer rows.Close()

			for rows.Next() {
				var ms MovementSummary
				if sErr := rows.Scan(&ms.TxType, &ms.Count, &ms.TotalQtyAbs); sErr != nil {
					return sErr
				}
				ms.TotalQtyAbs = ms.TotalQtyAbs.Round(2)
				out.MovementsByType = append(out.MovementsByType, ms)
			}
			return rows.Err()
		}(); err != nil {
			return fmt.Errorf("movements summary: %w", err)
		}

		return nil
	})
	if err != nil {
		return out, err
	}

	// Build rule-based smart alert signals
	if out.KPIs.OutOfStockCount > 0 {
		out.Alerts = append(out.Alerts, SmartSignal{
			Code:     "OUT_OF_STOCK",
			Severity: "CRITICAL",
			TitleEN:  "Out-of-Stock Positions",
			TitleID:  "Stok Kosong (Habis)",
			DetailEN: fmt.Sprintf("%d SKU-location pairs have 0 or negative stock.", out.KPIs.OutOfStockCount),
			DetailID: fmt.Sprintf("%d posisi SKU di lokasi bersaldo 0 atau minus.", out.KPIs.OutOfStockCount),
			Count:    out.KPIs.OutOfStockCount,
			Href:     "/inventory",
		})
	}
	if out.KPIs.CriticalExpiryCount > 0 {
		out.Alerts = append(out.Alerts, SmartSignal{
			Code:     "CRITICAL_EXPIRY",
			Severity: "CRITICAL",
			TitleEN:  "Critical Batch Expiry",
			TitleID:  "Kedaluwarsa Kritis (FEFO)",
			DetailEN: fmt.Sprintf("%d active batches expire within critical window.", out.KPIs.CriticalExpiryCount),
			DetailID: fmt.Sprintf("%d batch aktif mendekati kedaluwarsa kritis.", out.KPIs.CriticalExpiryCount),
			Count:    out.KPIs.CriticalExpiryCount,
			Href:     "/wms",
		})
	}
	if out.KPIs.LowStockCount > 0 {
		out.Alerts = append(out.Alerts, SmartSignal{
			Code:     "LOW_STOCK",
			Severity: "WARNING",
			TitleEN:  "Low Stock Warning",
			TitleID:  "Peringatan Stok Menipis",
			DetailEN: fmt.Sprintf("%d SKU positions are approaching or below reorder point.", out.KPIs.LowStockCount),
			DetailID: fmt.Sprintf("%d posisi stok mendekati atau di bawah batas reorder.", out.KPIs.LowStockCount),
			Count:    out.KPIs.LowStockCount,
			Href:     "/wms",
		})
	}
	if out.KPIs.NearExpiryCount > 0 {
		out.Alerts = append(out.Alerts, SmartSignal{
			Code:     "NEAR_EXPIRY",
			Severity: "WARNING",
			TitleEN:  "Near-Expiry Batches",
			TitleID:  "Batch Mendekati Kedaluwarsa",
			DetailEN: fmt.Sprintf("%d active batches are within the warning expiry window.", out.KPIs.NearExpiryCount),
			DetailID: fmt.Sprintf("%d batch aktif memasuki jendela peringatan kedaluwarsa.", out.KPIs.NearExpiryCount),
			Count:    out.KPIs.NearExpiryCount,
			Href:     "/wms",
		})
	}
	if out.KPIs.InTransitCount > 0 {
		out.Alerts = append(out.Alerts, SmartSignal{
			Code:     "IN_TRANSIT",
			Severity: "INFO",
			TitleEN:  "In-Transit Stock Transfers",
			TitleID:  "Mutasi Dalam Perjalanan",
			DetailEN: fmt.Sprintf("%d stock transfers awaiting branch receiving.", out.KPIs.InTransitCount),
			DetailID: fmt.Sprintf("%d mutasi antar-lokasi menunggu penerimaan cabang.", out.KPIs.InTransitCount),
			Count:    out.KPIs.InTransitCount,
			Href:     "/wms",
		})
	}
	if len(out.Alerts) == 0 {
		out.Alerts = append(out.Alerts, SmartSignal{
			Code:     "ALL_HEALTHY",
			Severity: "HEALTHY",
			TitleEN:  "Inventory & Batches Healthy",
			TitleID:  "Stok & Batch Dalam Kondisi Aman",
			DetailEN: "No out-of-stock, low-stock, or expiry risks detected.",
			DetailID: "Tidak ada stok habis, stok menipis, atau risiko kedaluwarsa terdeteksi.",
			Count:    0,
			Href:     "/inventory",
		})
	}

	return out, nil
}
