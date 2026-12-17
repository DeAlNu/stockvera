package billing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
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

type PlanSpec struct {
	Code               string          `json:"code"`
	Name               string          `json:"name"`
	MonthlyUSD         decimal.Decimal `json:"monthly_usd"`
	AnnualMonthlyUSD   decimal.Decimal `json:"annual_monthly_usd"`
	MonthlyIDR         decimal.Decimal `json:"monthly_idr"`
	AnnualMonthlyIDR   decimal.Decimal `json:"annual_monthly_idr"`
	WMSEnabled         bool            `json:"wms_enabled"`
	POSEnabled         bool            `json:"pos_enabled"`
	PublicAPIEnabled   bool            `json:"public_api_enabled"`
	MaxLocations       int             `json:"max_locations"`
	MaxRegisters       int             `json:"max_registers"`
	MaxSKUs            int             `json:"max_skus"`
	MaxMonthlyTx       int             `json:"max_monthly_tx"`
	RetentionDays      int             `json:"history_retention_days"`
}

func PlanCatalog() []PlanSpec {
	return []PlanSpec{
		{
			Code:             "STARTER_FREE",
			Name:             "Starter (Free Forever)",
			MonthlyUSD:       decimal.NewFromInt(0),
			AnnualMonthlyUSD: decimal.NewFromInt(0),
			MonthlyIDR:       decimal.NewFromInt(0),
			AnnualMonthlyIDR: decimal.NewFromInt(0),
			WMSEnabled:       false,
			POSEnabled:       true,
			PublicAPIEnabled: false,
			MaxLocations:     1,
			MaxRegisters:     1,
			MaxSKUs:          250,
			MaxMonthlyTx:     300,
			RetentionDays:    30,
		},
		{
			Code:             "POS_PRO",
			Name:             "POS Pro (Standalone)",
			MonthlyUSD:       decimal.NewFromInt(19),
			AnnualMonthlyUSD: decimal.NewFromInt(15),
			MonthlyIDR:       decimal.NewFromInt(149000),
			AnnualMonthlyIDR: decimal.NewFromInt(119000),
			WMSEnabled:       false,
			POSEnabled:       true,
			PublicAPIEnabled: false,
			MaxLocations:     1,
			MaxRegisters:     2,
			MaxSKUs:          50000,
			MaxMonthlyTx:     1000000,
			RetentionDays:    3650,
		},
		{
			Code:             "WMS_PRO",
			Name:             "WMS Pro (Standalone)",
			MonthlyUSD:       decimal.NewFromInt(29),
			AnnualMonthlyUSD: decimal.NewFromInt(23),
			MonthlyIDR:       decimal.NewFromInt(229000),
			AnnualMonthlyIDR: decimal.NewFromInt(183000),
			WMSEnabled:       true,
			POSEnabled:       false,
			PublicAPIEnabled: true,
			MaxLocations:     1,
			MaxRegisters:     0,
			MaxSKUs:          50000,
			MaxMonthlyTx:     1000000,
			RetentionDays:    3650,
		},
		{
			Code:             "UNIFIED_BUSINESS",
			Name:             "Unified Business (WMS + POS)",
			MonthlyUSD:       decimal.NewFromInt(39),
			AnnualMonthlyUSD: decimal.NewFromInt(31),
			MonthlyIDR:       decimal.NewFromInt(299000),
			AnnualMonthlyIDR: decimal.NewFromInt(239000),
			WMSEnabled:       true,
			POSEnabled:       true,
			PublicAPIEnabled: true,
			MaxLocations:     5,
			MaxRegisters:     5,
			MaxSKUs:          100000,
			MaxMonthlyTx:     2000000,
			RetentionDays:    3650,
		},
		{
			Code:             "ENTERPRISE",
			Name:             "Enterprise Fleet",
			MonthlyUSD:       decimal.NewFromInt(199),
			AnnualMonthlyUSD: decimal.NewFromInt(159),
			MonthlyIDR:       decimal.NewFromInt(1990000),
			AnnualMonthlyIDR: decimal.NewFromInt(1590000),
			WMSEnabled:       true,
			POSEnabled:       true,
			PublicAPIEnabled: true,
			MaxLocations:     1000,
			MaxRegisters:     1000,
			MaxSKUs:          1000000,
			MaxMonthlyTx:     10000000,
			RetentionDays:    3650,
		},
	}
}

func findPlan(code string) (PlanSpec, bool) {
	norm := strings.ToUpper(strings.TrimSpace(code))
	for _, p := range PlanCatalog() {
		if p.Code == norm {
			return p, true
		}
	}
	return PlanSpec{}, false
}

type SubscriptionInfo struct {
	PlanCode         string     `json:"plan_code"`
	BillingCycle     string     `json:"billing_cycle"`
	Currency         string     `json:"currency"`
	Status           string     `json:"status"`
	Provider         string     `json:"provider"`
	TrialEndsAt      *time.Time `json:"trial_ends_at,omitempty"`
	CurrentPeriodEnd *time.Time `json:"current_period_end,omitempty"`
	UpdatedAt        time.Time  `json:"updated_at"`
}

type EntitlementsInfo struct {
	PlanCode         string `json:"plan_code"`
	WMSEnabled       bool   `json:"wms_enabled"`
	POSEnabled       bool   `json:"pos_enabled"`
	PublicAPIEnabled bool   `json:"public_api_enabled"`
	MaxLocations     int    `json:"max_locations"`
	MaxRegisters     int    `json:"max_registers"`
	MaxSKUs          int    `json:"max_skus"`
	MaxMonthlyTx     int    `json:"max_monthly_tx"`
	RetentionDays    int    `json:"history_retention_days"`
}

type UsageMeter struct {
	ActiveSKUs    int `json:"active_skus"`
	Locations     int `json:"locations"`
	Registers     int `json:"registers"`
	MonthlyOrders int `json:"monthly_orders"`
	APICallsMonth int `json:"api_calls_month"`
}

type InvoiceRecord struct {
	ID            uuid.UUID       `json:"id"`
	InvoiceNumber string          `json:"invoice_number"`
	PlanCode      string          `json:"plan_code"`
	BillingCycle  string          `json:"billing_cycle"`
	Currency      string          `json:"currency"`
	Amount        decimal.Decimal `json:"amount"`
	Status        string          `json:"status"`
	Provider      string          `json:"provider"`
	IssuedAt      time.Time       `json:"issued_at"`
	PaidAt        *time.Time      `json:"paid_at,omitempty"`
}

type Overview struct {
	Subscription SubscriptionInfo `json:"subscription"`
	Entitlements EntitlementsInfo `json:"entitlements"`
	Usage        UsageMeter       `json:"usage"`
	Plans        []PlanSpec       `json:"plans"`
	Invoices     []InvoiceRecord  `json:"invoices"`
}

// GetOverview loads current subscription, entitlements, live quota usage, plans, and invoice history.
func (s *Service) GetOverview(ctx context.Context, tenantID uuid.UUID) (Overview, error) {
	ov := Overview{Plans: PlanCatalog()}
	periodYM := time.Now().UTC().Format("2006-01")
	monthStart := time.Date(time.Now().UTC().Year(), time.Now().UTC().Month(), 1, 0, 0, 0, 0, time.UTC)

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT plan_code, wms_enabled, pos_enabled, public_api_enabled,
			       max_locations, max_registers, max_skus, max_monthly_tx, history_retention_days
			FROM tenant_entitlements
			WHERE tenant_id = $1
		`, tenantID).Scan(
			&ov.Entitlements.PlanCode, &ov.Entitlements.WMSEnabled, &ov.Entitlements.POSEnabled,
			&ov.Entitlements.PublicAPIEnabled, &ov.Entitlements.MaxLocations, &ov.Entitlements.MaxRegisters,
			&ov.Entitlements.MaxSKUs, &ov.Entitlements.MaxMonthlyTx, &ov.Entitlements.RetentionDays,
		); err != nil {
			return fmt.Errorf("load entitlements: %w", err)
		}

		subErr := tx.QueryRow(ctx, `
			SELECT plan_code, billing_cycle, currency, status, provider, trial_ends_at, current_period_end, updated_at
			FROM tenant_subscriptions
			WHERE tenant_id = $1
		`, tenantID).Scan(
			&ov.Subscription.PlanCode, &ov.Subscription.BillingCycle, &ov.Subscription.Currency,
			&ov.Subscription.Status, &ov.Subscription.Provider, &ov.Subscription.TrialEndsAt,
			&ov.Subscription.CurrentPeriodEnd, &ov.Subscription.UpdatedAt,
		)
		if errors.Is(subErr, pgx.ErrNoRows) {
			ov.Subscription = SubscriptionInfo{
				PlanCode:     ov.Entitlements.PlanCode,
				BillingCycle: "MONTHLY",
				Currency:     "USD",
				Status:       "TRIALING",
				Provider:     "STRIPE",
				UpdatedAt:    time.Now().UTC(),
			}
		} else if subErr != nil {
			return fmt.Errorf("load subscription: %w", subErr)
		}

		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM products WHERE tenant_id = $1 AND deleted_at IS NULL`, tenantID).Scan(&ov.Usage.ActiveSKUs); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM locations WHERE tenant_id = $1 AND is_active = TRUE`, tenantID).Scan(&ov.Usage.Locations); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM registers WHERE tenant_id = $1 AND is_active = TRUE`, tenantID).Scan(&ov.Usage.Registers); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM sales_orders WHERE tenant_id = $1 AND occurred_at >= $2`, tenantID, monthStart).Scan(&ov.Usage.MonthlyOrders); err != nil {
			return err
		}
		_ = tx.QueryRow(ctx, `SELECT api_calls_count FROM tenant_usage_counters WHERE tenant_id = $1 AND period_ym = $2`, tenantID, periodYM).Scan(&ov.Usage.APICallsMonth)

		rows, err := tx.Query(ctx, `
			SELECT id, invoice_number, plan_code, billing_cycle, currency, amount, status, provider, issued_at, paid_at
			FROM billing_invoices
			WHERE tenant_id = $1
			ORDER BY issued_at DESC
			LIMIT 25
		`, tenantID)
		if err != nil {
			return fmt.Errorf("query billing invoices: %w", err)
		}
		defer rows.Close()

		for rows.Next() {
			var inv InvoiceRecord
			if err := rows.Scan(
				&inv.ID, &inv.InvoiceNumber, &inv.PlanCode, &inv.BillingCycle,
				&inv.Currency, &inv.Amount, &inv.Status, &inv.Provider, &inv.IssuedAt, &inv.PaidAt,
			); err != nil {
				return err
			}
			inv.Amount = inv.Amount.Round(2)
			ov.Invoices = append(ov.Invoices, inv)
		}
		return rows.Err()
	})
	return ov, err
}

// ChangePlan updates tenant_subscriptions, tenant_entitlements, and generates an invoice record atomically.
func (s *Service) ChangePlan(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	planCode, billingCycle, currency, provider string,
) (Overview, error) {
	spec, ok := findPlan(planCode)
	if !ok {
		return Overview{}, fmt.Errorf("unknown plan code %q", planCode)
	}

	cycle := strings.ToUpper(strings.TrimSpace(billingCycle))
	if cycle != "MONTHLY" && cycle != "ANNUAL" {
		cycle = "MONTHLY"
	}
	curr := strings.ToUpper(strings.TrimSpace(currency))
	if curr != "USD" && curr != "IDR" {
		curr = "USD"
	}
	prov := strings.ToUpper(strings.TrimSpace(provider))
	if prov == "" {
		if curr == "IDR" {
			prov = "XENDIT"
		} else {
			prov = "STRIPE"
		}
	}

	var amount decimal.Decimal
	if curr == "IDR" {
		if cycle == "ANNUAL" {
			amount = spec.AnnualMonthlyIDR.Mul(decimal.NewFromInt(12))
		} else {
			amount = spec.MonthlyIDR
		}
	} else {
		if cycle == "ANNUAL" {
			amount = spec.AnnualMonthlyUSD.Mul(decimal.NewFromInt(12))
		} else {
			amount = spec.MonthlyUSD
		}
	}
	amount = amount.Round(2)

	now := time.Now().UTC()
	var periodEnd time.Time
	if cycle == "ANNUAL" {
		periodEnd = now.AddDate(1, 0, 0)
	} else {
		periodEnd = now.AddDate(0, 1, 0)
	}
	subStatus := "ACTIVE"
	if spec.Code == "STARTER_FREE" {
		subStatus = "FREE_TIER"
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO tenant_subscriptions (
				id, tenant_id, plan_code, billing_cycle, currency, status, current_period_end, provider, updated_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
			ON CONFLICT (tenant_id) DO UPDATE SET
				plan_code = EXCLUDED.plan_code,
				billing_cycle = EXCLUDED.billing_cycle,
				currency = EXCLUDED.currency,
				status = EXCLUDED.status,
				current_period_end = EXCLUDED.current_period_end,
				provider = EXCLUDED.provider,
				updated_at = NOW()
		`, uuid.Must(uuid.NewV7()), tenantID, spec.Code, cycle, curr, subStatus, periodEnd, prov); err != nil {
			return fmt.Errorf("upsert subscription: %w", err)
		}

		if _, err := tx.Exec(ctx, `
			UPDATE tenant_entitlements
			SET plan_code = $2,
			    wms_enabled = $3,
			    pos_enabled = $4,
			    public_api_enabled = $5,
			    max_locations = $6,
			    max_registers = $7,
			    max_skus = $8,
			    max_monthly_tx = $9,
			    history_retention_days = $10,
			    updated_at = NOW()
			WHERE tenant_id = $1
		`, tenantID, spec.Code, spec.WMSEnabled, spec.POSEnabled, spec.PublicAPIEnabled,
			spec.MaxLocations, spec.MaxRegisters, spec.MaxSKUs, spec.MaxMonthlyTx, spec.RetentionDays); err != nil {
			return fmt.Errorf("update entitlements: %w", err)
		}

		invID := uuid.Must(uuid.NewV7())
		invNumber := fmt.Sprintf("INV-%s-%s", now.Format("20060102"), strings.ToUpper(invID.String()[24:]))
		if _, err := tx.Exec(ctx, `
			INSERT INTO billing_invoices (
				id, tenant_id, invoice_number, plan_code, billing_cycle, currency, amount, status, provider, issued_at, paid_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PAID', $8, $9, $9)
		`, invID, tenantID, invNumber, spec.Code, cycle, curr, amount, prov, now); err != nil {
			return fmt.Errorf("insert billing invoice: %w", err)
		}

		afterBytes, _ := json.Marshal(map[string]any{
			"plan_code":     spec.Code,
			"billing_cycle": cycle,
			"currency":      curr,
			"amount":        amount.StringFixed(2),
			"invoice":       invNumber,
		})
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_type, entity_id, after_data)
			VALUES ($1, $2, $3, 'billing.plan_changed', 'tenant_subscription', $2, $4)
		`, uuid.Must(uuid.NewV7()), tenantID, actorID, afterBytes); err != nil {
			return fmt.Errorf("insert billing audit log: %w", err)
		}
		return nil
	})
	if err != nil {
		return Overview{}, err
	}
	return s.GetOverview(ctx, tenantID)
}
