package demo

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/billing"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/team"
	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/pos"
	"github.com/DeAlNu/stockvera/apps/api/internal/wms"
)

type Seeder struct {
	pool        *pgxpool.Pool
	ledger      *inventory.LedgerService
	teamSvc     *team.Service
	wmsSvc      *wms.Service
	posSvc      *pos.Service
	billSvc     *billing.Service
	intSvc      *integration.Service
}

func NewSeeder(
	pool *pgxpool.Pool,
	ledger *inventory.LedgerService,
	teamSvc *team.Service,
	wmsSvc *wms.Service,
	posSvc *pos.Service,
	billSvc *billing.Service,
	intSvc *integration.Service,
) *Seeder {
	return &Seeder{
		pool:    pool,
		ledger:  ledger,
		teamSvc: teamSvc,
		wmsSvc:  wmsSvc,
		posSvc:  posSvc,
		billSvc: billSvc,
		intSvc:  intSvc,
	}
}

type SeedResult struct {
	AlreadySeeded    bool     `json:"already_seeded"`
	TenantID         uuid.UUID `json:"tenant_id"`
	ProductsCreated  int      `json:"products_created"`
	StaffCreated     int      `json:"staff_created"`
	BatchesCreated   int      `json:"batches_created"`
	OrdersSeeded     int      `json:"orders_seeded"`
	ChannelsSynced   int      `json:"channels_synced"`
	DemoCredentials  []string `json:"demo_credentials"`
}

type seededProduct struct {
	prodID    uuid.UUID
	baseUomID uuid.UUID
	packUomID uuid.UUID
}

// SeedWorkspaceSimulation populates a complete multi-location retail & warehouse demo scenario.
func (s *Seeder) SeedWorkspaceSimulation(ctx context.Context, tenantID, ownerID uuid.UUID) (SeedResult, error) {
	res := SeedResult{TenantID: tenantID}

	var alreadyExists bool
	var whID, st1ID uuid.UUID
	var taxGeneral, taxLuxury, taxExempt uuid.UUID

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS(SELECT 1 FROM products WHERE tenant_id = $1 AND sku = 'MNY-1L' AND deleted_at IS NULL)
		`, tenantID).Scan(&alreadyExists); err != nil {
			return err
		}
		if alreadyExists {
			return nil
		}

		if err := tx.QueryRow(ctx, `SELECT id FROM locations WHERE tenant_id = $1 AND code = 'WH-01' LIMIT 1`, tenantID).Scan(&whID); err != nil {
			return fmt.Errorf("missing WH-01: %w", err)
		}
		if err := tx.QueryRow(ctx, `SELECT id FROM locations WHERE tenant_id = $1 AND code = 'ST-01' LIMIT 1`, tenantID).Scan(&st1ID); err != nil {
			return fmt.Errorf("missing ST-01: %w", err)
		}
		if err := tx.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id = $1 AND code = 'PPN_GENERAL' LIMIT 1`, tenantID).Scan(&taxGeneral); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id = $1 AND code = 'PPN_LUXURY' LIMIT 1`, tenantID).Scan(&taxLuxury); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id = $1 AND code = 'EXEMPT' LIMIT 1`, tenantID).Scan(&taxExempt); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return res, err
	}
	if alreadyExists {
		res.AlreadySeeded = true
		return res, nil
	}

	// 1. Upgrade plan first so staff quotas and Public API entitlements are active.
	if _, err := s.billSvc.ChangePlan(ctx, tenantID, ownerID, "UNIFIED_BUSINESS", "ANNUAL", "IDR", "XENDIT"); err != nil {
		return res, fmt.Errorf("upgrade demo billing plan: %w", err)
	}

	// 2. Add second store branch ST-02 and seed 3 realistic staff accounts + supervisor PIN.
	st2ID := uuid.Must(uuid.NewV7())
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_, insErr := tx.Exec(ctx, `
			INSERT INTO locations (id, tenant_id, code, name, location_type, receipt_locale, use_bin_locations)
			VALUES ($1, $2, 'ST-02', 'South Branch Store', 'STORE', 'id', FALSE)
			ON CONFLICT (tenant_id, code) DO NOTHING
		`, st2ID, tenantID)
		return insErr
	})
	if err != nil {
		return res, err
	}

	if err := s.posSvc.SetSupervisorPIN(ctx, tenantID, ownerID, "12345678"); err != nil {
		return res, err
	}

	staffInputs := []team.CreateMemberInput{
		{Email: "manager@demomart.stockvera.id", FullName: "Rina Wijaya", RoleCode: "MANAGER", Password: "DemoStockvera2026!", SupervisorPIN: "12345678", PreferredLocale: "en"},
		{Email: "warehouse@demomart.stockvera.id", FullName: "Budi Santoso", RoleCode: "WAREHOUSE", Password: "DemoStockvera2026!", PreferredLocale: "id"},
		{Email: "cashier@demomart.stockvera.id", FullName: "Siti Rahma", RoleCode: "CASHIER", Password: "DemoStockvera2026!", PreferredLocale: "id"},
	}
	var cashierID uuid.UUID
	for _, st := range staffInputs {
		m, mErr := s.teamSvc.CreateUser(ctx, tenantID, st)
		if mErr != nil {
			return res, fmt.Errorf("seed staff %s: %w", st.Email, mErr)
		}
		if m.RoleCode == "CASHIER" {
			cashierID = m.ID
		}
		res.StaffCreated++
	}
	if cashierID == uuid.Nil {
		cashierID = ownerID
	}
	res.DemoCredentials = []string{
		"manager@demomart.stockvera.id (MANAGER, PIN: 12345678)",
		"warehouse@demomart.stockvera.id (WAREHOUSE)",
		"cashier@demomart.stockvera.id (CASHIER)",
	}

	// 3. Seed 8 Multi-UoM products, barcodes, and wholesale tier pricing across all 3 tax profiles.
	type prodSeedSpec struct {
		sku, name, cat, baseCode, packCode, barcode string
		taxID                                       uuid.UUID
		conv                                        int64
		basePrice, packPrice                        int64
		tierMin, tierPrice                          int64
	}
	specs := []prodSeedSpec{
		{"MNY-1L", "Cooking Oil 1L", "Groceries", "PCS", "DUS", "899100100101", taxGeneral, 12, 14000, 160000, 5, 13500},
		{"BRS-5KG", "Jasmine Rice 5kg", "Staples", "BAG", "KARUNG", "899100200101", taxExempt, 5, 72000, 350000, 3, 69500},
		{"GUL-1KG", "Cane Sugar 1kg", "Groceries", "PCS", "PACK", "899100300101", taxGeneral, 10, 16500, 158000, 5, 15900},
		{"KOPI-200", "Arabica Roast 200g", "Beverages", "PACK", "BOX", "899100400101", taxGeneral, 12, 34000, 390000, 3, 32000},
		{"SUSU-UHT", "Fresh Dairy UHT 1L", "Dairy", "PCS", "CTN", "899100500101", taxGeneral, 12, 18500, 212000, 6, 17500},
		{"AIR-600", "Mineral Water 600ml", "Beverages", "BTL", "DUS", "899100600101", taxExempt, 24, 3500, 76000, 10, 3200},
		{"SNK-PREM", "Truffle Potato Chips 150g", "Snacks", "CAN", "CASE", "899100700101", taxLuxury, 10, 45000, 430000, 0, 0},
		{"TIS-250", "Facial Tissue 250s", "Household", "BOX", "BALL", "899100800101", taxGeneral, 20, 14500, 275000, 5, 13800},
	}

	prodMap := make(map[string]seededProduct, len(specs))
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		for _, sp := range specs {
			pid := uuid.Must(uuid.NewV7())
			baseUid := uuid.Must(uuid.NewV7())
			packUid := uuid.Must(uuid.NewV7())

			if _, execErr := tx.Exec(ctx, `
				INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
				VALUES ($1, $2, $3, $4, $5, $6, $7)
			`, pid, tenantID, sp.sku, sp.name, sp.cat, sp.baseCode, sp.taxID); execErr != nil {
				return execErr
			}
			if _, execErr := tx.Exec(ctx, `
				INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
				VALUES
					($1, $2, $3, $4, $4, 1, TRUE, $5),
					($6, $2, $3, $7, $7, $8, FALSE, $9)
			`, baseUid, tenantID, pid, sp.baseCode, decimal.NewFromInt(sp.basePrice), packUid, sp.packCode, decimal.NewFromInt(sp.conv), decimal.NewFromInt(sp.packPrice)); execErr != nil {
				return execErr
			}
			if _, execErr := tx.Exec(ctx, `
				INSERT INTO product_barcodes (id, tenant_id, product_uom_id, barcode, is_primary)
				VALUES ($1, $2, $3, $4, TRUE)
			`, uuid.Must(uuid.NewV7()), tenantID, baseUid, sp.barcode); execErr != nil {
				return execErr
			}
			if sp.tierMin > 0 {
				if _, execErr := tx.Exec(ctx, `
					INSERT INTO price_tiers (id, tenant_id, product_uom_id, customer_group_code, min_qty, unit_price)
					VALUES ($1, $2, $3, 'RETAIL', $4, $5)
				`, uuid.Must(uuid.NewV7()), tenantID, baseUid, decimal.NewFromInt(sp.tierMin), decimal.NewFromInt(sp.tierPrice)); execErr != nil {
					return execErr
				}
			}
			prodMap[sp.sku] = seededProduct{prodID: pid, baseUomID: baseUid, packUomID: packUid}
			res.ProductsCreated++
		}
		return nil
	})
	if err != nil {
		return res, fmt.Errorf("seed demo catalog: %w", err)
	}

	// 4. WMS Lifecycle: Suppliers, POs, GRN + Landed Cost, Transfers, Blind Opname, Reorder Alerts & FEFO Batches.
	sup1, err := s.wmsSvc.CreateSupplier(ctx, tenantID, "SUP-01", "PT Sembako Nusantara", "+62-21-5550101", 14)
	if err != nil {
		return res, err
	}
	sup2, err := s.wmsSvc.CreateSupplier(ctx, tenantID, "SUP-02", "CV Kopi & Dairy Mandiri", "+62-22-5550202", 30)
	if err != nil {
		return res, err
	}

	po1, err := s.wmsSvc.CreatePO(ctx, tenantID, ownerID, sup1.ID, whID, "PO-2026-001", []wms.POItemInput{
		{ProductID: prodMap["MNY-1L"].prodID, ProductUomID: prodMap["MNY-1L"].packUomID, QtyOrdered: decimal.NewFromInt(12), UnitCost: decimal.NewFromInt(120000)},
		{ProductID: prodMap["BRS-5KG"].prodID, ProductUomID: prodMap["BRS-5KG"].packUomID, QtyOrdered: decimal.NewFromInt(10), UnitCost: decimal.NewFromInt(295000)},
		{ProductID: prodMap["GUL-1KG"].prodID, ProductUomID: prodMap["GUL-1KG"].packUomID, QtyOrdered: decimal.NewFromInt(8), UnitCost: decimal.NewFromInt(130000)},
	})
	if err != nil {
		return res, err
	}
	var grn1Lines []wms.GRNLineInput
	for _, it := range po1.Items {
		grn1Lines = append(grn1Lines, wms.GRNLineInput{POItemID: it.ID, QtyReceivedDoc: it.QtyOrdered})
	}
	if _, err := s.wmsSvc.PostGRN(ctx, tenantID, ownerID, po1.ID, "GRN-2026-001", decimal.NewFromInt(65000), grn1Lines); err != nil {
		return res, err
	}

	po2, err := s.wmsSvc.CreatePO(ctx, tenantID, ownerID, sup2.ID, whID, "PO-2026-002", []wms.POItemInput{
		{ProductID: prodMap["KOPI-200"].prodID, ProductUomID: prodMap["KOPI-200"].packUomID, QtyOrdered: decimal.NewFromInt(6), UnitCost: decimal.NewFromInt(300000)},
		{ProductID: prodMap["AIR-600"].prodID, ProductUomID: prodMap["AIR-600"].packUomID, QtyOrdered: decimal.NewFromInt(10), UnitCost: decimal.NewFromInt(58000)},
		{ProductID: prodMap["SNK-PREM"].prodID, ProductUomID: prodMap["SNK-PREM"].packUomID, QtyOrdered: decimal.NewFromInt(5), UnitCost: decimal.NewFromInt(310000)},
		{ProductID: prodMap["TIS-250"].prodID, ProductUomID: prodMap["TIS-250"].packUomID, QtyOrdered: decimal.NewFromInt(5), UnitCost: decimal.NewFromInt(215000)},
	})
	if err != nil {
		return res, err
	}
	var grn2Lines []wms.GRNLineInput
	for idx, it := range po2.Items {
		recvQty := it.QtyOrdered
		if idx == 3 {
			recvQty = decimal.NewFromInt(3) // Partial receipt leaving 2 BALL open
		}
		grn2Lines = append(grn2Lines, wms.GRNLineInput{POItemID: it.ID, QtyReceivedDoc: recvQty})
	}
	if _, err := s.wmsSvc.PostGRN(ctx, tenantID, ownerID, po2.ID, "GRN-2026-002", decimal.NewFromInt(40000), grn2Lines); err != nil {
		return res, err
	}

	// FEFO Batches (with Critical 7D and Near 30D alerts)
	now := time.Now().UTC()
	batchSpecs := []wms.ReceiveBatchInput{
		{LocationID: whID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "LOT-UHT-A", ExpiryDate: now.AddDate(0, 0, 4).Format("2006-01-02"), QtyBase: decimal.NewFromInt(18), UnitCost: decimal.NewFromInt(13500)},
		{LocationID: whID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "LOT-UHT-B", ExpiryDate: now.AddDate(0, 0, 22).Format("2006-01-02"), QtyBase: decimal.NewFromInt(24), UnitCost: decimal.NewFromInt(14000)},
		{LocationID: whID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "LOT-UHT-C", ExpiryDate: now.AddDate(0, 0, 95).Format("2006-01-02"), QtyBase: decimal.NewFromInt(48), UnitCost: decimal.NewFromInt(14000)},
		{LocationID: st1ID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "LOT-ST-UHT1", ExpiryDate: now.AddDate(0, 0, 6).Format("2006-01-02"), QtyBase: decimal.NewFromInt(18), UnitCost: decimal.NewFromInt(13800)},
		{LocationID: st1ID, ProductID: prodMap["KOPI-200"].prodID, BatchNumber: "LOT-KPI-01", ExpiryDate: now.AddDate(0, 0, 120).Format("2006-01-02"), QtyBase: decimal.NewFromInt(12), UnitCost: decimal.NewFromInt(25000)},
	}
	for _, bs := range batchSpecs {
		if _, err := s.wmsSvc.ReceiveBatch(ctx, tenantID, ownerID, bs); err != nil {
			return res, fmt.Errorf("seed batch %s: %w", bs.BatchNumber, err)
		}
		res.BatchesCreated++
	}

	// Stock Transfers: TRF-2026-001 received at ST-01, TRF-2026-002 left IN_TRANSIT to ST-02
	trf1, err := s.wmsSvc.DispatchTransfer(ctx, tenantID, ownerID, whID, st1ID, "TRF-2026-001", []wms.TransferLineInput{
		{ProductID: prodMap["MNY-1L"].prodID, ProductUomID: prodMap["MNY-1L"].packUomID, QtyDoc: decimal.NewFromInt(4)},
		{ProductID: prodMap["BRS-5KG"].prodID, ProductUomID: prodMap["BRS-5KG"].baseUomID, QtyDoc: decimal.NewFromInt(18)},
		{ProductID: prodMap["GUL-1KG"].prodID, ProductUomID: prodMap["GUL-1KG"].baseUomID, QtyDoc: decimal.NewFromInt(25)},
		{ProductID: prodMap["KOPI-200"].prodID, ProductUomID: prodMap["KOPI-200"].baseUomID, QtyDoc: decimal.NewFromInt(24)},
		{ProductID: prodMap["AIR-600"].prodID, ProductUomID: prodMap["AIR-600"].packUomID, QtyDoc: decimal.NewFromInt(3)},
		{ProductID: prodMap["SNK-PREM"].prodID, ProductUomID: prodMap["SNK-PREM"].baseUomID, QtyDoc: decimal.NewFromInt(15)},
		{ProductID: prodMap["TIS-250"].prodID, ProductUomID: prodMap["TIS-250"].baseUomID, QtyDoc: decimal.NewFromInt(20)},
	})
	if err != nil {
		return res, err
	}
	var trf1Recv []wms.TransferReceiveLine
	for _, it := range trf1.Items {
		trf1Recv = append(trf1Recv, wms.TransferReceiveLine{TransferItemID: it.ID, QtyReceivedBase: it.QtyShippedBase})
	}
	if _, err := s.wmsSvc.ReceiveTransfer(ctx, tenantID, ownerID, trf1.ID, trf1Recv); err != nil {
		return res, err
	}

	if _, err := s.wmsSvc.DispatchTransfer(ctx, tenantID, ownerID, whID, st2ID, "TRF-2026-002", []wms.TransferLineInput{
		{ProductID: prodMap["MNY-1L"].prodID, ProductUomID: prodMap["MNY-1L"].packUomID, QtyDoc: decimal.NewFromInt(2)},
		{ProductID: prodMap["AIR-600"].prodID, ProductUomID: prodMap["AIR-600"].packUomID, QtyDoc: decimal.NewFromInt(2)},
	}); err != nil {
		return res, err
	}

	// Blind Stock Opname at ST-01 (-2 PCS adjustment on MNY-1L)
	opn, err := s.wmsSvc.StartOpname(ctx, tenantID, ownerID, st1ID, "OPN-2026-001", true)
	if err != nil {
		return res, err
	}
	var opnCounts []wms.OpnameCountInput
	for _, it := range opn.Items {
		var counted decimal.Decimal
		err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `
				SELECT COALESCE(qty_on_hand, 0) FROM stock_balances WHERE tenant_id=$1 AND location_id=$2 AND product_id=$3
			`, tenantID, st1ID, it.ProductID).Scan(&counted)
		})
		if err != nil {
			return res, err
		}
		if it.SKU == "MNY-1L" && counted.GreaterThanOrEqual(decimal.NewFromInt(2)) {
			counted = counted.Sub(decimal.NewFromInt(2))
		}
		opnCounts = append(opnCounts, wms.OpnameCountInput{OpnameItemID: it.ID, CountedQtyBase: counted})
	}
	if _, err := s.wmsSvc.SubmitOpnameCounts(ctx, tenantID, opn.ID, opnCounts); err != nil {
		return res, err
	}
	if _, err := s.wmsSvc.ApproveOpname(ctx, tenantID, ownerID, opn.ID); err != nil {
		return res, err
	}

	// Active Reorder Points at ST-01
	_ = s.wmsSvc.SetReorderPoint(ctx, tenantID, st1ID, prodMap["MNY-1L"].prodID, decimal.NewFromInt(60))
	_ = s.wmsSvc.SetReorderPoint(ctx, tenantID, st1ID, prodMap["SUSU-UHT"].prodID, decimal.NewFromInt(40))
	_ = s.wmsSvc.SetReorderPoint(ctx, tenantID, st1ID, prodMap["SNK-PREM"].prodID, decimal.NewFromInt(20))

	// 5. POS Registers, Historical Closed Shift, Active Open Shift & 6 Completed Orders
	regs, err := s.posSvc.ListRegisters(ctx, tenantID)
	if err != nil || len(regs) == 0 {
		return res, fmt.Errorf("list registers: %w", err)
	}
	reg1 := regs[0]
	_, _, _ = s.posSvc.CreateRegister(ctx, tenantID, st1ID, "REG-02", "Express Counter #02")

	closedShiftID := uuid.Must(uuid.NewV7())
	if _, err := s.posSvc.OpenShift(ctx, tenantID, cashierID, closedShiftID, st1ID, reg1.ID, decimal.NewFromInt(500000)); err != nil {
		return res, err
	}

	demoOrders := []pos.PushOrderInput{
		{
			ID: uuid.Must(uuid.NewV7()), LocationID: st1ID, RegisterID: reg1.ID, ShiftID: closedShiftID,
			ReceiptNumber: "POS-DEMO-001", CustomerGroup: "RETAIL", IsOfflineCreated: false, OccurredAt: now.Add(-48 * time.Hour),
			Items: []pos.PushOrderLineInput{
				{ProductID: prodMap["MNY-1L"].prodID, ProductUomID: prodMap["MNY-1L"].baseUomID, QtyUom: decimal.NewFromInt(6), UnitPrice: decimal.NewFromInt(13500)},
				{ProductID: prodMap["BRS-5KG"].prodID, ProductUomID: prodMap["BRS-5KG"].baseUomID, QtyUom: decimal.NewFromInt(3), UnitPrice: decimal.NewFromInt(69500)},
			},
			Payments: []pos.PushPaymentInput{{Method: "CASH", Amount: decimal.NewFromInt(289500), TenderedAmount: decimal.NewFromInt(300000), ChangeAmount: decimal.NewFromInt(10500)}},
		},
		{
			ID: uuid.Must(uuid.NewV7()), LocationID: st1ID, RegisterID: reg1.ID, ShiftID: closedShiftID,
			ReceiptNumber: "POS-DEMO-002", CustomerGroup: "RETAIL", IsOfflineCreated: false, OccurredAt: now.Add(-36 * time.Hour),
			Items: []pos.PushOrderLineInput{
				{ProductID: prodMap["KOPI-200"].prodID, ProductUomID: prodMap["KOPI-200"].baseUomID, QtyUom: decimal.NewFromInt(4), UnitPrice: decimal.NewFromInt(32000)},
				{ProductID: prodMap["SNK-PREM"].prodID, ProductUomID: prodMap["SNK-PREM"].baseUomID, QtyUom: decimal.NewFromInt(3), UnitPrice: decimal.NewFromInt(45000)},
			},
			Payments: []pos.PushPaymentInput{{Method: "QRIS_DYNAMIC", Amount: decimal.NewFromInt(263000), TenderedAmount: decimal.NewFromInt(263000), ChangeAmount: decimal.Zero, ExternalRef: "QRIS-DEMO-901"}},
		},
		{
			ID: uuid.Must(uuid.NewV7()), LocationID: st1ID, RegisterID: reg1.ID, ShiftID: closedShiftID,
			ReceiptNumber: "POS-DEMO-003", CustomerGroup: "RETAIL", IsOfflineCreated: true, OccurredAt: now.Add(-24 * time.Hour),
			Items: []pos.PushOrderLineInput{
				{ProductID: prodMap["SUSU-UHT"].prodID, ProductUomID: prodMap["SUSU-UHT"].baseUomID, QtyUom: decimal.NewFromInt(6), UnitPrice: decimal.NewFromInt(17500)},
				{ProductID: prodMap["AIR-600"].prodID, ProductUomID: prodMap["AIR-600"].baseUomID, QtyUom: decimal.NewFromInt(12), UnitPrice: decimal.NewFromInt(3200)},
			},
			Payments: []pos.PushPaymentInput{{Method: "QRIS_STATIC", Amount: decimal.NewFromInt(143400), TenderedAmount: decimal.NewFromInt(143400), ChangeAmount: decimal.Zero, ExternalRef: "STATIC-003"}},
		},
		{
			ID: uuid.Must(uuid.NewV7()), LocationID: st1ID, RegisterID: reg1.ID, ShiftID: closedShiftID,
			ReceiptNumber: "POS-DEMO-004", CustomerGroup: "RETAIL", IsOfflineCreated: false, OccurredAt: now.Add(-18 * time.Hour),
			Items: []pos.PushOrderLineInput{
				{ProductID: prodMap["GUL-1KG"].prodID, ProductUomID: prodMap["GUL-1KG"].baseUomID, QtyUom: decimal.NewFromInt(5), UnitPrice: decimal.NewFromInt(15900)},
				{ProductID: prodMap["TIS-250"].prodID, ProductUomID: prodMap["TIS-250"].baseUomID, QtyUom: decimal.NewFromInt(5), UnitPrice: decimal.NewFromInt(13800)},
			},
			Payments: []pos.PushPaymentInput{{Method: "CARD_EDC", Amount: decimal.NewFromInt(148500), TenderedAmount: decimal.NewFromInt(148500), ChangeAmount: decimal.Zero, ExternalRef: "EDC-4410"}},
		},
		{
			ID: uuid.Must(uuid.NewV7()), LocationID: st1ID, RegisterID: reg1.ID, ShiftID: closedShiftID,
			ReceiptNumber: "POS-DEMO-005", CustomerGroup: "RETAIL", IsOfflineCreated: false, OccurredAt: now.Add(-12 * time.Hour),
			Items: []pos.PushOrderLineInput{
				{ProductID: prodMap["BRS-5KG"].prodID, ProductUomID: prodMap["BRS-5KG"].baseUomID, QtyUom: decimal.NewFromInt(4), UnitPrice: decimal.NewFromInt(69500)},
			},
			Payments: []pos.PushPaymentInput{{Method: "CASH", Amount: decimal.NewFromInt(278000), TenderedAmount: decimal.NewFromInt(300000), ChangeAmount: decimal.NewFromInt(22000)}},
		},
	}
	if _, err := s.posSvc.SyncPush(ctx, tenantID, cashierID, demoOrders); err != nil {
		return res, fmt.Errorf("seed demo POS orders batch 1: %w", err)
	}
	res.OrdersSeeded += len(demoOrders)

	if _, err := s.posSvc.RecordCashMovement(ctx, tenantID, closedShiftID, "CASH_IN", decimal.NewFromInt(100000), "Petty cash coins topup"); err != nil {
		return res, err
	}
	if _, err := s.posSvc.CloseShift(ctx, tenantID, closedShiftID, decimal.NewFromInt(1167500)); err != nil {
		return res, err
	}

	// Open current active shift on REG-01 + 1 recent order
	openShiftID := uuid.Must(uuid.NewV7())
	if _, err := s.posSvc.OpenShift(ctx, tenantID, cashierID, openShiftID, st1ID, reg1.ID, decimal.NewFromInt(500000)); err != nil {
		return res, err
	}
	if _, err := s.posSvc.SyncPush(ctx, tenantID, cashierID, []pos.PushOrderInput{
		{
			ID: uuid.Must(uuid.NewV7()), LocationID: st1ID, RegisterID: reg1.ID, ShiftID: openShiftID,
			ReceiptNumber: "POS-DEMO-006", CustomerGroup: "RETAIL", IsOfflineCreated: false, OccurredAt: now.Add(-1 * time.Hour),
			Items: []pos.PushOrderLineInput{
				{ProductID: prodMap["MNY-1L"].prodID, ProductUomID: prodMap["MNY-1L"].baseUomID, QtyUom: decimal.NewFromInt(3), UnitPrice: decimal.NewFromInt(14000)},
				{ProductID: prodMap["KOPI-200"].prodID, ProductUomID: prodMap["KOPI-200"].baseUomID, QtyUom: decimal.NewFromInt(2), UnitPrice: decimal.NewFromInt(34000)},
			},
			Payments: []pos.PushPaymentInput{{Method: "CASH", Amount: decimal.NewFromInt(110000), TenderedAmount: decimal.NewFromInt(150000), ChangeAmount: decimal.NewFromInt(40000)}},
		},
	}); err != nil {
		return res, err
	}
	res.OrdersSeeded++

	// 6. Integrations: API Key + Webhook Endpoint + Shopee & Tokopedia Omnichannel Connections
	if _, err := s.intSvc.CreateAPIKey(ctx, tenantID, "Demo ERP & BI Sync", []string{"inventory:read", "catalog:read"}); err != nil {
		return res, err
	}
	if _, err := s.intSvc.CreateWebhook(ctx, tenantID, "https://erp-demo.example.invalid/webhooks/stockvera", []string{"inventory.stock_changed", "channel.stock_pushed", "webhook.test"}); err != nil {
		return res, err
	}

	shopeeID, err := s.intSvc.ConnectChannel(ctx, tenantID, whID, "SHOPEE", "DemoMart Official Shopee", "shp-demomart-01", decimal.NewFromInt(5))
	if err != nil {
		return res, err
	}
	_, _ = s.intSvc.AddChannelMapping(ctx, tenantID, shopeeID, prodMap["MNY-1L"].prodID, "SHP-1001", "MNY-1L-SHP")
	_, _ = s.intSvc.AddChannelMapping(ctx, tenantID, shopeeID, prodMap["KOPI-200"].prodID, "SHP-1002", "KOPI-200-SHP")
	_, _ = s.intSvc.AddChannelMapping(ctx, tenantID, shopeeID, prodMap["SNK-PREM"].prodID, "SHP-1003", "SNK-PREM-SHP")
	if _, err := s.intSvc.SyncChannelStock(ctx, tenantID, shopeeID); err != nil {
		return res, err
	}
	res.ChannelsSynced++

	tokpedID, err := s.intSvc.ConnectChannel(ctx, tenantID, st1ID, "TOKOPEDIA", "DemoMart Flagship Tokopedia", "tkp-demomart-01", decimal.NewFromInt(2))
	if err != nil {
		return res, err
	}
	_, _ = s.intSvc.AddChannelMapping(ctx, tenantID, tokpedID, prodMap["BRS-5KG"].prodID, "TKP-2001", "BRS-5KG-TKP")
	_, _ = s.intSvc.AddChannelMapping(ctx, tenantID, tokpedID, prodMap["SUSU-UHT"].prodID, "TKP-2002", "SUSU-UHT-TKP")
	if _, err := s.intSvc.SyncChannelStock(ctx, tenantID, tokpedID); err != nil {
		return res, err
	}
	res.ChannelsSynced++

	return res, nil
}
