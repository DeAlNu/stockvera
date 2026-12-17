package wms

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

// Service orchestrates Suppliers, PO -> Partial GRN, IN_TRANSIT Transfers, Blind Opnames, and Reorder Alerts.
// All stock balance and ledger mutations are strictly delegated to inventory.LedgerService.
type Service struct {
	pool   *pgxpool.Pool
	ledger *inventory.LedgerService
}

// NewService constructs a WMS Service.
func NewService(pool *pgxpool.Pool, ledger *inventory.LedgerService) *Service {
	return &Service{pool: pool, ledger: ledger}
}

type Supplier struct {
	ID              uuid.UUID `json:"id"`
	Code            string    `json:"code"`
	Name            string    `json:"name"`
	Phone           string    `json:"phone"`
	PaymentTermDays int       `json:"payment_term_days"`
}

type POItemInput struct {
	ProductID    uuid.UUID       `json:"product_id"`
	ProductUomID uuid.UUID       `json:"product_uom_id"`
	QtyOrdered   decimal.Decimal `json:"qty_ordered"`
	UnitCost     decimal.Decimal `json:"unit_cost"`
}

type POItemView struct {
	ID               uuid.UUID       `json:"id"`
	ProductID        uuid.UUID       `json:"product_id"`
	SKU              string          `json:"sku"`
	ProductName      string          `json:"product_name"`
	ProductUomID     uuid.UUID       `json:"product_uom_id"`
	UomCode          string          `json:"uom_code"`
	ConversionToBase decimal.Decimal `json:"conversion_to_base"`
	QtyOrdered       decimal.Decimal `json:"qty_ordered"`
	QtyReceived      decimal.Decimal `json:"qty_received"`
	UnitCost         decimal.Decimal `json:"unit_cost"`
}

type POView struct {
	ID               uuid.UUID       `json:"id"`
	PONumber         string          `json:"po_number"`
	SupplierID       uuid.UUID       `json:"supplier_id"`
	SupplierName     string          `json:"supplier_name"`
	DestLocationID   uuid.UUID       `json:"dest_location_id"`
	DestLocationName string          `json:"dest_location_name"`
	Status           string          `json:"status"`
	TotalAmount      decimal.Decimal `json:"total_amount"`
	CreatedAt        time.Time       `json:"created_at"`
	Items            []POItemView    `json:"items"`
}

type GRNLineInput struct {
	POItemID       uuid.UUID       `json:"po_item_id"`
	QtyReceivedDoc decimal.Decimal `json:"qty_received_doc"`
}

type GRNView struct {
	ID         uuid.UUID       `json:"id"`
	GRNNumber  string          `json:"grn_number"`
	POID       uuid.UUID       `json:"po_id"`
	PONumber   string          `json:"po_number"`
	POStatus   string          `json:"po_status"`
	LandedCost decimal.Decimal `json:"landed_cost"`
	PostedAt   time.Time       `json:"posted_at"`
}

type TransferLineInput struct {
	ProductID    uuid.UUID       `json:"product_id"`
	ProductUomID uuid.UUID       `json:"product_uom_id"`
	QtyDoc       decimal.Decimal `json:"qty_doc"`
}

type TransferReceiveLine struct {
	TransferItemID    uuid.UUID       `json:"transfer_item_id"`
	QtyReceivedBase   decimal.Decimal `json:"qty_received_base"`
	DiscrepancyReason string          `json:"discrepancy_reason"`
}

type TransferItemView struct {
	ID                uuid.UUID       `json:"id"`
	ProductID         uuid.UUID       `json:"product_id"`
	SKU               string          `json:"sku"`
	ProductName       string          `json:"product_name"`
	UomCode           string          `json:"uom_code"`
	QtyShippedBase    decimal.Decimal `json:"qty_shipped_base"`
	QtyReceivedBase   decimal.Decimal `json:"qty_received_base"`
	UnitCostSnapshot  decimal.Decimal `json:"unit_cost_snapshot"`
	DiscrepancyReason string          `json:"discrepancy_reason"`
}

type TransferView struct {
	ID                 uuid.UUID          `json:"id"`
	TransferNumber     string             `json:"transfer_number"`
	SourceLocationID   uuid.UUID          `json:"source_location_id"`
	SourceLocationName string             `json:"source_location_name"`
	DestLocationID     uuid.UUID          `json:"dest_location_id"`
	DestLocationName   string             `json:"dest_location_name"`
	Status             string             `json:"status"`
	ShippedAt          *time.Time         `json:"shipped_at"`
	ReceivedAt         *time.Time         `json:"received_at"`
	Items              []TransferItemView `json:"items"`
}

type OpnameCountInput struct {
	OpnameItemID   uuid.UUID       `json:"opname_item_id"`
	CountedQtyBase decimal.Decimal `json:"counted_qty_base"`
}

type OpnameItemView struct {
	ID               uuid.UUID        `json:"id"`
	ProductID        uuid.UUID        `json:"product_id"`
	SKU              string           `json:"sku"`
	ProductName      string           `json:"product_name"`
	BaseUomCode      string           `json:"base_uom_code"`
	SystemQtyBase    *decimal.Decimal `json:"system_qty_base"`
	CountedQtyBase   *decimal.Decimal `json:"counted_qty_base"`
	VarianceQtyBase  *decimal.Decimal `json:"variance_qty_base"`
	UnitCostSnapshot decimal.Decimal  `json:"unit_cost_snapshot"`
}

type OpnameView struct {
	ID           uuid.UUID        `json:"id"`
	OpnameNumber string           `json:"opname_number"`
	LocationID   uuid.UUID        `json:"location_id"`
	LocationName string           `json:"location_name"`
	IsBlind      bool             `json:"is_blind"`
	Status       string           `json:"status"`
	ApprovedAt   *time.Time       `json:"approved_at"`
	CreatedAt    time.Time        `json:"created_at"`
	Items        []OpnameItemView `json:"items"`
}

type ReorderAlertView struct {
	LocationID   uuid.UUID       `json:"location_id"`
	LocationCode string          `json:"location_code"`
	LocationName string          `json:"location_name"`
	ProductID    uuid.UUID       `json:"product_id"`
	SKU          string          `json:"sku"`
	ProductName  string          `json:"product_name"`
	BaseUomCode  string          `json:"base_uom_code"`
	QtyOnHand    decimal.Decimal `json:"qty_on_hand"`
	ReorderPoint decimal.Decimal `json:"reorder_point"`
}

func (s *Service) ListSuppliers(ctx context.Context, tenantID uuid.UUID) ([]Supplier, error) {
	var items []Supplier
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, code, name, COALESCE(phone, ''), payment_term_days
			FROM suppliers
			ORDER BY code ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var it Supplier
			if err := rows.Scan(&it.ID, &it.Code, &it.Name, &it.Phone, &it.PaymentTermDays); err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if items == nil {
		items = []Supplier{}
	}
	return items, err
}

func (s *Service) CreateSupplier(ctx context.Context, tenantID uuid.UUID, code, name, phone string, termDays int) (Supplier, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	name = strings.TrimSpace(name)
	if code == "" || name == "" {
		return Supplier{}, errors.New("supplier code and name are required")
	}
	if termDays < 0 {
		termDays = 0
	}
	sup := Supplier{
		ID:              uuid.Must(uuid.NewV7()),
		Code:            code,
		Name:            name,
		Phone:           strings.TrimSpace(phone),
		PaymentTermDays: termDays,
	}
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO suppliers (id, tenant_id, code, name, phone, payment_term_days)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, sup.ID, tenantID, sup.Code, sup.Name, sup.Phone, sup.PaymentTermDays)
		return err
	})
	return sup, err
}

func (s *Service) CreatePO(ctx context.Context, tenantID, actorID, supplierID, destLocationID uuid.UUID, poNumber string, items []POItemInput) (POView, error) {
	if len(items) == 0 {
		return POView{}, errors.New("at least one PO line item is required")
	}
	poNumber = strings.ToUpper(strings.TrimSpace(poNumber))
	if poNumber == "" {
		poNumber = "PO-" + time.Now().UTC().Format("20060102-150405")
	}

	poID := uuid.Must(uuid.NewV7())
	totalAmount := decimal.Zero
	for _, it := range items {
		if !it.QtyOrdered.IsPositive() || it.UnitCost.IsNegative() {
			return POView{}, errors.New("PO item qty_ordered must be > 0 and unit_cost >= 0")
		}
		totalAmount = totalAmount.Add(it.QtyOrdered.Mul(it.UnitCost)).Round(2)
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO purchase_orders (id, tenant_id, po_number, supplier_id, dest_location_id, status, total_amount, created_by)
			VALUES ($1, $2, $3, $4, $5, 'APPROVED', $6, $7)
		`, poID, tenantID, poNumber, supplierID, destLocationID, totalAmount, actorID); err != nil {
			return err
		}
		for _, it := range items {
			if _, err := tx.Exec(ctx, `
				INSERT INTO purchase_order_items (id, tenant_id, po_id, product_id, product_uom_id, qty_ordered, unit_cost)
				VALUES ($1, $2, $3, $4, $5, $6, $7)
			`, uuid.Must(uuid.NewV7()), tenantID, poID, it.ProductID, it.ProductUomID, it.QtyOrdered.Round(4), it.UnitCost.Round(2)); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return POView{}, err
	}
	list, listErr := s.ListPOs(ctx, tenantID, &poID)
	if listErr != nil || len(list) == 0 {
		return POView{}, listErr
	}
	return list[0], nil
}

func (s *Service) ListPOs(ctx context.Context, tenantID uuid.UUID, filterPOID *uuid.UUID) ([]POView, error) {
	var pos []POView
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT po.id, po.po_number, po.supplier_id, sup.name, po.dest_location_id, loc.name, po.status, po.total_amount, po.created_at
			FROM purchase_orders po
			JOIN suppliers sup ON sup.id = po.supplier_id
			JOIN locations loc ON loc.id = po.dest_location_id
			WHERE ($1::uuid IS NULL OR po.id = $1)
			ORDER BY po.created_at DESC
			LIMIT 100
		`, filterPOID)
		if err != nil {
			return err
		}
		defer rows.Close()

		idxMap := make(map[uuid.UUID]int)
		var ids []uuid.UUID
		for rows.Next() {
			var po POView
			if err := rows.Scan(&po.ID, &po.PONumber, &po.SupplierID, &po.SupplierName, &po.DestLocationID, &po.DestLocationName, &po.Status, &po.TotalAmount, &po.CreatedAt); err != nil {
				return err
			}
			po.Items = []POItemView{}
			idxMap[po.ID] = len(pos)
			pos = append(pos, po)
			ids = append(ids, po.ID)
		}
		if rows.Err() != nil || len(ids) == 0 {
			return rows.Err()
		}

		iRows, err := tx.Query(ctx, `
			SELECT poi.id, poi.po_id, poi.product_id, p.sku, p.name, poi.product_uom_id, pu.uom_code, pu.conversion_to_base,
			       poi.qty_ordered, poi.qty_received, poi.unit_cost
			FROM purchase_order_items poi
			JOIN products p ON p.id = poi.product_id
			JOIN product_uoms pu ON pu.id = poi.product_uom_id
			WHERE poi.po_id = ANY($1)
			ORDER BY p.sku ASC
		`, ids)
		if err != nil {
			return err
		}
		defer iRows.Close()
		for iRows.Next() {
			var poID uuid.UUID
			var it POItemView
			if err := iRows.Scan(&it.ID, &poID, &it.ProductID, &it.SKU, &it.ProductName, &it.ProductUomID, &it.UomCode, &it.ConversionToBase, &it.QtyOrdered, &it.QtyReceived, &it.UnitCost); err != nil {
				return err
			}
			if idx, ok := idxMap[poID]; ok {
				pos[idx].Items = append(pos[idx].Items, it)
			}
		}
		return iRows.Err()
	})
	if pos == nil {
		pos = []POView{}
	}
	return pos, err
}

func (s *Service) PostGRN(ctx context.Context, tenantID, actorID, poID uuid.UUID, grnNumber string, landedCost decimal.Decimal, lines []GRNLineInput) (GRNView, error) {
	if len(lines) == 0 {
		return GRNView{}, errors.New("at least one GRN line is required")
	}
	if landedCost.IsNegative() {
		return GRNView{}, errors.New("landed_cost must be >= 0")
	}
	grnNumber = strings.ToUpper(strings.TrimSpace(grnNumber))
	if grnNumber == "" {
		grnNumber = "GRN-" + time.Now().UTC().Format("20060102-150405")
	}

	grnID := uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	var out GRNView

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var poNumber, poStatus string
		var destLocID uuid.UUID
		if err := tx.QueryRow(ctx, `
			SELECT po_number, status, dest_location_id
			FROM purchase_orders
			WHERE id = $1
			FOR UPDATE
		`, poID).Scan(&poNumber, &poStatus, &destLocID); err != nil {
			return fmt.Errorf("load PO: %w", err)
		}
		if poStatus != "APPROVED" && poStatus != "PARTIALLY_RECEIVED" {
			return fmt.Errorf("PO %s with status %s cannot receive goods", poNumber, poStatus)
		}

		type resolvedLine struct {
			poItemID    uuid.UUID
			prodID      uuid.UUID
			uomID       uuid.UUID
			qtyDoc      decimal.Decimal
			qtyBase     decimal.Decimal
			docUnitCost decimal.Decimal
		}
		resolved := make([]resolvedLine, 0, len(lines))
		totalBaseQty := decimal.Zero

		for _, ln := range lines {
			if !ln.QtyReceivedDoc.IsPositive() {
				return errors.New("qty_received_doc must be > 0")
			}
			var prodID, uomID uuid.UUID
			var qtyOrdered, qtyReceived, docUnitCost, conv decimal.Decimal
			if err := tx.QueryRow(ctx, `
				SELECT poi.product_id, poi.product_uom_id, poi.qty_ordered, poi.qty_received, poi.unit_cost, pu.conversion_to_base
				FROM purchase_order_items poi
				JOIN product_uoms pu ON pu.id = poi.product_uom_id
				WHERE poi.id = $1 AND poi.po_id = $2
				FOR UPDATE OF poi
			`, ln.POItemID, poID).Scan(&prodID, &uomID, &qtyOrdered, &qtyReceived, &docUnitCost, &conv); err != nil {
				return fmt.Errorf("load PO item %s: %w", ln.POItemID, err)
			}

			remaining := qtyOrdered.Sub(qtyReceived)
			if ln.QtyReceivedDoc.GreaterThan(remaining) {
				return fmt.Errorf("received qty %s exceeds remaining PO qty %s", ln.QtyReceivedDoc, remaining)
			}

			qtyBase := ln.QtyReceivedDoc.Mul(conv).Round(4)
			totalBaseQty = totalBaseQty.Add(qtyBase)
			resolved = append(resolved, resolvedLine{
				poItemID:    ln.POItemID,
				prodID:      prodID,
				uomID:       uomID,
				qtyDoc:      ln.QtyReceivedDoc.Round(4),
				qtyBase:     qtyBase,
				docUnitCost: docUnitCost,
			})
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO goods_receipts (id, tenant_id, grn_number, po_id, location_id, status, landed_cost, received_by, posted_at)
			VALUES ($1, $2, $3, $4, $5, 'POSTED', $6, $7, $8)
		`, grnID, tenantID, grnNumber, poID, destLocID, landedCost.Round(2), actorID, now); err != nil {
			return fmt.Errorf("insert goods_receipt: %w", err)
		}

		movements := make([]inventory.MovementInput, 0, len(resolved))
		for _, rl := range resolved {
			allocatedLanded := decimal.Zero
			if landedCost.IsPositive() && totalBaseQty.IsPositive() {
				allocatedLanded = landedCost.Mul(rl.qtyBase).Div(totalBaseQty)
			}
			lineCostTotal := rl.docUnitCost.Mul(rl.qtyDoc).Add(allocatedLanded)
			unitCostBase := lineCostTotal.Div(rl.qtyBase).Round(4)

			if _, err := tx.Exec(ctx, `
				INSERT INTO goods_receipt_items (id, tenant_id, grn_id, po_item_id, product_id, product_uom_id, qty_received_doc, qty_received_base, unit_cost_base)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			`, uuid.Must(uuid.NewV7()), tenantID, grnID, rl.poItemID, rl.prodID, rl.uomID, rl.qtyDoc, rl.qtyBase, unitCostBase); err != nil {
				return fmt.Errorf("insert goods_receipt_item: %w", err)
			}

			if _, err := tx.Exec(ctx, `
				UPDATE purchase_order_items
				SET qty_received = qty_received + $1
				WHERE id = $2
			`, rl.qtyDoc, rl.poItemID); err != nil {
				return fmt.Errorf("update po item received qty: %w", err)
			}

			movements = append(movements, inventory.MovementInput{
				LocationID:       destLocID,
				ProductID:        rl.prodID,
				TxType:           "GRN_IN",
				RefType:          "GOODS_RECEIPT",
				RefID:            grnID,
				RefNumber:        grnNumber,
				QtyDelta:         rl.qtyBase,
				IncomingUnitCost: unitCostBase,
				Notes:            "PO " + poNumber,
				OccurredAt:       now,
			})
		}

		if _, err := s.ledger.RecordMovementsTx(ctx, tx, tenantID, actorID, movements); err != nil {
			return err
		}

		var unfulfilledCount int
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*) FROM purchase_order_items WHERE po_id = $1 AND qty_received < qty_ordered
		`, poID).Scan(&unfulfilledCount); err != nil {
			return err
		}
		nextStatus := "COMPLETED"
		if unfulfilledCount > 0 {
			nextStatus = "PARTIALLY_RECEIVED"
		}
		if _, err := tx.Exec(ctx, `UPDATE purchase_orders SET status = $1 WHERE id = $2`, nextStatus, poID); err != nil {
			return err
		}

		out = GRNView{
			ID:         grnID,
			GRNNumber:  grnNumber,
			POID:       poID,
			PONumber:   poNumber,
			POStatus:   nextStatus,
			LandedCost: landedCost.Round(2),
			PostedAt:   now,
		}
		return nil
	})
	return out, err
}

func (s *Service) DispatchTransfer(ctx context.Context, tenantID, actorID, sourceLocID, destLocID uuid.UUID, transferNum string, lines []TransferLineInput) (TransferView, error) {
	if sourceLocID == destLocID {
		return TransferView{}, errors.New("source and destination locations must differ")
	}
	if len(lines) == 0 {
		return TransferView{}, errors.New("at least one transfer item is required")
	}
	transferNum = strings.ToUpper(strings.TrimSpace(transferNum))
	if transferNum == "" {
		transferNum = "TRF-" + time.Now().UTC().Format("20060102-150405")
	}

	transferID := uuid.Must(uuid.NewV7())
	now := time.Now().UTC()

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO stock_transfers (id, tenant_id, transfer_number, source_location_id, dest_location_id, status, shipped_by, shipped_at)
			VALUES ($1, $2, $3, $4, $5, 'IN_TRANSIT', $6, $7)
		`, transferID, tenantID, transferNum, sourceLocID, destLocID, actorID, now); err != nil {
			return err
		}

		movements := make([]inventory.MovementInput, 0, len(lines))
		type pendingItem struct {
			prodID  uuid.UUID
			uomID   uuid.UUID
			qtyBase decimal.Decimal
		}
		pending := make([]pendingItem, 0, len(lines))

		for _, ln := range lines {
			if !ln.QtyDoc.IsPositive() {
				return errors.New("transfer quantity must be > 0")
			}
			var conv decimal.Decimal
			if err := tx.QueryRow(ctx, `
				SELECT conversion_to_base FROM product_uoms WHERE id = $1 AND product_id = $2
			`, ln.ProductUomID, ln.ProductID).Scan(&conv); err != nil {
				return fmt.Errorf("invalid product_uom_id: %w", err)
			}
			qtyBase := ln.QtyDoc.Mul(conv).Round(4)
			pending = append(pending, pendingItem{prodID: ln.ProductID, uomID: ln.ProductUomID, qtyBase: qtyBase})
			movements = append(movements, inventory.MovementInput{
				LocationID: sourceLocID,
				ProductID:  ln.ProductID,
				TxType:     "TRANSFER_OUT",
				RefType:    "STOCK_TRANSFER",
				RefID:      transferID,
				RefNumber:  transferNum,
				QtyDelta:   qtyBase.Neg(),
				Notes:      "Dispatch transfer " + transferNum,
				OccurredAt: now,
			})
		}

		results, err := s.ledger.RecordMovementsTx(ctx, tx, tenantID, actorID, movements)
		if err != nil {
			return err
		}

		costByProd := make(map[uuid.UUID]decimal.Decimal, len(results))
		for _, r := range results {
			costByProd[r.ProductID] = r.UnitCost
		}

		for _, p := range pending {
			if _, err := tx.Exec(ctx, `
				INSERT INTO stock_transfer_items (id, tenant_id, transfer_id, product_id, product_uom_id, qty_shipped_base, unit_cost_snapshot)
				VALUES ($1, $2, $3, $4, $5, $6, $7)
			`, uuid.Must(uuid.NewV7()), tenantID, transferID, p.prodID, p.uomID, p.qtyBase, costByProd[p.prodID]); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return TransferView{}, err
	}
	list, listErr := s.ListTransfers(ctx, tenantID, &transferID)
	if listErr != nil || len(list) == 0 {
		return TransferView{}, listErr
	}
	return list[0], nil
}

func (s *Service) ListTransfers(ctx context.Context, tenantID uuid.UUID, filterID *uuid.UUID) ([]TransferView, error) {
	var transfers []TransferView
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT st.id, st.transfer_number, st.source_location_id, src.name, st.dest_location_id, dst.name, st.status, st.shipped_at, st.received_at
			FROM stock_transfers st
			JOIN locations src ON src.id = st.source_location_id
			JOIN locations dst ON dst.id = st.dest_location_id
			WHERE ($1::uuid IS NULL OR st.id = $1)
			ORDER BY st.created_at DESC
			LIMIT 100
		`, filterID)
		if err != nil {
			return err
		}
		defer rows.Close()

		idxMap := make(map[uuid.UUID]int)
		var ids []uuid.UUID
		for rows.Next() {
			var tr TransferView
			if err := rows.Scan(&tr.ID, &tr.TransferNumber, &tr.SourceLocationID, &tr.SourceLocationName, &tr.DestLocationID, &tr.DestLocationName, &tr.Status, &tr.ShippedAt, &tr.ReceivedAt); err != nil {
				return err
			}
			tr.Items = []TransferItemView{}
			idxMap[tr.ID] = len(transfers)
			transfers = append(transfers, tr)
			ids = append(ids, tr.ID)
		}
		if rows.Err() != nil || len(ids) == 0 {
			return rows.Err()
		}

		iRows, err := tx.Query(ctx, `
			SELECT sti.id, sti.transfer_id, sti.product_id, p.sku, p.name, pu.uom_code,
			       sti.qty_shipped_base, sti.qty_received_base, sti.unit_cost_snapshot, COALESCE(sti.discrepancy_reason, '')
			FROM stock_transfer_items sti
			JOIN products p ON p.id = sti.product_id
			JOIN product_uoms pu ON pu.id = sti.product_uom_id
			WHERE sti.transfer_id = ANY($1)
			ORDER BY p.sku ASC
		`, ids)
		if err != nil {
			return err
		}
		defer iRows.Close()
		for iRows.Next() {
			var tid uuid.UUID
			var it TransferItemView
			if err := iRows.Scan(&it.ID, &tid, &it.ProductID, &it.SKU, &it.ProductName, &it.UomCode, &it.QtyShippedBase, &it.QtyReceivedBase, &it.UnitCostSnapshot, &it.DiscrepancyReason); err != nil {
				return err
			}
			if idx, ok := idxMap[tid]; ok {
				transfers[idx].Items = append(transfers[idx].Items, it)
			}
		}
		return iRows.Err()
	})
	if transfers == nil {
		transfers = []TransferView{}
	}
	return transfers, err
}

func (s *Service) ReceiveTransfer(ctx context.Context, tenantID, actorID, transferID uuid.UUID, lines []TransferReceiveLine) (TransferView, error) {
	if len(lines) == 0 {
		return TransferView{}, errors.New("at least one received line is required")
	}
	now := time.Now().UTC()

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var trNumber, status string
		var srcLocID, dstLocID uuid.UUID
		if err := tx.QueryRow(ctx, `
			SELECT transfer_number, source_location_id, dest_location_id, status
			FROM stock_transfers
			WHERE id = $1
			FOR UPDATE
		`, transferID).Scan(&trNumber, &srcLocID, &dstLocID, &status); err != nil {
			return fmt.Errorf("load transfer: %w", err)
		}
		if status != "IN_TRANSIT" {
			return fmt.Errorf("transfer %s with status %s is not IN_TRANSIT", trNumber, status)
		}

		disputed := false
		movements := make([]inventory.MovementInput, 0, len(lines))
		for _, ln := range lines {
			if ln.QtyReceivedBase.IsNegative() {
				return errors.New("qty_received_base must be >= 0")
			}
			var prodID uuid.UUID
			var shippedBase, costSnapshot decimal.Decimal
			if err := tx.QueryRow(ctx, `
				SELECT product_id, qty_shipped_base, unit_cost_snapshot
				FROM stock_transfer_items
				WHERE id = $1 AND transfer_id = $2
				FOR UPDATE
			`, ln.TransferItemID, transferID).Scan(&prodID, &shippedBase, &costSnapshot); err != nil {
				return fmt.Errorf("load transfer item %s: %w", ln.TransferItemID, err)
			}
			if ln.QtyReceivedBase.GreaterThan(shippedBase) {
				return fmt.Errorf("received qty %s exceeds shipped qty %s", ln.QtyReceivedBase, shippedBase)
			}

			if !ln.QtyReceivedBase.Equal(shippedBase) {
				disputed = true
				shortage := shippedBase.Sub(ln.QtyReceivedBase)
				if _, err := tx.Exec(ctx, `
					UPDATE stock_balances
					SET qty_in_transit = GREATEST(0, qty_in_transit - $4), updated_at = NOW()
					WHERE tenant_id = $1 AND location_id = $2 AND product_id = $3
				`, tenantID, srcLocID, prodID, shortage); err != nil {
					return err
				}
			}

			if _, err := tx.Exec(ctx, `
				UPDATE stock_transfer_items
				SET qty_received_base = $1, discrepancy_reason = NULLIF($2, '')
				WHERE id = $3
			`, ln.QtyReceivedBase.Round(4), strings.TrimSpace(ln.DiscrepancyReason), ln.TransferItemID); err != nil {
				return err
			}

			if ln.QtyReceivedBase.IsPositive() {
				movements = append(movements, inventory.MovementInput{
					LocationID:       dstLocID,
					SourceLocationID: &srcLocID,
					ProductID:        prodID,
					TxType:           "TRANSFER_IN",
					RefType:          "STOCK_TRANSFER",
					RefID:            transferID,
					RefNumber:        trNumber,
					QtyDelta:         ln.QtyReceivedBase.Round(4),
					IncomingUnitCost: costSnapshot,
					Notes:            "Receive transfer " + trNumber,
					OccurredAt:       now,
				})
			}
		}

		if len(movements) > 0 {
			if _, err := s.ledger.RecordMovementsTx(ctx, tx, tenantID, actorID, movements); err != nil {
				return err
			}
		}

		nextStatus := "RECEIVED"
		if disputed {
			nextStatus = "DISPUTED"
		}
		_, err := tx.Exec(ctx, `
			UPDATE stock_transfers
			SET status = $1, received_by = $2, received_at = $3
			WHERE id = $4
		`, nextStatus, actorID, now, transferID)
		return err
	})
	if err != nil {
		return TransferView{}, err
	}
	list, listErr := s.ListTransfers(ctx, tenantID, &transferID)
	if listErr != nil || len(list) == 0 {
		return TransferView{}, listErr
	}
	return list[0], nil
}

func (s *Service) StartOpname(ctx context.Context, tenantID, actorID, locationID uuid.UUID, opnameNumber string, isBlind bool) (OpnameView, error) {
	opnameNumber = strings.ToUpper(strings.TrimSpace(opnameNumber))
	if opnameNumber == "" {
		opnameNumber = "OPN-" + time.Now().UTC().Format("20060102-150405")
	}
	opnameID := uuid.Must(uuid.NewV7())

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO stock_opnames (id, tenant_id, opname_number, location_id, is_blind, status, created_by)
			VALUES ($1, $2, $3, $4, $5, 'COUNTING', $6)
		`, opnameID, tenantID, opnameNumber, locationID, isBlind, actorID); err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT p.id, COALESCE(sb.qty_on_hand, 0), COALESCE(sb.avg_cost, 0)
			FROM products p
			LEFT JOIN stock_balances sb ON sb.product_id = p.id AND sb.location_id = $1
			WHERE p.deleted_at IS NULL AND COALESCE(sb.qty_on_hand, 0) <> 0
			ORDER BY p.sku ASC
		`, locationID)
		if err != nil {
			return err
		}
		defer rows.Close()

		type seedRow struct {
			prodID uuid.UUID
			qty    decimal.Decimal
			cost   decimal.Decimal
		}
		var seeds []seedRow
		for rows.Next() {
			var sr seedRow
			if err := rows.Scan(&sr.prodID, &sr.qty, &sr.cost); err != nil {
				return err
			}
			seeds = append(seeds, sr)
		}
		if rows.Err() != nil {
			return rows.Err()
		}
		if len(seeds) == 0 {
			return errors.New("no stocked products at selected location to opname")
		}

		for _, sr := range seeds {
			if _, err := tx.Exec(ctx, `
				INSERT INTO stock_opname_items (id, tenant_id, opname_id, product_id, system_qty_base, unit_cost_snapshot)
				VALUES ($1, $2, $3, $4, $5, $6)
			`, uuid.Must(uuid.NewV7()), tenantID, opnameID, sr.prodID, sr.qty, sr.cost); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return OpnameView{}, err
	}
	list, listErr := s.ListOpnames(ctx, tenantID, &opnameID)
	if listErr != nil || len(list) == 0 {
		return OpnameView{}, listErr
	}
	return list[0], nil
}

func (s *Service) ListOpnames(ctx context.Context, tenantID uuid.UUID, filterID *uuid.UUID) ([]OpnameView, error) {
	var opnames []OpnameView
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT so.id, so.opname_number, so.location_id, l.name, so.is_blind, so.status, so.approved_at, so.created_at
			FROM stock_opnames so
			JOIN locations l ON l.id = so.location_id
			WHERE ($1::uuid IS NULL OR so.id = $1)
			ORDER BY so.created_at DESC
			LIMIT 100
		`, filterID)
		if err != nil {
			return err
		}
		defer rows.Close()

		idxMap := make(map[uuid.UUID]int)
		var ids []uuid.UUID
		for rows.Next() {
			var op OpnameView
			if err := rows.Scan(&op.ID, &op.OpnameNumber, &op.LocationID, &op.LocationName, &op.IsBlind, &op.Status, &op.ApprovedAt, &op.CreatedAt); err != nil {
				return err
			}
			op.Items = []OpnameItemView{}
			idxMap[op.ID] = len(opnames)
			opnames = append(opnames, op)
			ids = append(ids, op.ID)
		}
		if rows.Err() != nil || len(ids) == 0 {
			return rows.Err()
		}

		iRows, err := tx.Query(ctx, `
			SELECT soi.id, soi.opname_id, soi.product_id, p.sku, p.name, p.base_uom_code,
			       soi.system_qty_base, soi.counted_qty_base, soi.variance_qty_base, soi.unit_cost_snapshot
			FROM stock_opname_items soi
			JOIN products p ON p.id = soi.product_id
			WHERE soi.opname_id = ANY($1)
			ORDER BY p.sku ASC
		`, ids)
		if err != nil {
			return err
		}
		defer iRows.Close()
		for iRows.Next() {
			var opID uuid.UUID
			var it OpnameItemView
			var sysQty, varQty decimal.Decimal
			var countedQty *decimal.Decimal
			if err := iRows.Scan(&it.ID, &opID, &it.ProductID, &it.SKU, &it.ProductName, &it.BaseUomCode, &sysQty, &countedQty, &varQty, &it.UnitCostSnapshot); err != nil {
				return err
			}
			if idx, ok := idxMap[opID]; ok {
				op := &opnames[idx]
				it.CountedQtyBase = countedQty
				// Enforce Blind Opname rule: hide system balance & variance while COUNTING.
				if !(op.IsBlind && op.Status == "COUNTING") {
					sCopy := sysQty
					vCopy := varQty
					it.SystemQtyBase = &sCopy
					it.VarianceQtyBase = &vCopy
				}
				op.Items = append(op.Items, it)
			}
		}
		return iRows.Err()
	})
	if opnames == nil {
		opnames = []OpnameView{}
	}
	return opnames, err
}

func (s *Service) SubmitOpnameCounts(ctx context.Context, tenantID, opnameID uuid.UUID, counts []OpnameCountInput) (OpnameView, error) {
	if len(counts) == 0 {
		return OpnameView{}, errors.New("at least one physical count is required")
	}
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM stock_opnames WHERE id = $1 FOR UPDATE`, opnameID).Scan(&status); err != nil {
			return err
		}
		if status != "COUNTING" && status != "REVIEW_VARIANCE" {
			return fmt.Errorf("opname status %s cannot accept count updates", status)
		}
		for _, c := range counts {
			if c.CountedQtyBase.IsNegative() {
				return errors.New("counted_qty_base must be >= 0")
			}
			if _, err := tx.Exec(ctx, `
				UPDATE stock_opname_items
				SET counted_qty_base = $1
				WHERE id = $2 AND opname_id = $3
			`, c.CountedQtyBase.Round(4), c.OpnameItemID, opnameID); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `UPDATE stock_opnames SET status = 'REVIEW_VARIANCE' WHERE id = $1`, opnameID)
		return err
	})
	if err != nil {
		return OpnameView{}, err
	}
	list, listErr := s.ListOpnames(ctx, tenantID, &opnameID)
	if listErr != nil || len(list) == 0 {
		return OpnameView{}, listErr
	}
	return list[0], nil
}

func (s *Service) ApproveOpname(ctx context.Context, tenantID, actorID, opnameID uuid.UUID) (OpnameView, error) {
	now := time.Now().UTC()
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var opNumber, status string
		var locID uuid.UUID
		if err := tx.QueryRow(ctx, `
			SELECT opname_number, location_id, status FROM stock_opnames WHERE id = $1 FOR UPDATE
		`, opnameID).Scan(&opNumber, &locID, &status); err != nil {
			return err
		}
		if status != "REVIEW_VARIANCE" {
			return fmt.Errorf("opname %s must be in REVIEW_VARIANCE before approval", opNumber)
		}

		rows, err := tx.Query(ctx, `
			SELECT product_id, counted_qty_base, variance_qty_base, unit_cost_snapshot
			FROM stock_opname_items
			WHERE opname_id = $1
		`, opnameID)
		if err != nil {
			return err
		}
		defer rows.Close()

		var movements []inventory.MovementInput
		for rows.Next() {
			var prodID uuid.UUID
			var countedQty *decimal.Decimal
			var varQty, unitCost decimal.Decimal
			if err := rows.Scan(&prodID, &countedQty, &varQty, &unitCost); err != nil {
				return err
			}
			if countedQty == nil {
				return errors.New("all opname items must have physical count entered before approval")
			}
			if !varQty.IsZero() {
				movements = append(movements, inventory.MovementInput{
					LocationID:       locID,
					ProductID:        prodID,
					TxType:           "OPNAME_ADJ",
					RefType:          "STOCK_OPNAME",
					RefID:            opnameID,
					RefNumber:        opNumber,
					QtyDelta:         varQty,
					IncomingUnitCost: unitCost,
					Notes:            "Approved stock opname variance",
					OccurredAt:       now,
				})
			}
		}
		if rows.Err() != nil {
			return rows.Err()
		}

		if len(movements) > 0 {
			if _, err := s.ledger.RecordMovementsTx(ctx, tx, tenantID, actorID, movements); err != nil {
				return err
			}
		}

		_, err = tx.Exec(ctx, `
			UPDATE stock_opnames
			SET status = 'APPROVED', approved_by = $1, approved_at = $2
			WHERE id = $3
		`, actorID, now, opnameID)
		return err
	})
	if err != nil {
		return OpnameView{}, err
	}
	list, listErr := s.ListOpnames(ctx, tenantID, &opnameID)
	if listErr != nil || len(list) == 0 {
		return OpnameView{}, listErr
	}
	return list[0], nil
}

func (s *Service) SetReorderPoint(ctx context.Context, tenantID, locationID, productID uuid.UUID, reorderPoint decimal.Decimal) error {
	if reorderPoint.IsNegative() {
		return errors.New("reorder_point must be >= 0")
	}
	return db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO stock_balances (tenant_id, location_id, product_id, qty_on_hand, qty_in_transit, avg_cost, reorder_point)
			VALUES ($1, $2, $3, 0, 0, 0, $4)
			ON CONFLICT (tenant_id, location_id, product_id) DO UPDATE SET
				reorder_point = EXCLUDED.reorder_point,
				updated_at = NOW()
		`, tenantID, locationID, productID, reorderPoint.Round(4)); err != nil {
			return err
		}
		return nil
	})
}

func (s *Service) ListReorderAlerts(ctx context.Context, tenantID uuid.UUID) ([]ReorderAlertView, error) {
	var alerts []ReorderAlertView
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT sb.location_id, l.code, l.name, sb.product_id, p.sku, p.name, p.base_uom_code, sb.qty_on_hand, sb.reorder_point
			FROM stock_balances sb
			JOIN locations l ON l.id = sb.location_id
			JOIN products p ON p.id = sb.product_id
			WHERE sb.reorder_point > 0 AND sb.qty_on_hand <= sb.reorder_point
			ORDER BY l.code ASC, p.sku ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a ReorderAlertView
			if err := rows.Scan(&a.LocationID, &a.LocationCode, &a.LocationName, &a.ProductID, &a.SKU, &a.ProductName, &a.BaseUomCode, &a.QtyOnHand, &a.ReorderPoint); err != nil {
				return err
			}
			alerts = append(alerts, a)
		}
		return rows.Err()
	})
	if alerts == nil {
		alerts = []ReorderAlertView{}
	}
	return alerts, err
}
