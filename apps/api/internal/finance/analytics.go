package finance

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

type DeepAnalyticsFilter struct {
	From          time.Time
	To            time.Time
	LocationID    *uuid.UUID
	Category      string
	PaymentMethod string
	Granularity   string // day | week
}

type AnalyticsPulse struct {
	LedgerCount  int64     `json:"ledger_count"`
	OrdersCount  int64     `json:"orders_count"`
	LatestTs     string    `json:"latest_ts"`
	SnapshotHash string    `json:"snapshot_hash"`
	ServerTime   time.Time `json:"server_time"`
}

type AnalyticsSummary struct {
	GrossRevenue        decimal.Decimal `json:"gross_revenue"`
	NetRevenue          decimal.Decimal `json:"net_revenue"`
	TotalCOGS           decimal.Decimal `json:"total_cogs"`
	GrossProfit         decimal.Decimal `json:"gross_profit"`
	GrossMarginPct      decimal.Decimal `json:"gross_margin_pct"`
	AvgOrderValue       decimal.Decimal `json:"avg_order_value"`
	OrdersCount         int             `json:"orders_count"`
	UnitsSold           decimal.Decimal `json:"units_sold"`
	TotalValuation      decimal.Decimal `json:"total_valuation"`
	ActiveSKUs          int             `json:"active_skus"`
	InTransitCount      int             `json:"in_transit_count"`
	CriticalExpiryCount int             `json:"critical_expiry_count"`
	LowStockCount       int             `json:"low_stock_count"`
	OutOfStockCount     int             `json:"out_of_stock_count"`
	OpenPOsCount        int             `json:"open_pos_count"`
}

type AnalyticsSeriesPoint struct {
	Period string          `json:"period"`
	Revenue decimal.Decimal `json:"revenue"`
	COGS    decimal.Decimal `json:"cogs"`
	Profit  decimal.Decimal `json:"profit"`
	Orders  int             `json:"orders"`
	Units   decimal.Decimal `json:"units"`
}

type BranchMetric struct {
	LocationID    uuid.UUID       `json:"location_id"`
	LocationCode  string          `json:"location_code"`
	LocationName  string          `json:"location_name"`
	Revenue       decimal.Decimal `json:"revenue"`
	Profit        decimal.Decimal `json:"profit"`
	Orders        int             `json:"orders"`
	AvgOrderValue decimal.Decimal `json:"avg_order_value"`
	Valuation     decimal.Decimal `json:"valuation"`
}

type PaymentMetric struct {
	Method   string          `json:"method"`
	Amount   decimal.Decimal `json:"amount"`
	Orders   int             `json:"orders"`
	SharePct decimal.Decimal `json:"share_pct"`
}

type CategoryMetric struct {
	Category  string          `json:"category"`
	Valuation decimal.Decimal `json:"valuation"`
	Revenue   decimal.Decimal `json:"revenue"`
	Profit    decimal.Decimal `json:"profit"`
	UnitsSold decimal.Decimal `json:"units_sold"`
	SKUCount  int             `json:"sku_count"`
}

type StockHealthFunnel struct {
	Healthy      int `json:"healthy"`
	LowStock     int `json:"low_stock"`
	OutOfStock   int `json:"out_of_stock"`
	CriticalFEFO int `json:"critical_fefo"`
	NearFEFO     int `json:"near_fefo"`
	InTransit    int `json:"in_transit"`
}

type HourlyMetric struct {
	Hour    int             `json:"hour"`
	Orders  int             `json:"orders"`
	Revenue decimal.Decimal `json:"revenue"`
}

type TopSKUMetric struct {
	SKU         string          `json:"sku"`
	Name        string          `json:"name"`
	Category    string          `json:"category"`
	UnitsSold   decimal.Decimal `json:"units_sold"`
	Revenue     decimal.Decimal `json:"revenue"`
	Profit      decimal.Decimal `json:"profit"`
	MarginPct   decimal.Decimal `json:"margin_pct"`
	StockOnHand decimal.Decimal `json:"stock_on_hand"`
}

type LiveEventItem struct {
	OccurredAt   time.Time       `json:"occurred_at"`
	TxType       string          `json:"tx_type"`
	LocationCode string          `json:"location_code"`
	SKU          string          `json:"sku"`
	ProductName  string          `json:"product_name"`
	QtyDelta     decimal.Decimal `json:"qty_delta"`
	RefNumber    string          `json:"ref_number"`
}

type DeepAnalyticsReport struct {
	ServerTime          time.Time              `json:"server_time"`
	SnapshotHash        string                 `json:"snapshot_hash"`
	FinancialVisible    bool                   `json:"financial_visible"`
	FromDate            string                 `json:"from_date"`
	ToDate              string                 `json:"to_date"`
	Granularity         string                 `json:"granularity"`
	Summary             AnalyticsSummary       `json:"summary"`
	TimeSeries          []AnalyticsSeriesPoint `json:"time_series"`
	BranchComparison    []BranchMetric         `json:"branch_comparison"`
	PaymentBreakdown    []PaymentMetric        `json:"payment_breakdown"`
	CategoryPerformance []CategoryMetric       `json:"category_performance"`
	StockHealthFunnel   StockHealthFunnel      `json:"stock_health_funnel"`
	HourlyHeatmap       []HourlyMetric         `json:"hourly_heatmap"`
	TopSKUs             []TopSKUMetric         `json:"top_skus"`
	RecentEvents        []LiveEventItem        `json:"recent_events"`
}

func isFinancialRole(roleCode string) bool {
	switch strings.ToUpper(strings.TrimSpace(roleCode)) {
	case "OWNER", "MANAGER", "ACCOUNTANT":
		return true
	default:
		return false
	}
}

// GetAnalyticsPulse returns a lightweight version stamp for conflict-free real-time change detection.
func (s *Service) GetAnalyticsPulse(ctx context.Context, tenantID uuid.UUID) (AnalyticsPulse, error) {
	pulse := AnalyticsPulse{ServerTime: time.Now().UTC()}
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var lMax, oMax time.Time
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*), COALESCE(MAX(occurred_at), '1970-01-01'::timestamptz)
			FROM stock_ledger
		`).Scan(&pulse.LedgerCount, &lMax); err != nil {
			return fmt.Errorf("pulse ledger: %w", err)
		}
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*), COALESCE(MAX(occurred_at), '1970-01-01'::timestamptz)
			FROM sales_orders
		`).Scan(&pulse.OrdersCount, &oMax); err != nil {
			return fmt.Errorf("pulse orders: %w", err)
		}
		latest := lMax
		if oMax.After(latest) {
			latest = oMax
		}
		pulse.LatestTs = latest.UTC().Format(time.RFC3339Nano)
		pulse.SnapshotHash = fmt.Sprintf("%d:%d:%s", pulse.LedgerCount, pulse.OrdersCount, pulse.LatestTs)
		return nil
	})
	return pulse, err
}

// GetDeepAnalytics computes multi-dimensional retail, WMS, and financial telemetry inside PostgreSQL RLS.
func (s *Service) GetDeepAnalytics(ctx context.Context, tenantID uuid.UUID, roleCode string, filter DeepAnalyticsFilter) (DeepAnalyticsReport, error) {
	gran := strings.ToLower(strings.TrimSpace(filter.Granularity))
	if gran != "week" {
		gran = "day"
	}
	from := filter.From.UTC()
	to := filter.To.UTC()
	if to.Before(from) {
		from, to = to, from
	}
	if to.Sub(from) > 366*24*time.Hour {
		from = to.AddDate(0, 0, -365)
	}

	finVisible := isFinancialRole(roleCode)
	out := DeepAnalyticsReport{
		ServerTime:          time.Now().UTC(),
		FinancialVisible:    finVisible,
		FromDate:            from.Format("2006-01-02"),
		ToDate:              to.Format("2006-01-02"),
		Granularity:         gran,
		TimeSeries:          []AnalyticsSeriesPoint{},
		BranchComparison:    []BranchMetric{},
		PaymentBreakdown:    []PaymentMetric{},
		CategoryPerformance: []CategoryMetric{},
		HourlyHeatmap:       make([]HourlyMetric, 24),
		TopSKUs:             []TopSKUMetric{},
		RecentEvents:        []LiveEventItem{},
	}
	for h := 0; h < 24; h++ {
		out.HourlyHeatmap[h] = HourlyMetric{Hour: h, Revenue: decimal.Zero.Round(2)}
	}

	var locArg any
	if filter.LocationID != nil && *filter.LocationID != uuid.Nil {
		locArg = *filter.LocationID
	}
	catFilter := strings.TrimSpace(filter.Category)
	payFilter := strings.ToUpper(strings.TrimSpace(filter.PaymentMethod))

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		// 0. Pulse snapshot stamp inside the same repeatable view.
		var lCnt, oCnt int64
		var lMax, oMax time.Time
		if err := tx.QueryRow(ctx, `SELECT COUNT(*), COALESCE(MAX(occurred_at), '1970-01-01'::timestamptz) FROM stock_ledger`).Scan(&lCnt, &lMax); err != nil {
			return fmt.Errorf("snapshot ledger: %w", err)
		}
		if err := tx.QueryRow(ctx, `SELECT COUNT(*), COALESCE(MAX(occurred_at), '1970-01-01'::timestamptz) FROM sales_orders`).Scan(&oCnt, &oMax); err != nil {
			return fmt.Errorf("snapshot orders: %w", err)
		}
		latest := lMax
		if oMax.After(latest) {
			latest = oMax
		}
		out.SnapshotHash = fmt.Sprintf("%d:%d:%s", lCnt, oCnt, latest.UTC().Format(time.RFC3339Nano))

		// Thresholds
		lowWarnPct, expWarnDays, expCritDays := 150, 30, 7
		if err := tx.QueryRow(ctx, `
			SELECT low_stock_warn_pct, expiry_warn_days, expiry_critical_days
			FROM tenant_settings WHERE tenant_id = $1
		`, tenantID).Scan(&lowWarnPct, &expWarnDays, &expCritDays); err != nil && err != pgx.ErrNoRows {
			return fmt.Errorf("tenant settings: %w", err)
		}

		// 1. Operational stock health & valuation
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(DISTINCT p.id)
			FROM products p
			WHERE p.deleted_at IS NULL
			  AND ($1 = '' OR p.category_name = $1)
		`, catFilter).Scan(&out.Summary.ActiveSKUs); err != nil {
			return fmt.Errorf("active skus: %w", err)
		}

		var healthyCount int
		if err := tx.QueryRow(ctx, `
			SELECT
				COALESCE(SUM(ROUND(sb.qty_on_hand * sb.avg_cost, 2)), 0),
				COUNT(*) FILTER (WHERE sb.qty_on_hand <= 0),
				COUNT(*) FILTER (WHERE sb.qty_on_hand > 0 AND sb.reorder_point > 0 AND sb.qty_on_hand <= (sb.reorder_point * $3 / 100.0)),
				COUNT(*) FILTER (WHERE sb.qty_on_hand > 0 AND (sb.reorder_point <= 0 OR sb.qty_on_hand > (sb.reorder_point * $3 / 100.0)))
			FROM stock_balances sb
			JOIN products p ON p.id = sb.product_id AND p.deleted_at IS NULL
			WHERE ($1::uuid IS NULL OR sb.location_id = $1::uuid)
			  AND ($2 = '' OR p.category_name = $2)
		`, locArg, catFilter, lowWarnPct).Scan(
			&out.Summary.TotalValuation, &out.Summary.OutOfStockCount, &out.Summary.LowStockCount, &healthyCount,
		); err != nil {
			return fmt.Errorf("balance funnel: %w", err)
		}
		out.Summary.TotalValuation = out.Summary.TotalValuation.Round(2)

		if err := tx.QueryRow(ctx, `
			SELECT
				COUNT(*) FILTER (WHERE ib.expiry_date <= CURRENT_DATE + make_interval(days => $2)),
				COUNT(*) FILTER (WHERE ib.expiry_date > CURRENT_DATE + make_interval(days => $2) AND ib.expiry_date <= CURRENT_DATE + make_interval(days => $3))
			FROM inventory_batches ib
			JOIN products p ON p.id = ib.product_id AND p.deleted_at IS NULL
			WHERE ib.qty_remaining > 0
			  AND ($1::uuid IS NULL OR ib.location_id = $1::uuid)
			  AND ($4 = '' OR p.category_name = $4)
		`, locArg, expCritDays, expWarnDays, catFilter).Scan(&out.Summary.CriticalExpiryCount, &out.StockHealthFunnel.NearFEFO); err != nil {
			return fmt.Errorf("expiry funnel: %w", err)
		}

		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*) FROM stock_transfers WHERE status = 'IN_TRANSIT'
			  AND ($1::uuid IS NULL OR source_location_id = $1::uuid OR dest_location_id = $1::uuid)
		`, locArg).Scan(&out.Summary.InTransitCount); err != nil {
			return fmt.Errorf("in transit transfers: %w", err)
		}

		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*) FROM purchase_orders WHERE status IN ('DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED')
			  AND ($1::uuid IS NULL OR dest_location_id = $1::uuid)
		`, locArg).Scan(&out.Summary.OpenPOsCount); err != nil {
			return fmt.Errorf("open purchase orders: %w", err)
		}

		out.StockHealthFunnel = StockHealthFunnel{
			Healthy:      healthyCount,
			LowStock:     out.Summary.LowStockCount,
			OutOfStock:   out.Summary.OutOfStockCount,
			CriticalFEFO: out.Summary.CriticalExpiryCount,
			NearFEFO:     out.StockHealthFunnel.NearFEFO,
			InTransit:    out.Summary.InTransitCount,
		}

		// 2. Time-series revenue, COGS, profit, orders, units
		truncUnit := "day"
		if gran == "week" {
			truncUnit = "week"
		}
		tsRows, err := tx.Query(ctx, fmt.Sprintf(`
			WITH filtered_orders AS (
				SELECT DISTINCT so.id, so.occurred_at, so.grand_total
				FROM sales_orders so
				LEFT JOIN sales_payments sp ON sp.sales_order_id = so.id
				WHERE so.status = 'COMPLETED'
				  AND so.occurred_at >= $1 AND so.occurred_at <= $2
				  AND ($3::uuid IS NULL OR so.location_id = $3::uuid)
				  AND ($5 = '' OR sp.method = $5)
			),
			item_agg AS (
				SELECT
					date_trunc('%s', so.occurred_at AT TIME ZONE 'UTC')::date AS period_dt,
					COALESCE(SUM(soi.line_total - soi.tax_amount), 0) AS net_rev,
					COALESCE(SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0) AS cogs,
					COALESCE(SUM(soi.qty_base), 0) AS units,
					COALESCE(SUM(soi.line_total), 0) AS gross_rev,
					COUNT(DISTINCT so.id) AS orders
				FROM filtered_orders so
				JOIN sales_order_items soi ON soi.sales_order_id = so.id
				JOIN products p ON p.id = soi.product_id
				WHERE ($4 = '' OR p.category_name = $4)
				GROUP BY 1
			)
			SELECT to_char(period_dt, 'YYYY-MM-DD'), gross_rev, net_rev, cogs, units, orders
			FROM item_agg
			ORDER BY period_dt ASC
		`, truncUnit), from, to, locArg, catFilter, payFilter)
		if err != nil {
			return fmt.Errorf("time series: %w", err)
		}
		defer tsRows.Close()

		totalGross := decimal.Zero
		totalNet := decimal.Zero
		totalCOGS := decimal.Zero
		totalUnits := decimal.Zero
		totalOrders := 0
		for tsRows.Next() {
			var p AnalyticsSeriesPoint
			var netRev decimal.Decimal
			if scanErr := tsRows.Scan(&p.Period, &p.Revenue, &netRev, &p.COGS, &p.Units, &p.Orders); scanErr != nil {
				return scanErr
			}
			p.Revenue = p.Revenue.Round(2)
			p.COGS = p.COGS.Round(2)
			p.Profit = netRev.Sub(p.COGS).Round(2)
			totalGross = totalGross.Add(p.Revenue)
			totalNet = totalNet.Add(netRev)
			totalCOGS = totalCOGS.Add(p.COGS)
			totalUnits = totalUnits.Add(p.Units)
			totalOrders += p.Orders
			if !finVisible {
				p.COGS = decimal.Zero
				p.Profit = decimal.Zero
			}
			out.TimeSeries = append(out.TimeSeries, p)
		}
		tsRows.Close()

		out.Summary.GrossRevenue = totalGross.Round(2)
		out.Summary.NetRevenue = totalNet.Round(2)
		out.Summary.OrdersCount = totalOrders
		out.Summary.UnitsSold = totalUnits.Round(2)
		if totalOrders > 0 {
			out.Summary.AvgOrderValue = totalGross.Div(decimal.NewFromInt(int64(totalOrders))).Round(2)
		}
		if finVisible {
			out.Summary.TotalCOGS = totalCOGS.Round(2)
			out.Summary.GrossProfit = totalNet.Sub(totalCOGS).Round(2)
			if totalNet.GreaterThan(decimal.Zero) {
				out.Summary.GrossMarginPct = out.Summary.GrossProfit.Mul(decimal.NewFromInt(100)).Div(totalNet).Round(2)
			}
		} else {
			out.Summary.TotalCOGS = decimal.Zero
			out.Summary.GrossProfit = decimal.Zero
			out.Summary.GrossMarginPct = decimal.Zero
		}

		// 3. Branch comparison
		brRows, err := tx.Query(ctx, `
			WITH loc_sales AS (
				SELECT
					so.location_id,
					COUNT(DISTINCT so.id) AS orders,
					COALESCE(SUM(soi.line_total), 0) AS rev,
					COALESCE(SUM(soi.line_total - soi.tax_amount), 0) AS net_rev,
					COALESCE(SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0) AS cogs
				FROM sales_orders so
				JOIN sales_order_items soi ON soi.sales_order_id = so.id
				JOIN products p ON p.id = soi.product_id
				WHERE so.status = 'COMPLETED'
				  AND so.occurred_at >= $1 AND so.occurred_at <= $2
				  AND ($3::uuid IS NULL OR so.location_id = $3::uuid)
				  AND ($4 = '' OR p.category_name = $4)
				  AND ($5 = '' OR EXISTS (SELECT 1 FROM sales_payments sp WHERE sp.sales_order_id = so.id AND sp.method = $5))
				GROUP BY so.location_id
			),
			loc_val AS (
				SELECT sb.location_id, COALESCE(SUM(ROUND(sb.qty_on_hand * sb.avg_cost, 2)), 0) AS val
				FROM stock_balances sb
				JOIN products p ON p.id = sb.product_id AND p.deleted_at IS NULL
				WHERE ($4 = '' OR p.category_name = $4)
				GROUP BY sb.location_id
			)
			SELECT l.id, l.code, l.name,
			       COALESCE(ls.rev, 0), COALESCE(ls.net_rev - ls.cogs, 0), COALESCE(ls.orders, 0), COALESCE(lv.val, 0)
			FROM locations l
			LEFT JOIN loc_sales ls ON ls.location_id = l.id
			LEFT JOIN loc_val lv ON lv.location_id = l.id
			WHERE ($3::uuid IS NULL OR l.id = $3::uuid)
			ORDER BY COALESCE(ls.rev, 0) DESC, COALESCE(lv.val, 0) DESC
		`, from, to, locArg, catFilter, payFilter)
		if err != nil {
			return fmt.Errorf("branch comparison: %w", err)
		}
		defer brRows.Close()
		for brRows.Next() {
			var bm BranchMetric
			if scanErr := brRows.Scan(&bm.LocationID, &bm.LocationCode, &bm.LocationName, &bm.Revenue, &bm.Profit, &bm.Orders, &bm.Valuation); scanErr != nil {
				return scanErr
			}
			bm.Revenue = bm.Revenue.Round(2)
			bm.Valuation = bm.Valuation.Round(2)
			if bm.Orders > 0 {
				bm.AvgOrderValue = bm.Revenue.Div(decimal.NewFromInt(int64(bm.Orders))).Round(2)
			}
			if finVisible {
				bm.Profit = bm.Profit.Round(2)
			} else {
				bm.Profit = decimal.Zero
			}
			out.BranchComparison = append(out.BranchComparison, bm)
		}
		brRows.Close()

		// 4. Payment method breakdown
		pmRows, err := tx.Query(ctx, `
			SELECT sp.method, COALESCE(SUM(sp.amount), 0), COUNT(DISTINCT sp.sales_order_id)
			FROM sales_payments sp
			JOIN sales_orders so ON so.id = sp.sales_order_id
			WHERE so.status = 'COMPLETED'
			  AND so.occurred_at >= $1 AND so.occurred_at <= $2
			  AND ($3::uuid IS NULL OR so.location_id = $3::uuid)
			  AND ($4 = '' OR sp.method = $4)
			GROUP BY sp.method
			ORDER BY SUM(sp.amount) DESC
		`, from, to, locArg, payFilter)
		if err != nil {
			return fmt.Errorf("payment breakdown: %w", err)
		}
		defer pmRows.Close()
		var pmTotal decimal.Decimal
		for pmRows.Next() {
			var pm PaymentMetric
			if scanErr := pmRows.Scan(&pm.Method, &pm.Amount, &pm.Orders); scanErr != nil {
				return scanErr
			}
			pm.Amount = pm.Amount.Round(2)
			pmTotal = pmTotal.Add(pm.Amount)
			out.PaymentBreakdown = append(out.PaymentBreakdown, pm)
		}
		pmRows.Close()
		if pmTotal.GreaterThan(decimal.Zero) {
			for i := range out.PaymentBreakdown {
				out.PaymentBreakdown[i].SharePct = out.PaymentBreakdown[i].Amount.Mul(decimal.NewFromInt(100)).Div(pmTotal).Round(2)
			}
		}

		// 5. Category valuation vs revenue & profit
		catRows, err := tx.Query(ctx, `
			WITH cat_val AS (
				SELECT COALESCE(NULLIF(p.category_name, ''), 'Other') AS cat,
				       COUNT(DISTINCT p.id) AS sku_cnt,
				       COALESCE(SUM(ROUND(sb.qty_on_hand * sb.avg_cost, 2)), 0) AS val
				FROM products p
				LEFT JOIN stock_balances sb ON sb.product_id = p.id AND ($3::uuid IS NULL OR sb.location_id = $3::uuid)
				WHERE p.deleted_at IS NULL AND ($4 = '' OR p.category_name = $4)
				GROUP BY 1
			),
			cat_sales AS (
				SELECT COALESCE(NULLIF(p.category_name, ''), 'Other') AS cat,
				       COALESCE(SUM(soi.line_total), 0) AS rev,
				       COALESCE(SUM(soi.line_total - soi.tax_amount) - SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0) AS prof,
				       COALESCE(SUM(soi.qty_base), 0) AS units
				FROM sales_order_items soi
				JOIN sales_orders so ON so.id = soi.sales_order_id
				JOIN products p ON p.id = soi.product_id
				WHERE so.status = 'COMPLETED'
				  AND so.occurred_at >= $1 AND so.occurred_at <= $2
				  AND ($3::uuid IS NULL OR so.location_id = $3::uuid)
				  AND ($4 = '' OR p.category_name = $4)
				  AND ($5 = '' OR EXISTS (SELECT 1 FROM sales_payments sp WHERE sp.sales_order_id = so.id AND sp.method = $5))
				GROUP BY 1
			)
			SELECT cv.cat, cv.val, COALESCE(cs.rev, 0), COALESCE(cs.prof, 0), COALESCE(cs.units, 0), cv.sku_cnt
			FROM cat_val cv
			LEFT JOIN cat_sales cs ON cs.cat = cv.cat
			ORDER BY COALESCE(cs.rev, 0) DESC, cv.val DESC
		`, from, to, locArg, catFilter, payFilter)
		if err != nil {
			return fmt.Errorf("category performance: %w", err)
		}
		defer catRows.Close()
		for catRows.Next() {
			var cm CategoryMetric
			if scanErr := catRows.Scan(&cm.Category, &cm.Valuation, &cm.Revenue, &cm.Profit, &cm.UnitsSold, &cm.SKUCount); scanErr != nil {
				return scanErr
			}
			cm.Valuation = cm.Valuation.Round(2)
			cm.Revenue = cm.Revenue.Round(2)
			cm.UnitsSold = cm.UnitsSold.Round(2)
			if finVisible {
				cm.Profit = cm.Profit.Round(2)
			} else {
				cm.Profit = decimal.Zero
			}
			out.CategoryPerformance = append(out.CategoryPerformance, cm)
		}
		catRows.Close()

		// 6. Hourly traffic heatmap (WIB UTC+7 for Indonesian retail ergonomics)
		hrRows, err := tx.Query(ctx, `
			SELECT EXTRACT(HOUR FROM (so.occurred_at AT TIME ZONE 'Asia/Jakarta'))::int AS hr,
			       COUNT(DISTINCT so.id),
			       COALESCE(SUM(so.grand_total), 0)
			FROM sales_orders so
			WHERE so.status = 'COMPLETED'
			  AND so.occurred_at >= $1 AND so.occurred_at <= $2
			  AND ($3::uuid IS NULL OR so.location_id = $3::uuid)
			  AND ($4 = '' OR EXISTS (SELECT 1 FROM sales_payments sp WHERE sp.sales_order_id = so.id AND sp.method = $4))
			GROUP BY 1
		`, from, to, locArg, payFilter)
		if err != nil {
			return fmt.Errorf("hourly heatmap: %w", err)
		}
		for hrRows.Next() {
			var hr, cnt int
			var rev decimal.Decimal
			if scanErr := hrRows.Scan(&hr, &cnt, &rev); scanErr != nil {
				hrRows.Close()
				return scanErr
			}
			if hr >= 0 && hr < 24 {
				out.HourlyHeatmap[hr] = HourlyMetric{Hour: hr, Orders: cnt, Revenue: rev.Round(2)}
			}
		}
		hrRows.Close()

		// 7. Top 15 moving SKUs
		topRows, err := tx.Query(ctx, `
			WITH bal AS (
				SELECT product_id, COALESCE(SUM(qty_on_hand), 0) AS on_hand
				FROM stock_balances
				WHERE ($3::uuid IS NULL OR location_id = $3::uuid)
				GROUP BY product_id
			)
			SELECT p.sku, p.name, COALESCE(NULLIF(p.category_name, ''), 'Other'),
			       COALESCE(SUM(soi.qty_base), 0) AS units,
			       COALESCE(SUM(soi.line_total), 0) AS rev,
			       COALESCE(SUM(soi.line_total - soi.tax_amount), 0) AS net_rev,
			       COALESCE(SUM(ROUND(soi.qty_base * soi.cogs_unit_amount, 2)), 0) AS cogs,
			       COALESCE(b.on_hand, 0)
			FROM sales_order_items soi
			JOIN sales_orders so ON so.id = soi.sales_order_id
			JOIN products p ON p.id = soi.product_id
			LEFT JOIN bal b ON b.product_id = p.id
			WHERE so.status = 'COMPLETED'
			  AND so.occurred_at >= $1 AND so.occurred_at <= $2
			  AND ($3::uuid IS NULL OR so.location_id = $3::uuid)
			  AND ($4 = '' OR p.category_name = $4)
			  AND ($5 = '' OR EXISTS (SELECT 1 FROM sales_payments sp WHERE sp.sales_order_id = so.id AND sp.method = $5))
			GROUP BY p.id, p.sku, p.name, p.category_name, b.on_hand
			ORDER BY SUM(soi.line_total) DESC
			LIMIT 15
		`, from, to, locArg, catFilter, payFilter)
		if err != nil {
			return fmt.Errorf("top skus: %w", err)
		}
		defer topRows.Close()
		for topRows.Next() {
			var ts TopSKUMetric
			var netRev, cogs decimal.Decimal
			if scanErr := topRows.Scan(&ts.SKU, &ts.Name, &ts.Category, &ts.UnitsSold, &ts.Revenue, &netRev, &cogs, &ts.StockOnHand); scanErr != nil {
				return scanErr
			}
			ts.UnitsSold = ts.UnitsSold.Round(2)
			ts.Revenue = ts.Revenue.Round(2)
			ts.StockOnHand = ts.StockOnHand.Round(2)
			if finVisible {
				ts.Profit = netRev.Sub(cogs).Round(2)
				if netRev.GreaterThan(decimal.Zero) {
					ts.MarginPct = ts.Profit.Mul(decimal.NewFromInt(100)).Div(netRev).Round(2)
				}
			}
			out.TopSKUs = append(out.TopSKUs, ts)
		}
		topRows.Close()

		// 8. Latest 12 live ledger events
		evRows, err := tx.Query(ctx, `
			SELECT sl.occurred_at, sl.tx_type, l.code, p.sku, p.name, sl.qty_delta, sl.ref_number
			FROM stock_ledger sl
			JOIN locations l ON l.id = sl.location_id
			JOIN products p ON p.id = sl.product_id
			WHERE ($1::uuid IS NULL OR sl.location_id = $1::uuid)
			  AND ($2 = '' OR p.category_name = $2)
			ORDER BY sl.occurred_at DESC
			LIMIT 12
		`, locArg, catFilter)
		if err != nil {
			return fmt.Errorf("recent events: %w", err)
		}
		defer evRows.Close()
		for evRows.Next() {
			var ev LiveEventItem
			if scanErr := evRows.Scan(&ev.OccurredAt, &ev.TxType, &ev.LocationCode, &ev.SKU, &ev.ProductName, &ev.QtyDelta, &ev.RefNumber); scanErr != nil {
				return scanErr
			}
			ev.QtyDelta = ev.QtyDelta.Round(2)
			out.RecentEvents = append(out.RecentEvents, ev)
		}
		evRows.Close()

		return nil
	})
	return out, err
}
