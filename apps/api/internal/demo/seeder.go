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
	pool    *pgxpool.Pool
	ledger  *inventory.LedgerService
	teamSvc *team.Service
	wmsSvc  *wms.Service
	posSvc  *pos.Service
	billSvc *billing.Service
	intSvc  *integration.Service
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
	AlreadySeeded   bool      `json:"already_seeded"`
	TenantID        uuid.UUID `json:"tenant_id"`
	LocationsTotal  int       `json:"locations_total"`
	ProductsCreated int       `json:"products_created"`
	StaffCreated    int       `json:"staff_created"`
	BatchesCreated  int       `json:"batches_created"`
	OrdersSeeded    int       `json:"orders_seeded"`
	ChannelsSynced  int       `json:"channels_synced"`
	DemoCredentials []string  `json:"demo_credentials"`
}

type seededProduct struct {
	prodID    uuid.UUID
	baseUomID uuid.UUID
	packUomID uuid.UUID
	price     int64
	tierMin   int64
	tierPrice int64
	costBase  int64
}

type prodSeedSpec struct {
	sku, name, cat, baseCode, packCode, barcode string
	taxKey                                      string
	conv                                        int64
	basePrice, packPrice                        int64
	tierMin, tierPrice                          int64
	packCost                                    int64
}

var minimarketCatalog = []prodSeedSpec{
	// Staples (Sembako & Pokok)
	{"BRS-5KG", "Beras Pandan Wangi 5kg", "Staples", "BAG", "KARUNG", "899100200101", "exempt", 5, 74500, 362000, 3, 72000, 305000},
	{"BRS-10KG", "Beras Setra Ramos 10kg", "Staples", "BAG", "BAL", "899100200102", "exempt", 4, 146000, 570000, 2, 142000, 485000},
	{"TPG-1KG", "Tepung Terigu Segitiga 1kg", "Staples", "PCS", "DUS", "899100200103", "general", 12, 13500, 154000, 5, 12800, 126000},
	{"TEL-10", "Telur Ayam Negeri Isi 10", "Staples", "PACK", "IKAT", "899100200104", "exempt", 10, 29000, 280000, 3, 27500, 235000},
	{"IND-GRG", "Indomie Mi Goreng Original", "Staples", "PCS", "DUS", "899100200105", "general", 40, 3500, 128000, 10, 3200, 109000},
	{"IND-ST", "Indomie Soto Mie Spesial", "Staples", "PCS", "DUS", "899100200106", "general", 40, 3400, 125000, 10, 3150, 106000},
	// Groceries (Bahan Masak & Dapur)
	{"MNY-1L", "Minyak Goreng Pouch 1L", "Groceries", "PCS", "DUS", "899100100101", "general", 12, 17500, 204000, 5, 16900, 172000},
	{"MNY-2L", "Minyak Goreng Pouch 2L", "Groceries", "PCS", "DUS", "899100100102", "general", 6, 34500, 199000, 3, 33500, 168000},
	{"GUL-1KG", "Gula Pasir Kristal 1kg", "Groceries", "PCS", "BAL", "899100300101", "general", 20, 18000, 348000, 5, 17500, 292000},
	{"KCP-550", "Kecap Manis Botol 550ml", "Groceries", "BTL", "DUS", "899100300102", "general", 12, 24500, 282000, 4, 23500, 234000},
	{"SAO-340", "Saus Sambal Ekstra Pedas 340ml", "Groceries", "BTL", "DUS", "899100300103", "general", 24, 15500, 355000, 6, 14800, 292000},
	{"GRM-500", "Garam Beryodium Halus 500g", "Groceries", "PCS", "PACK", "899100300104", "general", 20, 6500, 122000, 5, 6000, 96000},
	// Beverages (Minuman)
	{"AIR-600", "Air Mineral Botol 600ml", "Beverages", "BTL", "DUS", "899100600101", "exempt", 24, 3500, 74000, 10, 3200, 56000},
	{"AIR-1500", "Air Mineral Botol 1.5L", "Beverages", "BTL", "DUS", "899100600102", "exempt", 12, 6500, 70000, 6, 6000, 52000},
	{"TEH-350", "Teh Melati Botol 350ml", "Beverages", "BTL", "DUS", "899100600103", "general", 24, 5000, 110000, 6, 4600, 86000},
	{"KOPI-200", "Kopi Arabika Bubuk 200g", "Beverages", "PACK", "BOX", "899100400101", "general", 12, 34000, 390000, 3, 32000, 312000},
	{"KOPI-RTD", "Kopi Susu Gula Aren 240ml", "Beverages", "CAN", "TRAY", "899100400102", "general", 24, 8500, 192000, 6, 8000, 152000},
	{"ISO-500", "Minuman Isotonik 500ml", "Beverages", "BTL", "DUS", "899100400103", "general", 24, 7500, 168000, 6, 7000, 134000},
	// Dairy (Susu & Olahan)
	{"SUSU-UHT", "Susu UHT Full Cream 1L", "Dairy", "PCS", "CTN", "899100500101", "general", 12, 19500, 224000, 6, 18500, 182000},
	{"SUSU-COK", "Susu UHT Cokelat 250ml", "Dairy", "PCS", "CTN", "899100500102", "general", 24, 6500, 146000, 6, 6000, 118000},
	{"YOG-120", "Yogurt Drink Strawberry 120ml", "Dairy", "BTL", "PACK", "899100500103", "general", 12, 7000, 78000, 4, 6500, 60000},
	{"KJU-165", "Keju Cheddar Olahan 165g", "Dairy", "BOX", "DUS", "899100500104", "general", 12, 23000, 264000, 3, 21800, 218000},
	{"MNT-200", "Margarin Serbaguna 200g", "Dairy", "PACK", "DUS", "899100500105", "general", 24, 11500, 262000, 5, 10900, 216000},
	// Snacks (Makanan Ringan)
	{"SNK-PREM", "Keripik Kentang Truffle 150g", "Snacks", "CAN", "CASE", "899100700101", "luxury", 10, 45000, 430000, 0, 0, 325000},
	{"SNK-CHZ", "Keripik Singkong Keju 68g", "Snacks", "PCS", "DUS", "899100700102", "general", 20, 11000, 208000, 5, 10200, 164000},
	{"BSK-130", "Biskuit Sandwich Cokelat 130g", "Snacks", "PACK", "DUS", "899100700103", "general", 24, 9500, 216000, 6, 9000, 174000},
	{"WFR-145", "Wafer Krim Vanila 145g", "Snacks", "PACK", "DUS", "899100700104", "general", 24, 10500, 238000, 6, 9800, 192000},
	{"KCG-200", "Kacang Panggang Bawang 200g", "Snacks", "PACK", "DUS", "899100700105", "general", 16, 17500, 266000, 4, 16500, 212000},
	// Household (Rumah Tangga)
	{"TIS-250", "Tisu Wajah Lembut 250 Helai", "Household", "BOX", "BALL", "899100800101", "general", 20, 15000, 286000, 5, 14200, 224000},
	{"DTR-800", "Deterjen Cair Konsentrat 800ml", "Household", "PCS", "DUS", "899100800102", "general", 12, 22500, 258000, 4, 21500, 208000},
	{"SBG-750", "Sabun Cuci Piring Jeruk Nipis 750ml", "Household", "PCS", "DUS", "899100800103", "general", 12, 16500, 188000, 4, 15600, 148000},
	{"PLG-800", "Cairan Pembersih Lantai 800ml", "Household", "PCS", "DUS", "899100800104", "general", 12, 14500, 165000, 4, 13800, 128000},
	{"BTR-AA", "Baterai Alkaline AA Isi 4", "Household", "PACK", "BOX", "899100800105", "general", 12, 24000, 274000, 3, 22500, 214000},
	// Personal Care (Perawatan Diri)
	{"SHP-340", "Sampo Anti Ketombe 340ml", "Personal Care", "BTL", "DUS", "899100900101", "general", 12, 34500, 396000, 3, 32900, 314000},
	{"SBN-450", "Sabun Mandi Cair Refill 450ml", "Personal Care", "PCS", "DUS", "899100900102", "general", 12, 25500, 294000, 4, 24200, 232000},
	{"PST-190", "Pasta Gigi Mint Segar 190g", "Personal Care", "PCS", "DUS", "899100900103", "general", 24, 16000, 366000, 6, 15200, 292000},
	{"DEO-50", "Deodorant Roll On 50ml", "Personal Care", "BTL", "DUS", "899100900104", "general", 12, 22000, 252000, 3, 20900, 196000},
	// Fresh & Bakery (Segar & Roti)
	{"ROT-TWR", "Roti Tawar Kupas Premium", "Fresh & Bakery", "PACK", "CRATE", "899101000101", "general", 10, 18500, 174000, 3, 17500, 134000},
	{"ROT-CKL", "Roti Isi Cokelat Keju 70g", "Fresh & Bakery", "PCS", "BOX", "899101000102", "general", 20, 7000, 132000, 5, 6500, 96000},
	{"SRM-250", "Selai Kacang Creamy 250g", "Fresh & Bakery", "JAR", "DUS", "899101000103", "general", 12, 28500, 326000, 3, 27000, 260000},
}

// SeedWorkspaceSimulation populates a full 3-store Indonesian minimarket & DC simulation.
func (s *Seeder) SeedWorkspaceSimulation(ctx context.Context, tenantID, ownerID uuid.UUID) (SeedResult, error) {
	res := SeedResult{TenantID: tenantID}

	var alreadySeededV2 bool
	var whID, st1ID uuid.UUID
	var taxGeneral, taxLuxury, taxExempt uuid.UUID

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS(SELECT 1 FROM products WHERE tenant_id = $1 AND sku = 'IND-GRG' AND deleted_at IS NULL)
		`, tenantID).Scan(&alreadySeededV2); err != nil {
			return err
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
	if alreadySeededV2 {
		res.AlreadySeeded = true
		res.LocationsTotal = 7
		return res, nil
	}

	// 1. Ensure Enterprise entitlements so quotas support 7 locations, 40 SKUs, 7 staff, and 4 registers.
	_, _ = s.billSvc.ChangePlan(ctx, tenantID, ownerID, "ENTERPRISE", "ANNUAL", "IDR", "XENDIT")

	// 2. Build 7 locations: 1 Central Distribution Center + 3 Minimarket branches (Rak Display + Gudang Belakang).
	locIDs := map[string]uuid.UUID{"WH-01": whID, "ST-01": st1ID}
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		// Rename primary DC and Store 1 cleanly for Indonesian minimarket realism.
		_, _ = tx.Exec(ctx, `UPDATE locations SET name = 'DC Jabodetabek (Gudang Pusat)' WHERE tenant_id = $1 AND code = 'WH-01'`, tenantID)
		_, _ = tx.Exec(ctx, `UPDATE locations SET name = 'Gerai Sudirman - Rak Display' WHERE tenant_id = $1 AND code = 'ST-01'`, tenantID)

		extraLocs := []struct {
			code, name, ltype string
			useBins           bool
		}{
			{"ST-01-GD", "Gerai Sudirman - Gudang Belakang", "WAREHOUSE", false},
			{"ST-02", "Gerai Kemang - Rak Display", "STORE", false},
			{"ST-02-GD", "Gerai Kemang - Gudang Belakang", "WAREHOUSE", false},
			{"ST-03", "Gerai Bintaro - Rak Display", "STORE", false},
			{"ST-03-GD", "Gerai Bintaro - Gudang Belakang", "WAREHOUSE", false},
		}
		for _, loc := range extraLocs {
			var lid uuid.UUID
			qErr := tx.QueryRow(ctx, `SELECT id FROM locations WHERE tenant_id = $1 AND code = $2 LIMIT 1`, tenantID, loc.code).Scan(&lid)
			if qErr != nil {
				lid = uuid.Must(uuid.NewV7())
				if _, insErr := tx.Exec(ctx, `
					INSERT INTO locations (id, tenant_id, code, name, location_type, receipt_locale, use_bin_locations)
					VALUES ($1, $2, $3, $4, $5, 'id', $6)
				`, lid, tenantID, loc.code, loc.name, loc.ltype, loc.useBins); insErr != nil {
					return insErr
				}
			} else {
				_, _ = tx.Exec(ctx, `UPDATE locations SET name = $3 WHERE tenant_id = $1 AND id = $2`, tenantID, lid, loc.name)
			}
			locIDs[loc.code] = lid
		}
		return nil
	})
	if err != nil {
		return res, fmt.Errorf("seed 7 minimarket locations: %w", err)
	}
	res.LocationsTotal = len(locIDs)

	// 3. Supervisor PIN + Staff accounts (idempotent create).
	_ = s.posSvc.SetSupervisorPIN(ctx, tenantID, ownerID, "12345678")
	staffInputs := []team.CreateMemberInput{
		{Email: "manager@demomart.stockvera.id", FullName: "Rina Wijaya", RoleCode: "MANAGER", Password: "DemoStockvera2026!", SupervisorPIN: "12345678", PreferredLocale: "id"},
		{Email: "warehouse@demomart.stockvera.id", FullName: "Budi Santoso", RoleCode: "WAREHOUSE", Password: "DemoStockvera2026!", PreferredLocale: "id"},
		{Email: "cashier@demomart.stockvera.id", FullName: "Siti Rahma", RoleCode: "CASHIER", Password: "DemoStockvera2026!", PreferredLocale: "id"},
		{Email: "cashier2@demomart.stockvera.id", FullName: "Andi Pratama", RoleCode: "CASHIER", Password: "DemoStockvera2026!", PreferredLocale: "id"},
		{Email: "cashier3@demomart.stockvera.id", FullName: "Dewi Lestari", RoleCode: "CASHIER", Password: "DemoStockvera2026!", PreferredLocale: "id"},
		{Email: "accountant@demomart.stockvera.id", FullName: "Hendra Wijaya", RoleCode: "ACCOUNTANT", Password: "DemoStockvera2026!", PreferredLocale: "id"},
	}
	for _, st := range staffInputs {
		if _, mErr := s.teamSvc.CreateUser(ctx, tenantID, st); mErr == nil {
			res.StaffCreated++
		}
	}
	var cashier1ID, cashier2ID, cashier3ID uuid.UUID
	_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_ = tx.QueryRow(ctx, `SELECT id FROM users WHERE tenant_id=$1 AND LOWER(email)='cashier@demomart.stockvera.id'`, tenantID).Scan(&cashier1ID)
		_ = tx.QueryRow(ctx, `SELECT id FROM users WHERE tenant_id=$1 AND LOWER(email)='cashier2@demomart.stockvera.id'`, tenantID).Scan(&cashier2ID)
		_ = tx.QueryRow(ctx, `SELECT id FROM users WHERE tenant_id=$1 AND LOWER(email)='cashier3@demomart.stockvera.id'`, tenantID).Scan(&cashier3ID)
		return nil
	})
	if cashier1ID == uuid.Nil {
		cashier1ID = ownerID
	}
	if cashier2ID == uuid.Nil {
		cashier2ID = cashier1ID
	}
	if cashier3ID == uuid.Nil {
		cashier3ID = cashier1ID
	}
	res.DemoCredentials = []string{
		"manager@demomart.stockvera.id (MANAGER, PIN: 12345678)",
		"warehouse@demomart.stockvera.id (WAREHOUSE)",
		"cashier@demomart.stockvera.id (CASHIER - Sudirman)",
		"cashier2@demomart.stockvera.id (CASHIER - Kemang)",
		"cashier3@demomart.stockvera.id (CASHIER - Bintaro)",
		"accountant@demomart.stockvera.id (ACCOUNTANT)",
	}

	// 4. Seed all 40 Indonesian Minimarket SKUs across 8 categories (idempotent per SKU).
	taxID := func(k string) uuid.UUID {
		switch k {
		case "exempt":
			return taxExempt
		case "luxury":
			return taxLuxury
		default:
			return taxGeneral
		}
	}
	prodMap := make(map[string]seededProduct, len(minimarketCatalog))
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		for _, sp := range minimarketCatalog {
			var pid, baseUid, packUid uuid.UUID
			qErr := tx.QueryRow(ctx, `SELECT id FROM products WHERE tenant_id=$1 AND sku=$2 AND deleted_at IS NULL LIMIT 1`, tenantID, sp.sku).Scan(&pid)
			if qErr == nil {
				_ = tx.QueryRow(ctx, `SELECT id FROM product_uoms WHERE tenant_id=$1 AND product_id=$2 AND is_base_uom=TRUE LIMIT 1`, tenantID, pid).Scan(&baseUid)
				_ = tx.QueryRow(ctx, `SELECT id FROM product_uoms WHERE tenant_id=$1 AND product_id=$2 AND is_base_uom=FALSE LIMIT 1`, tenantID, pid).Scan(&packUid)
				if packUid == uuid.Nil {
					packUid = baseUid
				}
				prodMap[sp.sku] = seededProduct{
					prodID: pid, baseUomID: baseUid, packUomID: packUid,
					price: sp.basePrice, tierMin: sp.tierMin, tierPrice: sp.tierPrice,
					costBase: sp.packCost / maxInt64(sp.conv, 1),
				}
				continue
			}

			pid = uuid.Must(uuid.NewV7())
			baseUid = uuid.Must(uuid.NewV7())
			packUid = uuid.Must(uuid.NewV7())

			if _, execErr := tx.Exec(ctx, `
				INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
				VALUES ($1, $2, $3, $4, $5, $6, $7)
			`, pid, tenantID, sp.sku, sp.name, sp.cat, sp.baseCode, taxID(sp.taxKey)); execErr != nil {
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
			_, _ = tx.Exec(ctx, `
				INSERT INTO product_barcodes (id, tenant_id, product_uom_id, barcode, is_primary)
				VALUES ($1, $2, $3, $4, TRUE)
				ON CONFLICT DO NOTHING
			`, uuid.Must(uuid.NewV7()), tenantID, baseUid, sp.barcode)
			if sp.tierMin > 0 {
				_, _ = tx.Exec(ctx, `
					INSERT INTO price_tiers (id, tenant_id, product_uom_id, customer_group_code, min_qty, unit_price)
					VALUES ($1, $2, $3, 'RETAIL', $4, $5)
				`, uuid.Must(uuid.NewV7()), tenantID, baseUid, decimal.NewFromInt(sp.tierMin), decimal.NewFromInt(sp.tierPrice))
			}
			prodMap[sp.sku] = seededProduct{
				prodID: pid, baseUomID: baseUid, packUomID: packUid,
				price: sp.basePrice, tierMin: sp.tierMin, tierPrice: sp.tierPrice,
				costBase: sp.packCost / maxInt64(sp.conv, 1),
			}
			res.ProductsCreated++
		}
		return nil
	})
	if err != nil {
		return res, fmt.Errorf("seed 40 minimarket SKUs: %w", err)
	}

	// 5. Suppliers (5 realistic Indonesian FMCG distributors).
	supMap := make(map[string]uuid.UUID)
	suppliersSpec := []struct {
		code, name, phone string
		terms             int
	}{
		{"SUP-01", "PT Sembako Nusantara", "+62-21-5550101", 14},
		{"SUP-02", "CV Kopi & Dairy Mandiri", "+62-22-5550202", 30},
		{"SUP-03", "PT Indofood Distribusi Jaya", "+62-21-5550303", 21},
		{"SUP-04", "PT Unilever Retail Partner", "+62-21-5550404", 30},
		{"SUP-05", "PT Sari Roti & Fresh Bakery", "+62-21-5550505", 7},
	}
	for _, sp := range suppliersSpec {
		sup, sErr := s.wmsSvc.CreateSupplier(ctx, tenantID, sp.code, sp.name, sp.phone, sp.terms)
		if sErr == nil {
			supMap[sp.code] = sup.ID
		} else {
			var existingID uuid.UUID
			_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
				return tx.QueryRow(ctx, `SELECT id FROM suppliers WHERE tenant_id=$1 AND code=$2 LIMIT 1`, tenantID, sp.code).Scan(&existingID)
			})
			supMap[sp.code] = existingID
		}
	}

	// 6. Purchase Orders & GRN into DC Jabodetabek (WH-01):
	//    3 full GRNs, 1 PARTIAL receipt, 1 ORDERED awaiting supplier shipment.
	suffix := time.Now().UTC().Format("0102")
	poBatches := []struct {
		poNo, grnNo, sup string
		landed           int64
		receiveMode      string // full | partial | none
		skus             []string
		packQty          int64
	}{
		{"PO-MM-" + suffix + "-01", "GRN-MM-" + suffix + "-01", "SUP-01", 180000, "full",
			[]string{"BRS-5KG", "BRS-10KG", "TPG-1KG", "TEL-10", "MNY-1L", "MNY-2L", "GUL-1KG", "KCP-550", "SAO-340", "GRM-500"}, 18},
		{"PO-MM-" + suffix + "-02", "GRN-MM-" + suffix + "-02", "SUP-03", 145000, "full",
			[]string{"IND-GRG", "IND-ST", "AIR-600", "AIR-1500", "TEH-350", "ISO-500", "SNK-CHZ", "BSK-130", "WFR-145", "KCG-200"}, 16},
		{"PO-MM-" + suffix + "-03", "GRN-MM-" + suffix + "-03", "SUP-02", 120000, "full",
			[]string{"KOPI-200", "KOPI-RTD", "SUSU-UHT", "SUSU-COK", "YOG-120", "KJU-165", "MNT-200", "SNK-PREM"}, 12},
		{"PO-MM-" + suffix + "-04", "GRN-MM-" + suffix + "-04", "SUP-04", 95000, "partial",
			[]string{"TIS-250", "DTR-800", "SBG-750", "PLG-800", "BTR-AA", "SHP-340", "SBN-450", "PST-190", "DEO-50"}, 14},
		{"PO-MM-" + suffix + "-05", "", "SUP-05", 0, "none",
			[]string{"ROT-TWR", "ROT-CKL", "SRM-250"}, 10},
	}

	specMap := make(map[string]prodSeedSpec, len(minimarketCatalog))
	for _, sp := range minimarketCatalog {
		specMap[sp.sku] = sp
	}

	for _, pb := range poBatches {
		supID := supMap[pb.sup]
		if supID == uuid.Nil {
			continue
		}
		var items []wms.POItemInput
		for _, sku := range pb.skus {
			pr := prodMap[sku]
			sp := specMap[sku]
			items = append(items, wms.POItemInput{
				ProductID: pr.prodID, ProductUomID: pr.packUomID,
				QtyOrdered: decimal.NewFromInt(pb.packQty),
				UnitCost:   decimal.NewFromInt(sp.packCost),
			})
		}
		po, poErr := s.wmsSvc.CreatePO(ctx, tenantID, ownerID, supID, whID, pb.poNo, items)
		if poErr != nil {
			continue
		}
		if pb.receiveMode == "none" {
			continue
		}
		var grnLines []wms.GRNLineInput
		for idx, it := range po.Items {
			q := it.QtyOrdered
			if pb.receiveMode == "partial" && idx >= len(po.Items)-2 {
				q = decimal.NewFromInt(pb.packQty / 2)
			}
			grnLines = append(grnLines, wms.GRNLineInput{POItemID: it.ID, QtyReceivedDoc: q})
		}
		_, _ = s.wmsSvc.PostGRN(ctx, tenantID, ownerID, po.ID, pb.grnNo, decimal.NewFromInt(pb.landed), grnLines)
	}

	// Receive initial fresh bakery stock into DC via ledger service so all 3 stores can stock bakery items.
	for _, bSku := range []string{"ROT-TWR", "ROT-CKL", "SRM-250"} {
		pr := prodMap[bSku]
		_, _ = s.ledger.PostMovements(ctx, tenantID, ownerID, []inventory.MovementInput{{
			LocationID: whID, ProductID: pr.prodID, TxType: "GRN_IN",
			RefType: "GRN", RefID: uuid.Must(uuid.NewV7()), RefNumber: "GRN-BAKERY-" + bSku,
			QtyDelta:         decimal.NewFromInt(120),
			IncomingUnitCost: decimal.NewFromInt(pr.costBase),
			Notes:            "Initial bakery DC stock",
			OccurredAt:       time.Now().UTC(),
		}})
	}

	// 7. FEFO Expiry Batches across DC and all 3 minimarket branches (14 batches: Critical, Warning, Healthy).
	now := time.Now().UTC()
	fefoSpecs := []wms.ReceiveBatchInput{
		{LocationID: whID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "MM-UHT-DC-CRIT", ExpiryDate: now.AddDate(0, 0, 4).Format("2006-01-02"), QtyBase: decimal.NewFromInt(24), UnitCost: decimal.NewFromInt(15200)},
		{LocationID: whID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "MM-UHT-DC-WARN", ExpiryDate: now.AddDate(0, 0, 19).Format("2006-01-02"), QtyBase: decimal.NewFromInt(48), UnitCost: decimal.NewFromInt(15200)},
		{LocationID: whID, ProductID: prodMap["SUSU-UHT"].prodID, BatchNumber: "MM-UHT-DC-OK", ExpiryDate: now.AddDate(0, 0, 110).Format("2006-01-02"), QtyBase: decimal.NewFromInt(96), UnitCost: decimal.NewFromInt(15100)},
		{LocationID: locIDs["ST-01"], ProductID: prodMap["ROT-TWR"].prodID, BatchNumber: "MM-ROT-S1-CRIT", ExpiryDate: now.AddDate(0, 0, 2).Format("2006-01-02"), QtyBase: decimal.NewFromInt(14), UnitCost: decimal.NewFromInt(13400)},
		{LocationID: locIDs["ST-02"], ProductID: prodMap["ROT-TWR"].prodID, BatchNumber: "MM-ROT-S2-CRIT", ExpiryDate: now.AddDate(0, 0, 3).Format("2006-01-02"), QtyBase: decimal.NewFromInt(10), UnitCost: decimal.NewFromInt(13400)},
		{LocationID: locIDs["ST-03"], ProductID: prodMap["ROT-CKL"].prodID, BatchNumber: "MM-RCK-S3-WARN", ExpiryDate: now.AddDate(0, 0, 12).Format("2006-01-02"), QtyBase: decimal.NewFromInt(22), UnitCost: decimal.NewFromInt(4800)},
		{LocationID: locIDs["ST-01"], ProductID: prodMap["YOG-120"].prodID, BatchNumber: "MM-YOG-S1-CRIT", ExpiryDate: now.AddDate(0, 0, 5).Format("2006-01-02"), QtyBase: decimal.NewFromInt(18), UnitCost: decimal.NewFromInt(5000)},
		{LocationID: locIDs["ST-02"], ProductID: prodMap["YOG-120"].prodID, BatchNumber: "MM-YOG-S2-WARN", ExpiryDate: now.AddDate(0, 0, 16).Format("2006-01-02"), QtyBase: decimal.NewFromInt(24), UnitCost: decimal.NewFromInt(5000)},
		{LocationID: locIDs["ST-01-GD"], ProductID: prodMap["SUSU-COK"].prodID, BatchNumber: "MM-SCK-GD1-OK", ExpiryDate: now.AddDate(0, 0, 95).Format("2006-01-02"), QtyBase: decimal.NewFromInt(48), UnitCost: decimal.NewFromInt(4900)},
		{LocationID: locIDs["ST-02-GD"], ProductID: prodMap["KJU-165"].prodID, BatchNumber: "MM-KJU-GD2-WARN", ExpiryDate: now.AddDate(0, 0, 24).Format("2006-01-02"), QtyBase: decimal.NewFromInt(20), UnitCost: decimal.NewFromInt(18100)},
		{LocationID: locIDs["ST-03-GD"], ProductID: prodMap["KOPI-RTD"].prodID, BatchNumber: "MM-KPR-GD3-OK", ExpiryDate: now.AddDate(0, 0, 130).Format("2006-01-02"), QtyBase: decimal.NewFromInt(60), UnitCost: decimal.NewFromInt(6300)},
		{LocationID: locIDs["ST-03"], ProductID: prodMap["MNT-200"].prodID, BatchNumber: "MM-MNT-S3-WARN", ExpiryDate: now.AddDate(0, 0, 27).Format("2006-01-02"), QtyBase: decimal.NewFromInt(16), UnitCost: decimal.NewFromInt(9000)},
		{LocationID: whID, ProductID: prodMap["TEL-10"].prodID, BatchNumber: "MM-TEL-DC-WARN", ExpiryDate: now.AddDate(0, 0, 11).Format("2006-01-02"), QtyBase: decimal.NewFromInt(30), UnitCost: decimal.NewFromInt(23500)},
		{LocationID: locIDs["ST-01"], ProductID: prodMap["KOPI-200"].prodID, BatchNumber: "MM-KPI-S1-OK", ExpiryDate: now.AddDate(0, 0, 160).Format("2006-01-02"), QtyBase: decimal.NewFromInt(24), UnitCost: decimal.NewFromInt(26000)},
	}
	for _, bs := range fefoSpecs {
		if _, err := s.wmsSvc.ReceiveBatch(ctx, tenantID, ownerID, bs); err == nil {
			res.BatchesCreated++
		}
	}

	// 8. Stock Replenishment Transfers: populate all 3 minimarket Rak Display & Gudang Belakang + 3 IN_TRANSIT shipments!
	dispatchAndReceive := func(ref string, fromID, toID uuid.UUID, skus []string, packs int64, receive bool) {
		var lines []wms.TransferLineInput
		for _, sku := range skus {
			pr := prodMap[sku]
			lines = append(lines, wms.TransferLineInput{
				ProductID: pr.prodID, ProductUomID: pr.packUomID,
				QtyDoc: decimal.NewFromInt(packs),
			})
		}
		trf, tErr := s.wmsSvc.DispatchTransfer(ctx, tenantID, ownerID, fromID, toID, ref, lines)
		if tErr != nil || !receive {
			return
		}
		var recvLines []wms.TransferReceiveLine
		for _, it := range trf.Items {
			recvLines = append(recvLines, wms.TransferReceiveLine{TransferItemID: it.ID, QtyReceivedBase: it.QtyShippedBase})
		}
		_, _ = s.wmsSvc.ReceiveTransfer(ctx, tenantID, ownerID, trf.ID, recvLines)
	}

	allSKUs := make([]string, 0, len(minimarketCatalog))
	for _, sp := range minimarketCatalog {
		allSKUs = append(allSKUs, sp.sku)
	}

	// Completed replenishment to all 3 branches (both Rak Display and Gudang Belakang)
	dispatchAndReceive("TRF-MM-"+suffix+"-S1D", whID, locIDs["ST-01"], allSKUs, 2, true)
	dispatchAndReceive("TRF-MM-"+suffix+"-S1G", whID, locIDs["ST-01-GD"], allSKUs[:20], 2, true)
	dispatchAndReceive("TRF-MM-"+suffix+"-S2D", whID, locIDs["ST-02"], allSKUs, 2, true)
	dispatchAndReceive("TRF-MM-"+suffix+"-S2G", whID, locIDs["ST-02-GD"], allSKUs[10:30], 2, true)
	dispatchAndReceive("TRF-MM-"+suffix+"-S3D", whID, locIDs["ST-03"], allSKUs, 1, true)
	dispatchAndReceive("TRF-MM-"+suffix+"-S3G", whID, locIDs["ST-03-GD"], allSKUs[20:], 2, true)

	// 3 Active IN_TRANSIT shipments currently en route from DC to each branch!
	dispatchAndReceive("TRF-INTRANSIT-S1-"+suffix, whID, locIDs["ST-01-GD"], []string{"MNY-1L", "IND-GRG", "AIR-600", "SUSU-UHT"}, 2, false)
	dispatchAndReceive("TRF-INTRANSIT-S2-"+suffix, whID, locIDs["ST-02-GD"], []string{"BRS-5KG", "GUL-1KG", "KOPI-200", "TIS-250"}, 1, false)
	dispatchAndReceive("TRF-INTRANSIT-S3-"+suffix, whID, locIDs["ST-03"], []string{"IND-ST", "TEH-350", "SNK-CHZ", "DTR-800"}, 1, false)

	// 9. Reorder Points across all 3 Rak Display locations so smart alerts stay actionable & realistic.
	reorderSpecs := []struct {
		loc, sku string
		minQty   int64
	}{
		{"ST-01", "MNY-1L", 40}, {"ST-01", "BRS-5KG", 20}, {"ST-01", "IND-GRG", 120}, {"ST-01", "SUSU-UHT", 36},
		{"ST-01", "AIR-600", 80}, {"ST-01", "TIS-250", 40},
		{"ST-02", "MNY-2L", 24}, {"ST-02", "GUL-1KG", 40}, {"ST-02", "KOPI-200", 30}, {"ST-02", "SNK-PREM", 20},
		{"ST-02", "SHP-340", 24},
		{"ST-03", "BRS-10KG", 12}, {"ST-03", "TEL-10", 25}, {"ST-03", "DTR-800", 24}, {"ST-03", "ROT-TWR", 20},
		{"ST-03", "SBN-450", 24},
	}
	for _, rp := range reorderSpecs {
		_ = s.wmsSvc.SetReorderPoint(ctx, tenantID, locIDs[rp.loc], prodMap[rp.sku].prodID, decimal.NewFromInt(rp.minQty))
	}

	// 10. Blind Stock Opname at Kemang (ST-02)
	if opn, opnErr := s.wmsSvc.StartOpname(ctx, tenantID, ownerID, locIDs["ST-02"], "OPN-MM-"+suffix+"-01", true); opnErr == nil {
		var counts []wms.OpnameCountInput
		for _, it := range opn.Items {
			var onHand decimal.Decimal
			_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
				return tx.QueryRow(ctx, `SELECT COALESCE(qty_on_hand,0) FROM stock_balances WHERE tenant_id=$1 AND location_id=$2 AND product_id=$3`,
					tenantID, locIDs["ST-02"], it.ProductID).Scan(&onHand)
			})
			if (it.SKU == "MNY-1L" || it.SKU == "SNK-CHZ") && onHand.GreaterThanOrEqual(decimal.NewFromInt(2)) {
				onHand = onHand.Sub(decimal.NewFromInt(2))
			}
			counts = append(counts, wms.OpnameCountInput{OpnameItemID: it.ID, CountedQtyBase: onHand})
		}
		_, _ = s.wmsSvc.SubmitOpnameCounts(ctx, tenantID, opn.ID, counts)
		_, _ = s.wmsSvc.ApproveOpname(ctx, tenantID, ownerID, opn.ID)
	}

	// 11. POS Registers across 3 branches & 45 Orders spread over the past 21 days!
	regs, _ := s.posSvc.ListRegisters(ctx, tenantID)
	var reg1, reg2, reg3 uuid.UUID
	if len(regs) > 0 {
		reg1 = regs[0].ID
	}
	if r, _, err := s.posSvc.CreateRegister(ctx, tenantID, locIDs["ST-02"], "REG-KMG-01", "Kasir Kemang Utama"); err == nil {
		reg2 = r.ID
	} else {
		reg2 = reg1
	}
	if r, _, err := s.posSvc.CreateRegister(ctx, tenantID, locIDs["ST-03"], "REG-BNT-01", "Kasir Bintaro Utama"); err == nil {
		reg3 = r.ID
	} else {
		reg3 = reg1
	}
	_, _, _ = s.posSvc.CreateRegister(ctx, tenantID, locIDs["ST-01"], "REG-SDR-02", "Kasir Sudirman Express")

	type branchRunner struct {
		locID     uuid.UUID
		regID     uuid.UUID
		cashierID uuid.UUID
		prefix    string
		skus      []string
	}
	branches := []branchRunner{
		{locIDs["ST-01"], reg1, cashier1ID, "SDR", []string{"IND-GRG", "MNY-1L", "BRS-5KG", "AIR-600", "KOPI-200", "SUSU-UHT", "SNK-PREM", "TIS-250", "ROT-TWR", "SHP-340"}},
		{locIDs["ST-02"], reg2, cashier2ID, "KMG", []string{"IND-ST", "MNY-2L", "GUL-1KG", "TEH-350", "KOPI-RTD", "YOG-120", "BSK-130", "DTR-800", "SBN-450", "KJU-165"}},
		{locIDs["ST-03"], reg3, cashier3ID, "BNT", []string{"TPG-1KG", "KCP-550", "SAO-340", "AIR-1500", "ISO-500", "SUSU-COK", "SNK-CHZ", "WFR-145", "PST-190", "ROT-CKL"}},
	}
	// Bind each cashier account to their assigned branch store (F2-05).
	_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		for _, br := range branches {
			if br.cashierID != uuid.Nil && br.locID != uuid.Nil {
				_, _ = tx.Exec(ctx, `
					INSERT INTO user_location_assignments (tenant_id, user_id, location_id)
					VALUES ($1, $2, $3)
					ON CONFLICT DO NOTHING
				`, tenantID, br.cashierID, br.locID)
			}
		}
		return nil
	})
	payMethods := []string{"CASH", "QRIS_DYNAMIC", "QRIS_STATIC", "CARD_EDC"}

	for bIdx, br := range branches {
		shiftID := uuid.Must(uuid.NewV7())
		if _, sErr := s.posSvc.OpenShift(ctx, tenantID, br.cashierID, shiftID, br.locID, br.regID, decimal.NewFromInt(500000)); sErr != nil {
			continue
		}
		var orders []pos.PushOrderInput
		for d := 0; d < 16; d++ {
			dayOffset := 20 - d
			occ := now.Add(-time.Duration(dayOffset*24+(bIdx*3+d%5)) * time.Hour)
			skuA := br.skus[(d+bIdx)%len(br.skus)]
			skuB := br.skus[(d*2+bIdx+3)%len(br.skus)]
			prA := prodMap[skuA]
			prB := prodMap[skuB]
			qtyA := int64(2 + (d+bIdx)%3)
			qtyB := int64(1 + (d+bIdx)%2)
			priceA := prA.price
			if prA.tierMin > 0 && qtyA >= prA.tierMin {
				priceA = prA.tierPrice
			}
			priceB := prB.price
			total := qtyA*priceA + qtyB*priceB
			method := payMethods[(d+bIdx)%len(payMethods)]
			tender := total
			change := int64(0)
			extRef := fmt.Sprintf("%s-%s-%02d", method, br.prefix, d+1)
			if method == "CASH" {
				tender = ((total + 49999) / 50000) * 50000
				change = tender - total
				extRef = ""
			}
			orders = append(orders, pos.PushOrderInput{
				ID: uuid.Must(uuid.NewV7()), LocationID: br.locID, RegisterID: br.regID, ShiftID: shiftID,
				ReceiptNumber:    fmt.Sprintf("MM-%s-%s-%02d", br.prefix, suffix, d+1),
				CustomerGroup:    "RETAIL",
				IsOfflineCreated: d%5 == 0,
				OccurredAt:       occ,
				Items: []pos.PushOrderLineInput{
					{ProductID: prA.prodID, ProductUomID: prA.baseUomID, QtyUom: decimal.NewFromInt(qtyA), UnitPrice: decimal.NewFromInt(priceA)},
					{ProductID: prB.prodID, ProductUomID: prB.baseUomID, QtyUom: decimal.NewFromInt(qtyB), UnitPrice: decimal.NewFromInt(priceB)},
				},
				Payments: []pos.PushPaymentInput{{
					Method: method, Amount: decimal.NewFromInt(total),
					TenderedAmount: decimal.NewFromInt(tender), ChangeAmount: decimal.NewFromInt(change),
					ExternalRef: extRef,
				}},
			})
		}
		if _, pErr := s.posSvc.SyncPush(ctx, tenantID, br.cashierID, orders); pErr == nil {
			res.OrdersSeeded += len(orders)
		}
		// Keep Sudirman shift open for immediate live POS testing; close Kemang/Bintaro historical shift cleanly.
		if bIdx > 0 {
			_, _ = s.posSvc.CloseShift(ctx, tenantID, shiftID, decimal.NewFromInt(500000))
		}
	}

	// 12. Integrations: API Key, Webhook, and 3 Indonesian Marketplace Channels.
	_, _ = s.intSvc.CreateAPIKey(ctx, tenantID, "DemoMart ERP & BI Sync", []string{"inventory:read", "catalog:read"})
	_, _ = s.intSvc.CreateWebhook(ctx, tenantID, "https://erp-demo.example.invalid/webhooks/stockvera", []string{"inventory.stock_changed", "channel.stock_pushed", "webhook.test"})

	channels := []struct {
		locCode, platform, name, shopID string
		buffer                          int64
		skus                            []string
	}{
		{"WH-01", "SHOPEE", "DemoMart Official Shopee", "shp-demomart-01", 6, []string{"IND-GRG", "MNY-1L", "KOPI-200", "SNK-PREM", "SHP-340"}},
		{"ST-01", "TOKOPEDIA", "DemoMart Flagship Tokopedia", "tkp-demomart-01", 4, []string{"BRS-5KG", "SUSU-UHT", "DTR-800", "TIS-250"}},
		{"ST-02", "TIKTOK_SHOP", "DemoMart Kemang TikTok Shop", "ttk-demomart-01", 3, []string{"SNK-CHZ", "KOPI-RTD", "BSK-130", "DEO-50"}},
	}
	for _, ch := range channels {
		chID, cErr := s.intSvc.ConnectChannel(ctx, tenantID, locIDs[ch.locCode], ch.platform, ch.name, ch.shopID, decimal.NewFromInt(ch.buffer))
		if cErr != nil {
			continue
		}
		for i, sku := range ch.skus {
			_, _ = s.intSvc.AddChannelMapping(ctx, tenantID, chID, prodMap[sku].prodID, fmt.Sprintf("%s-%03d", ch.platform[:3], i+1), sku+"-"+ch.platform[:3])
		}
		_, _ = s.intSvc.SyncChannelStock(ctx, tenantID, chID)
		res.ChannelsSynced++
	}

	return res, nil
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
