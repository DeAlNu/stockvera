package inventory

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

// ErrInsufficientStock is returned when outbound stock movement would breach zero without allow_negative_stock.
type InsufficientStockError struct {
	LocationID uuid.UUID
	ProductID  uuid.UUID
	Available  decimal.Decimal
	Requested  decimal.Decimal
}

func (e *InsufficientStockError) Error() string {
	return fmt.Sprintf("insufficient stock for product %s at location %s: available %s, requested %s",
		e.ProductID, e.LocationID, e.Available.StringFixed(2), e.Requested.StringFixed(2))
}

var ValidTxTypes = map[string]bool{
	"GRN_IN":        true,
	"TRANSFER_OUT":  true,
	"TRANSFER_IN":   true,
	"TRANSFER_LOSS": true,
	"POS_SALE":      true,
	"POS_RETURN":    true,
	"OPNAME_ADJ":    true,
	"MANUAL_ADJ":    true,
}

// MovementInput represents one atomic inventory ledger delta against a location and product.
type MovementInput struct {
	LocationID        uuid.UUID
	SourceLocationID  *uuid.UUID
	ProductID         uuid.UUID
	TxType            string
	RefType           string
	RefID             uuid.UUID
	RefNumber         string
	QtyDelta          decimal.Decimal
	IncomingUnitCost  decimal.Decimal
	Notes             string
	OccurredAt        time.Time
}

// MovementResult captures the persisted balance and ledger snapshot for a movement.
type MovementResult struct {
	LedgerID       uuid.UUID       `json:"ledger_id"`
	LocationID     uuid.UUID       `json:"location_id"`
	ProductID      uuid.UUID       `json:"product_id"`
	TxType         string          `json:"tx_type"`
	QtyDelta       decimal.Decimal `json:"qty_delta"`
	QtyBefore      decimal.Decimal `json:"qty_before"`
	QtyAfter       decimal.Decimal `json:"qty_after"`
	UnitCost       decimal.Decimal `json:"unit_cost"`
	TotalCostDelta decimal.Decimal `json:"total_cost_delta"`
	NewAvgCost     decimal.Decimal `json:"new_avg_cost"`
}

// LedgerService is the single authorized mutator for stock_balances and stock_ledger.
type LedgerService struct {
	pool *pgxpool.Pool
}

// NewLedgerService initializes LedgerService.
func NewLedgerService(pool *pgxpool.Pool) *LedgerService {
	return &LedgerService{pool: pool}
}

// PostMovements executes inventory movements atomically inside an RLS-scoped tenant transaction.
func (s *LedgerService) PostMovements(ctx context.Context, tenantID, actorID uuid.UUID, inputs []MovementInput) ([]MovementResult, error) {
	var results []MovementResult
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var txErr error
		results, txErr = s.RecordMovementsTx(ctx, tx, tenantID, actorID, inputs)
		return txErr
	})
	return results, err
}

// RecordMovementsTx enforces deterministic (location_id, product_id) lock ordering,
// updates stock_balances Moving WAC using exact decimal arithmetic, inserts append-only
// stock_ledger rows, and writes an outbox event.
func (s *LedgerService) RecordMovementsTx(ctx context.Context, tx pgx.Tx, tenantID, actorID uuid.UUID, inputs []MovementInput) ([]MovementResult, error) {
	if len(inputs) == 0 {
		return nil, errors.New("at least one inventory movement is required")
	}

	var allowNegative bool
	if err := tx.QueryRow(ctx, `
		SELECT allow_negative_stock FROM tenant_entitlements WHERE tenant_id = $1
	`, tenantID).Scan(&allowNegative); err != nil {
		return nil, fmt.Errorf("load tenant inventory policy: %w", err)
	}

	// Deterministic sort order prevents lock inversion deadlocks under concurrent load.
	sorted := make([]MovementInput, len(inputs))
	copy(sorted, inputs)
	slices.SortFunc(sorted, func(a, b MovementInput) int {
		if c := strings.Compare(a.LocationID.String(), b.LocationID.String()); c != 0 {
			return c
		}
		if c := strings.Compare(a.ProductID.String(), b.ProductID.String()); c != 0 {
			return c
		}
		return strings.Compare(a.TxType, b.TxType)
	})

	results := make([]MovementResult, 0, len(sorted))
	for _, in := range sorted {
		if !ValidTxTypes[in.TxType] {
			return nil, fmt.Errorf("invalid tx_type %q", in.TxType)
		}
		if in.QtyDelta.IsZero() {
			return nil, errors.New("qty_delta must be non-zero")
		}
		if in.IncomingUnitCost.IsNegative() {
			return nil, errors.New("unit_cost must be >= 0")
		}
		if strings.TrimSpace(in.RefNumber) == "" {
			return nil, errors.New("ref_number is required")
		}
		if in.OccurredAt.IsZero() {
			in.OccurredAt = time.Now().UTC()
		}

		delta := in.QtyDelta.Round(4)

		// Ensure target balance row exists, then take deterministic FOR UPDATE row lock.
		if _, err := tx.Exec(ctx, `
			INSERT INTO stock_balances (tenant_id, location_id, product_id, qty_on_hand, qty_in_transit, avg_cost)
			VALUES ($1, $2, $3, 0, 0, 0)
			ON CONFLICT (tenant_id, location_id, product_id) DO NOTHING
		`, tenantID, in.LocationID, in.ProductID); err != nil {
			return nil, fmt.Errorf("ensure balance row: %w", err)
		}

		var qtyBefore, inTransitBefore, avgCostBefore decimal.Decimal
		if err := tx.QueryRow(ctx, `
			SELECT qty_on_hand, qty_in_transit, avg_cost
			FROM stock_balances
			WHERE tenant_id = $1 AND location_id = $2 AND product_id = $3
			FOR UPDATE
		`, tenantID, in.LocationID, in.ProductID).Scan(&qtyBefore, &inTransitBefore, &avgCostBefore); err != nil {
			return nil, fmt.Errorf("lock balance row: %w", err)
		}

		qtyAfter := qtyBefore.Add(delta).Round(4)
		if delta.IsNegative() && !allowNegative && qtyAfter.IsNegative() {
			return nil, &InsufficientStockError{
				LocationID: in.LocationID,
				ProductID:  in.ProductID,
				Available:  qtyBefore,
				Requested:  delta.Abs(),
			}
		}

		var appliedUnitCost, newAvgCost decimal.Decimal
		newInTransit := inTransitBefore

		if delta.IsPositive() {
			// Inbound movement: update Moving Weighted Average Cost (unless POS_RETURN preserves prior COGS when positive stock exists).
			appliedUnitCost = in.IncomingUnitCost.Round(4)
			if qtyBefore.LessThanOrEqual(decimal.Zero) {
				newAvgCost = appliedUnitCost
			} else {
				totalOldVal := qtyBefore.Mul(avgCostBefore)
				totalNewVal := delta.Mul(appliedUnitCost)
				newAvgCost = totalOldVal.Add(totalNewVal).Div(qtyAfter).Round(4)
			}

			// Optional transit release at source location on TRANSFER_IN.
			if in.TxType == "TRANSFER_IN" && in.SourceLocationID != nil && *in.SourceLocationID != uuid.Nil {
				if _, err := tx.Exec(ctx, `
					UPDATE stock_balances
					SET qty_in_transit = GREATEST(0, qty_in_transit - $4), updated_at = NOW()
					WHERE tenant_id = $1 AND location_id = $2 AND product_id = $3
				`, tenantID, *in.SourceLocationID, in.ProductID, delta); err != nil {
					return nil, fmt.Errorf("release source transit qty: %w", err)
				}
			}
		} else {
			// Outbound movement: preserve Moving WAC, snapshot current WAC on ledger.
			appliedUnitCost = avgCostBefore.Round(4)
			newAvgCost = avgCostBefore.Round(4)
			if in.TxType == "TRANSFER_OUT" {
				newInTransit = inTransitBefore.Add(delta.Abs()).Round(4)
			}
		}

		if _, err := tx.Exec(ctx, `
			UPDATE stock_balances
			SET qty_on_hand = $4, qty_in_transit = $5, avg_cost = $6, updated_at = NOW()
			WHERE tenant_id = $1 AND location_id = $2 AND product_id = $3
		`, tenantID, in.LocationID, in.ProductID, qtyAfter, newInTransit, newAvgCost); err != nil {
			return nil, fmt.Errorf("update stock balance: %w", err)
		}

		ledgerID := uuid.Must(uuid.NewV7())
		totalCostDelta := delta.Mul(appliedUnitCost).Round(2)

		if _, err := tx.Exec(ctx, `
			INSERT INTO stock_ledger (
				id, tenant_id, location_id, product_id, tx_type, ref_type, ref_id, ref_number,
				qty_delta, qty_before, qty_after, unit_cost, total_cost_delta, actor_id, notes, occurred_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
		`, ledgerID, tenantID, in.LocationID, in.ProductID, in.TxType, in.RefType, in.RefID, in.RefNumber,
			delta, qtyBefore, qtyAfter, appliedUnitCost, totalCostDelta, actorID, in.Notes, in.OccurredAt); err != nil {
			return nil, fmt.Errorf("append stock_ledger: %w", err)
		}

		res := MovementResult{
			LedgerID:       ledgerID,
			LocationID:     in.LocationID,
			ProductID:      in.ProductID,
			TxType:         in.TxType,
			QtyDelta:       delta,
			QtyBefore:      qtyBefore,
			QtyAfter:       qtyAfter,
			UnitCost:       appliedUnitCost,
			TotalCostDelta: totalCostDelta,
			NewAvgCost:     newAvgCost,
		}
		results = append(results, res)

		payloadBytes, _ := json.Marshal(res)
		if _, err := tx.Exec(ctx, `
			INSERT INTO outbox_events (id, tenant_id, event_type, payload)
			VALUES ($1, $2, 'inventory.stock_changed', $3)
		`, uuid.Must(uuid.NewV7()), tenantID, payloadBytes); err != nil {
			return nil, fmt.Errorf("insert outbox event: %w", err)
		}
	}

	return results, nil
}
