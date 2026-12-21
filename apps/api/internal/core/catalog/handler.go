package catalog

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/tax"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler serves Phase 1 locations, tax profiles, multi-UoM products, CSV import, and pricing quotes.
type Handler struct {
	pool             *pgxpool.Pool
	extractPrincipal PrincipalExtractor
}

// NewHandler creates a catalog Handler.
func NewHandler(pool *pgxpool.Pool, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{pool: pool, extractPrincipal: extractPrincipal}
}

type locationItem struct {
	ID              uuid.UUID `json:"id"`
	Code            string    `json:"code"`
	Name            string    `json:"name"`
	LocationType    string    `json:"location_type"`
	ReceiptLocale   string    `json:"receipt_locale"`
	UseBinLocations bool      `json:"use_bin_locations"`
	IsActive        bool      `json:"is_active"`
}

type createLocationReq struct {
	Code            string `json:"code"`
	Name            string `json:"name"`
	LocationType    string `json:"location_type"`
	ReceiptLocale   string `json:"receipt_locale"`
	UseBinLocations bool   `json:"use_bin_locations"`
}

type taxProfileItem struct {
	ID            uuid.UUID       `json:"id"`
	Code          string          `json:"code"`
	Name          string          `json:"name"`
	StatutoryRate decimal.Decimal `json:"statutory_rate"`
	DPPFactor     decimal.Decimal `json:"dpp_factor"`
	EffectiveRate decimal.Decimal `json:"effective_rate"`
	IsInclusive   bool            `json:"is_inclusive"`
}

type uomItem struct {
	ID               uuid.UUID       `json:"id"`
	UomCode          string          `json:"uom_code"`
	UomName          string          `json:"uom_name"`
	ConversionToBase decimal.Decimal `json:"conversion_to_base"`
	IsBaseUom        bool            `json:"is_base_uom"`
	BaseSellingPrice decimal.Decimal `json:"base_selling_price"`
	IsSellablePos    bool            `json:"is_sellable_pos"`
	IsPurchasable    bool            `json:"is_purchasable"`
	Barcodes         []string        `json:"barcodes"`
	Tiers            []PriceTier     `json:"tiers"`
}

type productItem struct {
	ID           uuid.UUID `json:"id"`
	SKU          string    `json:"sku"`
	Name         string    `json:"name"`
	CategoryName string    `json:"category_name"`
	BaseUomCode  string    `json:"base_uom_code"`
	TaxCode      string    `json:"tax_code"`
	TaxProfileID uuid.UUID `json:"tax_profile_id"`
	IsActive     bool      `json:"is_active"`
	Uoms         []uomItem `json:"uoms"`
}

type createProductReq struct {
	SKU              string `json:"sku"`
	Name             string `json:"name"`
	CategoryName     string `json:"category_name"`
	BaseUomCode      string `json:"base_uom_code"`
	SellingPrice     string `json:"selling_price"`
	TaxCode          string `json:"tax_code"`
	Barcode          string `json:"barcode"`
	AltUomCode       string `json:"alt_uom_code"`
	AltConversion    string `json:"alt_conversion"`
	AltSellingPrice  string `json:"alt_selling_price"`
	TierMinQty       string `json:"tier_min_qty"`
	TierPrice        string `json:"tier_price"`
	AllowDecimalQty  bool   `json:"allow_decimal_qty"`
}

// ListLocations handles GET /v1/locations.
func (h *Handler) ListLocations(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var items []locationItem
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		rows, qErr := tx.Query(r.Context(), `
			SELECT id, code, name, location_type, receipt_locale, use_bin_locations, is_active
			FROM locations
			ORDER BY created_at ASC
		`)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var it locationItem
			if sErr := rows.Scan(&it.ID, &it.Code, &it.Name, &it.LocationType, &it.ReceiptLocale, &it.UseBinLocations, &it.IsActive); sErr != nil {
				return sErr
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "LOCATIONS_QUERY_FAILED", "Failed to load locations", "Gagal memuat lokasi", err.Error(), err.Error())
		return
	}
	if items == nil {
		items = []locationItem{}
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// CreateLocation handles POST /v1/locations with max_locations quota check.
func (h *Handler) CreateLocation(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var req createLocationReq
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", "Check location fields.", "Periksa field lokasi.")
		return
	}
	req.Code = strings.ToUpper(strings.TrimSpace(req.Code))
	req.Name = strings.TrimSpace(req.Name)
	req.LocationType = strings.ToUpper(strings.TrimSpace(req.LocationType))
	if req.ReceiptLocale != "id" {
		req.ReceiptLocale = "en"
	}
	if req.Code == "" || req.Name == "" || (req.LocationType != "WAREHOUSE" && req.LocationType != "STORE") {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_LOCATION", "Invalid location payload", "Data lokasi tidak valid", "Code, name, and location_type (WAREHOUSE|STORE) are required.", "Kode, nama, dan tipe lokasi (WAREHOUSE|STORE) wajib diisi.")
		return
	}

	created := locationItem{
		ID:              uuid.Must(uuid.NewV7()),
		Code:            req.Code,
		Name:            req.Name,
		LocationType:    req.LocationType,
		ReceiptLocale:   req.ReceiptLocale,
		UseBinLocations: req.UseBinLocations,
		IsActive:        true,
	}

	var quotaExceeded bool
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		var maxLocs, curCount int
		if qErr := tx.QueryRow(r.Context(), `SELECT max_locations FROM tenant_entitlements WHERE tenant_id = $1`, tenantID).Scan(&maxLocs); qErr != nil {
			return qErr
		}
		if qErr := tx.QueryRow(r.Context(), `SELECT COUNT(*) FROM locations WHERE tenant_id = $1`, tenantID).Scan(&curCount); qErr != nil {
			return qErr
		}
		if maxLocs > 0 && curCount >= maxLocs {
			quotaExceeded = true
			return nil
		}
		_, execErr := tx.Exec(r.Context(), `
			INSERT INTO locations (id, tenant_id, code, name, location_type, receipt_locale, use_bin_locations)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
		`, created.ID, tenantID, created.Code, created.Name, created.LocationType, created.ReceiptLocale, created.UseBinLocations)
		return execErr
	})
	if quotaExceeded {
		httpjson.WriteProblem(w, r, http.StatusPaymentRequired, "LOCATION_QUOTA_EXCEEDED", "Location quota reached", "Kuota lokasi tercapai", "Upgrade your plan to add more warehouses or stores.", "Upgrade paket Anda untuk menambah gudang atau toko.")
		return
	}
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			httpjson.WriteProblem(w, r, http.StatusConflict, "LOCATION_EXISTS", "Location code already exists", "Kode lokasi sudah terdaftar", "Use a unique location code.", "Gunakan kode lokasi lain.")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "LOCATION_CREATE_FAILED", "Failed to create location", "Gagal membuat lokasi", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, created)
}

// ListTaxProfiles handles GET /v1/tax-profiles.
func (h *Handler) ListTaxProfiles(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var items []taxProfileItem
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		rows, qErr := tx.Query(r.Context(), `
			SELECT id, code, name, statutory_rate, dpp_factor, effective_rate, is_inclusive
			FROM tax_profiles
			ORDER BY code ASC
		`)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var it taxProfileItem
			if sErr := rows.Scan(&it.ID, &it.Code, &it.Name, &it.StatutoryRate, &it.DPPFactor, &it.EffectiveRate, &it.IsInclusive); sErr != nil {
				return sErr
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "TAX_QUERY_FAILED", "Failed to load tax profiles", "Gagal memuat profil pajak", err.Error(), err.Error())
		return
	}
	if items == nil {
		items = []taxProfileItem{}
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// ListProducts handles GET /v1/products?q=&category=&tax_code=&sort_by=&sort_dir=&page=&page_size= with nested UoMs, barcodes, and tiers.
func (h *Handler) ListProducts(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("q"))
	categoryFilter := strings.TrimSpace(q.Get("category"))
	taxFilter := strings.ToUpper(strings.TrimSpace(q.Get("tax_code")))
	sortByRaw := strings.ToLower(strings.TrimSpace(q.Get("sort_by")))
	sortDirRaw := strings.ToLower(strings.TrimSpace(q.Get("sort_dir")))

	orderCol := "p.created_at"
	orderDir := "DESC"
	switch sortByRaw {
	case "sku":
		orderCol = "p.sku"
		orderDir = "ASC"
	case "name":
		orderCol = "p.name"
		orderDir = "ASC"
	case "category_name":
		orderCol = "p.category_name"
		orderDir = "ASC"
	case "created_at":
		orderCol = "p.created_at"
	}
	if sortDirRaw == "asc" {
		orderDir = "ASC"
	} else if sortDirRaw == "desc" {
		orderDir = "DESC"
	}

	rawPage := strings.TrimSpace(q.Get("page"))
	rawPageSize := strings.TrimSpace(q.Get("page_size"))
	page := 1
	if p, err := strconv.Atoi(rawPage); err == nil && p > 0 {
		page = p
	}
	pageSize := 200
	if rawPage != "" || rawPageSize != "" {
		pageSize = 25
		if ps, err := strconv.Atoi(rawPageSize); err == nil && ps > 0 {
			pageSize = ps
		}
		if pageSize > 200 {
			pageSize = 200
		}
	}
	offset := (page - 1) * pageSize

	var products []productItem
	total := 0

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		query := fmt.Sprintf(`
			SELECT p.id, p.sku, p.name, COALESCE(p.category_name, ''), p.base_uom_code, tp.code, p.tax_profile_id, p.is_active,
			       COUNT(*) OVER() AS total_count
			FROM products p
			JOIN tax_profiles tp ON tp.id = p.tax_profile_id
			WHERE p.deleted_at IS NULL
			  AND ($1 = '' OR p.category_name = $1)
			  AND ($2 = '' OR tp.code = $2)
			  AND (
			    $3 = ''
			    OR p.sku ILIKE '%%' || $3 || '%%'
			    OR p.name ILIKE '%%' || $3 || '%%'
			    OR EXISTS (
			      SELECT 1 FROM product_uoms pu
			      JOIN product_barcodes pb ON pb.product_uom_id = pu.id
			      WHERE pu.product_id = p.id AND pb.barcode ILIKE '%%' || $3 || '%%'
			    )
			  )
			ORDER BY %s %s, p.id DESC
			LIMIT $4 OFFSET $5
		`, orderCol, orderDir)

		rows, qErr := tx.Query(r.Context(), query, categoryFilter, taxFilter, search, pageSize, offset)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()

		indexMap := make(map[uuid.UUID]int)
		var prodIDs []uuid.UUID
		for rows.Next() {
			var p productItem
			var totalCount int
			if sErr := rows.Scan(&p.ID, &p.SKU, &p.Name, &p.CategoryName, &p.BaseUomCode, &p.TaxCode, &p.TaxProfileID, &p.IsActive, &totalCount); sErr != nil {
				return sErr
			}
			total = totalCount
			p.Uoms = []uomItem{}
			indexMap[p.ID] = len(products)
			products = append(products, p)
			prodIDs = append(prodIDs, p.ID)
		}
		if rows.Err() != nil {
			return rows.Err()
		}
		if len(prodIDs) == 0 {
			return nil
		}

		uomIndex := make(map[uuid.UUID]struct{ prodIdx, uomIdx int })
		var uomIDs []uuid.UUID
		uRows, uErr := tx.Query(r.Context(), `
			SELECT id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price, is_sellable_pos, is_purchasable
			FROM product_uoms
			WHERE product_id = ANY($1)
			ORDER BY is_base_uom DESC, conversion_to_base ASC
		`, prodIDs)
		if uErr != nil {
			return uErr
		}
		defer uRows.Close()
		for uRows.Next() {
			var prodID uuid.UUID
			var u uomItem
			if sErr := uRows.Scan(&u.ID, &prodID, &u.UomCode, &u.UomName, &u.ConversionToBase, &u.IsBaseUom, &u.BaseSellingPrice, &u.IsSellablePos, &u.IsPurchasable); sErr != nil {
				return sErr
			}
			u.Barcodes = []string{}
			u.Tiers = []PriceTier{}
			if pIdx, exists := indexMap[prodID]; exists {
				products[pIdx].Uoms = append(products[pIdx].Uoms, u)
				uomIndex[u.ID] = struct{ prodIdx, uomIdx int }{pIdx, len(products[pIdx].Uoms) - 1}
				uomIDs = append(uomIDs, u.ID)
			}
		}
		if uRows.Err() != nil {
			return uRows.Err()
		}
		if len(uomIDs) == 0 {
			return nil
		}

		bRows, bErr := tx.Query(r.Context(), `
			SELECT product_uom_id, barcode
			FROM product_barcodes
			WHERE product_uom_id = ANY($1)
			ORDER BY is_primary DESC, barcode ASC
		`, uomIDs)
		if bErr != nil {
			return bErr
		}
		defer bRows.Close()
		for bRows.Next() {
			var uid uuid.UUID
			var code string
			if sErr := bRows.Scan(&uid, &code); sErr != nil {
				return sErr
			}
			if loc, ok := uomIndex[uid]; ok {
				products[loc.prodIdx].Uoms[loc.uomIdx].Barcodes = append(products[loc.prodIdx].Uoms[loc.uomIdx].Barcodes, code)
			}
		}
		if bRows.Err() != nil {
			return bRows.Err()
		}

		tRows, tErr := tx.Query(r.Context(), `
			SELECT id, product_uom_id, customer_group_code, min_qty, unit_price, valid_from, valid_until
			FROM price_tiers
			WHERE product_uom_id = ANY($1)
			ORDER BY min_qty ASC
		`, uomIDs)
		if tErr != nil {
			return tErr
		}
		defer tRows.Close()
		for tRows.Next() {
			var uid uuid.UUID
			var pt PriceTier
			if sErr := tRows.Scan(&pt.ID, &uid, &pt.CustomerGroupCode, &pt.MinQty, &pt.UnitPrice, &pt.ValidFrom, &pt.ValidUntil); sErr != nil {
				return sErr
			}
			if loc, ok := uomIndex[uid]; ok {
				products[loc.prodIdx].Uoms[loc.uomIdx].Tiers = append(products[loc.prodIdx].Uoms[loc.uomIdx].Tiers, pt)
			}
		}
		return tRows.Err()
	})

	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "PRODUCTS_QUERY_FAILED", "Failed to load catalog", "Gagal memuat katalog produk", err.Error(), err.Error())
		return
	}
	if products == nil {
		products = []productItem{}
	}
	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{
		"items":       products,
		"total":       total,
		"page":        page,
		"page_size":   pageSize,
		"total_pages": totalPages,
	})
}

// CreateProduct handles POST /v1/products atomically inserting product, UoMs, barcode, and tier price.
func (h *Handler) CreateProduct(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var req createProductReq
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload", "Payload JSON tidak valid", "Check product fields.", "Periksa data produk.")
		return
	}

	created, quotaErr, err := h.insertProduct(r.Context(), tenantID, req)
	if quotaErr {
		httpjson.WriteProblem(w, r, http.StatusPaymentRequired, "SKU_QUOTA_EXCEEDED", "SKU quota exceeded", "Kuota SKU tercapai", "Upgrade your plan to add more SKUs.", "Upgrade paket Anda untuk menambah produk baru.")
		return
	}
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			httpjson.WriteProblem(w, r, http.StatusConflict, "DUPLICATE_SKU_OR_BARCODE",
				"SKU or barcode already exists", "SKU atau barcode sudah terdaftar",
				"A product with this SKU or barcode already exists in your workspace.",
				"Produk dengan SKU atau barcode ini sudah terdaftar di workspace Anda.")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "PRODUCT_CREATE_FAILED", "Failed to create product", "Gagal membuat produk", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, created)
}

func validateCategoryName(raw string) (string, error) {
	cat := strings.TrimSpace(raw)
	if len(cat) > 64 {
		return "", errors.New("category_name must be 64 characters or fewer")
	}
	if strings.ContainsAny(cat, "<>") {
		return "", errors.New("category_name cannot contain angle brackets")
	}
	return cat, nil
}

// UpdateProduct handles PATCH /v1/products/{id} to edit product metadata or base selling price.
func (h *Handler) UpdateProduct(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	prodID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid product ID", "ID produk tidak valid", "Provide a valid product UUID.", "Masukkan UUID produk yang valid.")
		return
	}

	var req struct {
		Name            *string `json:"name"`
		CategoryName    *string `json:"category_name"`
		SellingPrice    *string `json:"selling_price"`
		AllowDecimalQty *bool   `json:"allow_decimal_qty"`
		IsActive        *bool   `json:"is_active"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload", "Payload JSON tidak valid", "Check product fields.", "Periksa data produk.")
		return
	}

	var cleanCat *string
	if req.CategoryName != nil {
		c, cErr := validateCategoryName(*req.CategoryName)
		if cErr != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_CATEGORY", "Invalid category name", "Nama kategori tidak valid", cErr.Error(), "Nama kategori maksimal 64 karakter tanpa simbol < atau >.")
			return
		}
		cleanCat = &c
	}
	var cleanName *string
	if req.Name != nil {
		n := strings.TrimSpace(*req.Name)
		if n == "" || len(n) > 200 {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_NAME", "Invalid product name", "Nama produk tidak valid", "Name must be between 1 and 200 characters.", "Nama produk wajib 1 hingga 200 karakter.")
			return
		}
		cleanName = &n
	}
	var parsedPrice *decimal.Decimal
	if req.SellingPrice != nil && strings.TrimSpace(*req.SellingPrice) != "" {
		p, pErr := decimal.NewFromString(strings.TrimSpace(*req.SellingPrice))
		if pErr != nil || p.IsNegative() {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_PRICE", "Invalid selling price", "Harga jual tidak valid", "selling_price must be a non-negative decimal.", "Harga jual harus angka desimal >= 0.")
			return
		}
		r2 := p.Round(2)
		parsedPrice = &r2
	}

	var out productItem
	err = db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		var curName, curCat, curBaseUom, curTaxCode string
		var curTaxID uuid.UUID
		var curAllowDec, curActive bool
		if qErr := tx.QueryRow(ctxOrBg(r.Context()), `
			SELECT p.name, COALESCE(p.category_name, ''), p.base_uom_code, p.tax_profile_id, tp.code, p.allow_decimal_qty, p.is_active
			FROM products p
			JOIN tax_profiles tp ON tp.id = p.tax_profile_id
			WHERE p.tenant_id = $1 AND p.id = $2 AND p.deleted_at IS NULL
			FOR UPDATE OF p
		`, tenantID, prodID).Scan(&curName, &curCat, &curBaseUom, &curTaxID, &curTaxCode, &curAllowDec, &curActive); qErr != nil {
			return qErr
		}
		if cleanName != nil {
			curName = *cleanName
		}
		if cleanCat != nil {
			curCat = *cleanCat
		}
		if req.AllowDecimalQty != nil {
			curAllowDec = *req.AllowDecimalQty
		}
		if req.IsActive != nil {
			curActive = *req.IsActive
		}

		if qErr := tx.QueryRow(r.Context(), `
			UPDATE products
			SET name = $3,
			    category_name = $4,
			    allow_decimal_qty = $5,
			    is_active = $6,
			    updated_at = NOW(),
			    sync_seq = nextval(pg_get_serial_sequence('products', 'sync_seq'))
			WHERE tenant_id = $1 AND id = $2
			RETURNING id, sku, name, COALESCE(category_name, ''), base_uom_code, tax_profile_id, is_active
		`, tenantID, prodID, curName, curCat, curAllowDec, curActive).Scan(
			&out.ID, &out.SKU, &out.Name, &out.CategoryName, &out.BaseUomCode, &out.TaxProfileID, &out.IsActive,
		); qErr != nil {
			return qErr
		}
		out.TaxCode = curTaxCode

		if parsedPrice != nil {
			if _, uErr := tx.Exec(r.Context(), `
				UPDATE product_uoms
				SET base_selling_price = $3,
				    sync_seq = nextval(pg_get_serial_sequence('product_uoms', 'sync_seq'))
				WHERE tenant_id = $1 AND product_id = $2 AND is_base_uom = TRUE
			`, tenantID, prodID, *parsedPrice); uErr != nil {
				return uErr
			}
		}
		return nil
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			httpjson.WriteProblem(w, r, http.StatusNotFound, "PRODUCT_NOT_FOUND", "Product not found", "Produk tidak ditemukan", "Product was not found in this workspace.", "Produk tidak ditemukan di workspace ini.")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "PRODUCT_UPDATE_FAILED", "Failed to update product", "Gagal memperbarui produk", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, out)
}

// ArchiveProduct handles POST /v1/products/{id}/archive using soft-delete so the immutable stock ledger stays intact.
func (h *Handler) ArchiveProduct(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	prodID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid product ID", "ID produk tidak valid", "Provide a valid product UUID.", "Masukkan UUID produk yang valid.")
		return
	}
	err = db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		tag, qErr := tx.Exec(r.Context(), `
			UPDATE products
			SET is_active = FALSE,
			    deleted_at = NOW(),
			    updated_at = NOW(),
			    sync_seq = nextval(pg_get_serial_sequence('products', 'sync_seq'))
			WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL
		`, tenantID, prodID)
		if qErr != nil {
			return qErr
		}
		if tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return nil
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "PRODUCT_NOT_FOUND", "Product not found", "Produk tidak ditemukan", "Product was not found or already archived.", "Produk tidak ditemukan atau sudah diarsipkan.")
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"archived": true})
}

func ctxOrBg(ctx context.Context) context.Context {
	if ctx != nil {
		return ctx
	}
	return context.Background()
}

func (h *Handler) insertProduct(ctx context.Context, tenantID uuid.UUID, req createProductReq) (productItem, bool, error) {
	sku := strings.ToUpper(strings.TrimSpace(req.SKU))
	name := strings.TrimSpace(req.Name)
	baseUom := strings.ToUpper(strings.TrimSpace(req.BaseUomCode))
	if baseUom == "" {
		baseUom = "PCS"
	}
	taxCode := strings.ToUpper(strings.TrimSpace(req.TaxCode))
	if taxCode == "" {
		taxCode = "PPN_GENERAL"
	}
	if sku == "" || name == "" {
		return productItem{}, false, errors.New("sku and name are required")
	}
	cleanCategory, catErr := validateCategoryName(req.CategoryName)
	if catErr != nil {
		return productItem{}, false, catErr
	}

	sellPrice, err := decimal.NewFromString(strings.TrimSpace(req.SellingPrice))
	if err != nil || sellPrice.IsNegative() {
		return productItem{}, false, errors.New("invalid selling_price decimal")
	}

	var altConv, altPrice decimal.Decimal
	altCode := strings.ToUpper(strings.TrimSpace(req.AltUomCode))
	if altCode != "" && altCode != baseUom {
		altConv, err = decimal.NewFromString(strings.TrimSpace(req.AltConversion))
		if err != nil || !altConv.IsPositive() {
			return productItem{}, false, errors.New("alt_conversion must be > 0")
		}
		altPrice, err = decimal.NewFromString(strings.TrimSpace(req.AltSellingPrice))
		if err != nil || altPrice.IsNegative() {
			altPrice = sellPrice.Mul(altConv).Round(2)
		}
	}

	var tierMin, tierPrice decimal.Decimal
	hasTier := strings.TrimSpace(req.TierMinQty) != "" && strings.TrimSpace(req.TierPrice) != ""
	if hasTier {
		tierMin, err = decimal.NewFromString(strings.TrimSpace(req.TierMinQty))
		if err != nil || !tierMin.IsPositive() {
			return productItem{}, false, errors.New("tier_min_qty must be > 0")
		}
		tierPrice, err = decimal.NewFromString(strings.TrimSpace(req.TierPrice))
		if err != nil || tierPrice.IsNegative() {
			return productItem{}, false, errors.New("tier_price must be >= 0")
		}
	}

	prodID := uuid.Must(uuid.NewV7())
	baseUomID := uuid.Must(uuid.NewV7())
	var out productItem
	var quotaExceeded bool

	txErr := db.WithTenantTx(ctx, h.pool, tenantID, func(tx pgx.Tx) error {
		var maxSKUs, curSKUs int
		if qErr := tx.QueryRow(ctx, `SELECT max_skus FROM tenant_entitlements WHERE tenant_id = $1`, tenantID).Scan(&maxSKUs); qErr != nil {
			return qErr
		}
		if qErr := tx.QueryRow(ctx, `SELECT COUNT(*) FROM products WHERE tenant_id = $1 AND deleted_at IS NULL`, tenantID).Scan(&curSKUs); qErr != nil {
			return qErr
		}
		if maxSKUs > 0 && curSKUs >= maxSKUs {
			quotaExceeded = true
			return nil
		}

		var taxProfileID uuid.UUID
		if qErr := tx.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id = $1 AND code = $2`, tenantID, taxCode).Scan(&taxProfileID); qErr != nil {
			return fmt.Errorf("unknown tax_code %q", taxCode)
		}

		_, execErr := tx.Exec(ctx, `
			INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id, allow_decimal_qty)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		`, prodID, tenantID, sku, name, cleanCategory, baseUom, taxProfileID, req.AllowDecimalQty)
		if execErr != nil {
			return execErr
		}

		_, execErr = tx.Exec(ctx, `
			INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
			VALUES ($1, $2, $3, $4, $4, 1, TRUE, $5)
		`, baseUomID, tenantID, prodID, baseUom, sellPrice.Round(2))
		if execErr != nil {
			return execErr
		}

		uoms := []uomItem{{
			ID:               baseUomID,
			UomCode:          baseUom,
			UomName:          baseUom,
			ConversionToBase: decimal.NewFromInt(1),
			IsBaseUom:        true,
			BaseSellingPrice: sellPrice.Round(2),
			IsSellablePos:    true,
			IsPurchasable:    true,
			Barcodes:         []string{},
			Tiers:            []PriceTier{},
		}}

		barcode := strings.TrimSpace(req.Barcode)
		if barcode != "" {
			if _, execErr = tx.Exec(ctx, `
				INSERT INTO product_barcodes (id, tenant_id, product_uom_id, barcode, is_primary)
				VALUES ($1, $2, $3, $4, TRUE)
			`, uuid.Must(uuid.NewV7()), tenantID, baseUomID, barcode); execErr != nil {
				return execErr
			}
			uoms[0].Barcodes = append(uoms[0].Barcodes, barcode)
		}

		if hasTier {
			tierID := uuid.Must(uuid.NewV7())
			if _, execErr = tx.Exec(ctx, `
				INSERT INTO price_tiers (id, tenant_id, product_uom_id, min_qty, unit_price)
				VALUES ($1, $2, $3, $4, $5)
			`, tierID, tenantID, baseUomID, tierMin.Round(4), tierPrice.Round(2)); execErr != nil {
				return execErr
			}
			uoms[0].Tiers = append(uoms[0].Tiers, PriceTier{
				ID:        tierID.String(),
				MinQty:    tierMin.Round(4),
				UnitPrice: tierPrice.Round(2),
			})
		}

		if altCode != "" && altCode != baseUom {
			altUomID := uuid.Must(uuid.NewV7())
			if _, execErr = tx.Exec(ctx, `
				INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
				VALUES ($1, $2, $3, $4, $4, $5, FALSE, $6)
			`, altUomID, tenantID, prodID, altCode, altConv.Round(4), altPrice.Round(2)); execErr != nil {
				return execErr
			}
			uoms = append(uoms, uomItem{
				ID:               altUomID,
				UomCode:          altCode,
				UomName:          altCode,
				ConversionToBase: altConv.Round(4),
				IsBaseUom:        false,
				BaseSellingPrice: altPrice.Round(2),
				IsSellablePos:    true,
				IsPurchasable:    true,
				Barcodes:         []string{},
				Tiers:            []PriceTier{},
			})
		}

		out = productItem{
			ID:           prodID,
			SKU:          sku,
			Name:         name,
			CategoryName: strings.TrimSpace(req.CategoryName),
			BaseUomCode:  baseUom,
			TaxCode:      taxCode,
			TaxProfileID: taxProfileID,
			IsActive:     true,
			Uoms:         uoms,
		}
		return nil
	})
	return out, quotaExceeded, txErr
}

type csvImportReq struct {
	CSV string `json:"csv"`
}

// ImportCSV handles POST /v1/products/import-csv supporting bulk SKU onboarding.
// Header: sku,name,category,base_uom,selling_price,alt_uom,alt_conv,alt_price,barcode,tier_min_qty,tier_price,tax_code
func (h *Handler) ImportCSV(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var req csvImportReq
	if err := httpjson.DecodeJSON(w, r, &req); err != nil || strings.TrimSpace(req.CSV) == "" {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_CSV", "CSV payload required", "Payload CSV wajib diisi", "Provide non-empty csv string.", "Isi string CSV yang valid.")
		return
	}

	reader := csv.NewReader(strings.NewReader(req.CSV))
	reader.FieldsPerRecord = -1
	imported := 0
	skipped := 0
	var rowErrors []string

	lineNo := 0
	for {
		rec, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		lineNo++
		if err != nil {
			rowErrors = append(rowErrors, fmt.Sprintf("line %d: %v", lineNo, err))
			continue
		}
		if len(rec) < 5 {
			continue
		}
		if lineNo == 1 && strings.EqualFold(strings.TrimSpace(rec[0]), "sku") {
			continue
		}
		col := func(idx int) string {
			if idx < len(rec) {
				return strings.TrimSpace(rec[idx])
			}
			return ""
		}

		_, quotaErr, insErr := h.insertProduct(r.Context(), tenantID, createProductReq{
			SKU:             col(0),
			Name:            col(1),
			CategoryName:    col(2),
			BaseUomCode:     col(3),
			SellingPrice:    col(4),
			AltUomCode:      col(5),
			AltConversion:   col(6),
			AltSellingPrice: col(7),
			Barcode:         col(8),
			TierMinQty:      col(9),
			TierPrice:       col(10),
			TaxCode:         col(11),
		})
		if quotaErr {
			rowErrors = append(rowErrors, fmt.Sprintf("line %d (%s): SKU quota exceeded", lineNo, col(0)))
			break
		}
		if insErr != nil {
			var pgErr *pgconn.PgError
			if errors.As(insErr, &pgErr) && pgErr.Code == "23505" {
				skipped++
				continue
			}
			rowErrors = append(rowErrors, fmt.Sprintf("line %d (%s): %v", lineNo, col(0), insErr))
			continue
		}
		imported++
	}

	if rowErrors == nil {
		rowErrors = []string{}
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{
		"imported": imported,
		"skipped":  skipped,
		"errors":   rowErrors,
	})
}

type quoteReq struct {
	ProductUomID  uuid.UUID `json:"product_uom_id"`
	Qty           string    `json:"qty"`
	CustomerGroup string    `json:"customer_group"`
}

// QuotePrice handles POST /v1/pricing/quote computing exact decimal UoM conversion, tier discount, and PMK 131 tax.
func (h *Handler) QuotePrice(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var req quoteReq
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload", "Payload JSON tidak valid", "Provide product_uom_id and qty.", "Masukkan product_uom_id dan qty.")
		return
	}
	qty, err := decimal.NewFromString(strings.TrimSpace(req.Qty))
	if err != nil || !qty.IsPositive() {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Quantity must be > 0", "Jumlah harus > 0", "Provide positive decimal qty.", "Masukkan angka jumlah lebih dari 0.")
		return
	}

	var resp map[string]any
	err = db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		var uomCode string
		var convToBase, basePrice decimal.Decimal
		var prof tax.Profile
		qErr := tx.QueryRow(r.Context(), `
			SELECT pu.uom_code, pu.conversion_to_base, pu.base_selling_price,
			       tp.code, tp.name, tp.statutory_rate, tp.dpp_factor, tp.effective_rate, tp.is_inclusive
			FROM product_uoms pu
			JOIN products p ON p.id = pu.product_id
			JOIN tax_profiles tp ON tp.id = p.tax_profile_id
			WHERE pu.id = $1 AND p.deleted_at IS NULL
		`, req.ProductUomID).Scan(
			&uomCode, &convToBase, &basePrice,
			&prof.Code, &prof.Name, &prof.StatutoryRate, &prof.DPPFactor, &prof.EffectiveRate, &prof.IsInclusive,
		)
		if qErr != nil {
			return qErr
		}

		var tiers []PriceTier
		tRows, tErr := tx.Query(r.Context(), `
			SELECT id, customer_group_code, min_qty, unit_price, valid_from, valid_until
			FROM price_tiers
			WHERE product_uom_id = $1
		`, req.ProductUomID)
		if tErr != nil {
			return tErr
		}
		defer tRows.Close()
		for tRows.Next() {
			var pt PriceTier
			if sErr := tRows.Scan(&pt.ID, &pt.CustomerGroupCode, &pt.MinQty, &pt.UnitPrice, &pt.ValidFrom, &pt.ValidUntil); sErr != nil {
				return sErr
			}
			tiers = append(tiers, pt)
		}
		if tRows.Err() != nil {
			return tRows.Err()
		}

		unitPrice, savingsPerUnit, tierApplied := ResolveUnitPrice(basePrice, qty, req.CustomerGroup, tiers, time.Now().UTC())
		baseDeduction := ConvertToBase(qty, convToBase)
		lineGross := unitPrice.Mul(qty).Round(2)
		taxBreakdown := tax.CalculateLineTax(lineGross, prof)

		resp = map[string]any{
			"uom_code":        uomCode,
			"qty":             qty,
			"base_deduction":  baseDeduction,
			"unit_price":      unitPrice,
			"savings_total":   savingsPerUnit.Mul(qty).Round(2),
			"tier_applied":    tierApplied,
			"tax_profile":     prof.Code,
			"tax_breakdown":   taxBreakdown,
		}
		return nil
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "UOM_NOT_FOUND", "Product unit not found", "Satuan produk tidak ditemukan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, resp)
}
