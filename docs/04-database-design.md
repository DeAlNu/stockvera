# 04 — Database Design, PostgreSQL RLS & Stock Ledger Simulation

**Database Engine:** PostgreSQL 17  
**Prinsip Utama:** Multi-Tenant RLS Isolation, UUIDv7 Primary Keys, Immutable Stock Ledger, Exact Decimal Money  

---

## 1. Prinsip & Konvensi Desain Data

1. **Primary Key — UUIDv7 (`UUID`):**  
   Semua entitas memakai UUIDv7 (time-ordered). Keuntungannya: bebas tabrakan saat dibuat secara **offline** di IndexedDB kasir POS, sekaligus berurutan secara kronologis sehingga ramah terhadap B-Tree index PostgreSQL (menghindari fragmentasi halaman seperti UUIDv4).
2. **Presisi Kuantitas & Uang:**
   - **Uang (IDR):** Wajib `NUMERIC(18,2)`. Dilarang keras memakai `FLOAT`/`DOUBLE PRECISION`.
   - **Kuantitas Stok (Base Unit):** Memakai `NUMERIC(18,4)` agar mendukung baik barang unit diskrit (`PCS`, `DUS`) maupun barang curah/timbangan (`KG`, `LITER`, mis. `1.2500 KG`).
3. **Konvensi Multi-Tenancy & PostgreSQL Row-Level Security (RLS):**
   - Setiap tabel milik tenant memiliki kolom `tenant_id UUID NOT NULL REFERENCES tenants(id)`.
   - Role aplikasi (`stockvera_app`) **bukan `SUPERUSER`** dan **tidak memiliki `BYPASSRLS`**.
   - Setiap transaksi HTTP di Go menjalankan `SELECT set_config('app.current_tenant_id', $1, true);` (`is_local = true` agar otomatis reset ketika transaksi selesai dan aman untuk PgBouncer *transaction pooling*).

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    TENANTS ||--|| TENANT_ENTITLEMENTS : has
    TENANTS ||--o{ LOCATIONS : owns
    TENANTS ||--o{ USERS : employs
    TENANTS ||--o{ PRODUCTS : manages
    TENANTS ||--o{ TAX_PROFILES : defines

    PRODUCTS }o--|| TAX_PROFILES : uses
    PRODUCTS ||--o{ PRODUCT_UOMS : has_units
    PRODUCT_UOMS ||--o{ PRODUCT_BARCODES : identified_by
    PRODUCT_UOMS ||--o{ PRICE_TIERS : priced_by

    LOCATIONS ||--o{ STOCK_BALANCES : holds
    PRODUCTS ||--o{ STOCK_BALANCES : tracked_at
    LOCATIONS ||--o{ STOCK_LEDGER : records
    PRODUCTS ||--o{ STOCK_LEDGER : moves

    SUPPLIERS ||--o{ PURCHASE_ORDERS : supplies
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_ITEMS : contains
    PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : fulfilled_by
    LOCATIONS ||--o{ STOCK_TRANSFERS : origin_or_dest
    STOCK_TRANSFERS ||--o{ STOCK_TRANSFER_ITEMS : moves
    LOCATIONS ||--o{ STOCK_OPNAMES : audited_by

    LOCATIONS ||--o{ REGISTERS : houses
    REGISTERS ||--o{ POS_SHIFTS : runs
    POS_SHIFTS ||--o{ SALES_ORDERS : collects
    SALES_ORDERS ||--o{ SALES_ORDER_ITEMS : sells
    SALES_ORDERS ||--o{ SALES_PAYMENTS : paid_with
    SALES_ORDERS ||--o{ SALES_RETURNS : refunded_by
```

---

## 3. Production SQL DDL Blueprint

Berikut adalah skema inti PostgreSQL 17 beserta contoh kebijakan RLS dan indeks performa.

### 3.1 Tenancy, IAM & Locations

```sql
-- Role non-superuser untuk koneksi aplikasi (dilarang BYPASSRLS)
-- CREATE ROLE stockvera_app LOGIN PASSWORD '...' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

CREATE TABLE tenants (
    id              UUID PRIMARY KEY,
    code            VARCHAR(32) NOT NULL UNIQUE,
    name            VARCHAR(150) NOT NULL,
    default_locale  VARCHAR(10) NOT NULL DEFAULT 'en', -- 'en' default, 'id' built-in
    currency_code   CHAR(3) NOT NULL DEFAULT 'USD',    -- 'USD', 'IDR', 'SGD', dll.
    is_pkp          BOOLEAN NOT NULL DEFAULT FALSE,
    npwp            VARCHAR(30),
    timezone        VARCHAR(50) NOT NULL DEFAULT 'UTC',
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE, SUSPENDED
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_entitlements (
    tenant_id               UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    plan_code               VARCHAR(40) NOT NULL, -- STARTER_FREE, POS_PRO, WMS_PRO, UNIFIED_BIZ, ENTERPRISE
    wms_enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    pos_enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    public_api_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    max_locations           INT NOT NULL DEFAULT 1,
    max_registers           INT NOT NULL DEFAULT 1,
    max_skus                INT NOT NULL DEFAULT 250, -- NULL / -1 untuk unlimited
    max_monthly_tx          INT NOT NULL DEFAULT 300, -- NULL / -1 untuk unlimited
    history_retention_days  INT NOT NULL DEFAULT 30,  -- NULL / -1 untuk unlimited
    allow_negative_stock    BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_subscriptions (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    plan_code           VARCHAR(40) NOT NULL,
    billing_cycle       VARCHAR(16) NOT NULL CHECK (billing_cycle IN ('MONTHLY', 'ANNUAL')),
    currency            CHAR(3) NOT NULL DEFAULT 'USD',
    status              VARCHAR(20) NOT NULL CHECK (status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'FREE_TIER', 'CANCELLED')),
    trial_ends_at       TIMESTAMPTZ,
    current_period_end  TIMESTAMPTZ,
    grace_ends_at       TIMESTAMPTZ,
    provider            VARCHAR(20) NOT NULL DEFAULT 'STRIPE', -- STRIPE, MIDTRANS, XENDIT, INTERNAL
    provider_sub_id     VARCHAR(120),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_usage_counters (
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    period_ym       CHAR(7) NOT NULL, -- Format YYYY-MM
    sku_count       INT NOT NULL DEFAULT 0,
    tx_count        INT NOT NULL DEFAULT 0,
    api_calls_count INT NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, period_ym)
);

CREATE TABLE locations (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    code                VARCHAR(32) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    location_type       VARCHAR(20) NOT NULL CHECK (location_type IN ('WAREHOUSE', 'STORE')),
    receipt_locale      VARCHAR(10) NOT NULL DEFAULT 'en', -- Independen dari bahasa UI user
    use_bin_locations   BOOLEAN NOT NULL DEFAULT FALSE,
    address             TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE users (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    email               VARCHAR(160) NOT NULL,
    full_name           VARCHAR(120) NOT NULL,
    preferred_locale    VARCHAR(10),        -- NULL = ikut tenant.default_locale -> 'en'
    password_hash       TEXT NOT NULL,      -- Argon2id
    supervisor_pin_hash TEXT,               -- Nullable, Argon2id untuk void/retur override
    role_code           VARCHAR(30) NOT NULL,   -- OWNER, FINANCE, WH_MANAGER, WH_STAFF, STORE_MGR, CASHIER
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, email)
);
```

### 3.2 Catalog, Multi-UoM, Barcodes, Tier Pricing & Tax Profiles

```sql
CREATE TABLE tax_profiles (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    code                VARCHAR(30) NOT NULL, -- EXEMPT, PPN_GENERAL, PPN_LUXURY
    name                VARCHAR(80) NOT NULL,
    statutory_rate      NUMERIC(5,4) NOT NULL, -- mis. 0.1200 (12%)
    dpp_factor          NUMERIC(7,6) NOT NULL, -- mis. 0.916667 (11/12) -> efektif 11%, atau 1.000000 -> 12%
    effective_rate      NUMERIC(5,4) NOT NULL, -- 0.1100 atau 0.1200 atau 0.0000
    is_inclusive        BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (tenant_id, code)
);

CREATE TABLE products (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    sku                 VARCHAR(64) NOT NULL,
    name                VARCHAR(200) NOT NULL,
    category_name       VARCHAR(100),
    base_uom_code       VARCHAR(20) NOT NULL,  -- PCS, GRAM, ML
    tax_profile_id      UUID NOT NULL REFERENCES tax_profiles(id),
    allow_decimal_qty   BOOLEAN NOT NULL DEFAULT FALSE,
    track_expiry        BOOLEAN NOT NULL DEFAULT FALSE, -- Extensible untuk FEFO Phase 2
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    sync_seq            BIGSERIAL NOT NULL,    -- Monotonic cursor untuk delta sync POS
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ,
    UNIQUE (tenant_id, sku)
);

CREATE TABLE product_uoms (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    product_id          UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    uom_code            VARCHAR(20) NOT NULL, -- PCS, PACK, LUSIN, DUS
    uom_name            VARCHAR(50) NOT NULL,
    conversion_to_base  NUMERIC(18,4) NOT NULL CHECK (conversion_to_base > 0),
    is_base_uom         BOOLEAN NOT NULL DEFAULT FALSE,
    base_selling_price  NUMERIC(18,2) NOT NULL CHECK (base_selling_price >= 0),
    is_sellable_pos     BOOLEAN NOT NULL DEFAULT TRUE,
    is_purchasable      BOOLEAN NOT NULL DEFAULT TRUE,
    sync_seq            BIGSERIAL NOT NULL,
    UNIQUE (tenant_id, product_id, uom_code)
);

CREATE TABLE product_barcodes (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    product_uom_id  UUID NOT NULL REFERENCES product_uoms(id) ON DELETE CASCADE,
    barcode         VARCHAR(64) NOT NULL,
    is_primary      BOOLEAN NOT NULL DEFAULT FALSE,
    sync_seq        BIGSERIAL NOT NULL,
    UNIQUE (tenant_id, barcode)
);

CREATE TABLE price_tiers (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    product_uom_id      UUID NOT NULL REFERENCES product_uoms(id) ON DELETE CASCADE,
    customer_group_code VARCHAR(30),           -- NULL = berlaku umum (walk-in)
    min_qty             NUMERIC(18,4) NOT NULL CHECK (min_qty > 0),
    unit_price          NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
    valid_from          TIMESTAMPTZ,
    valid_until         TIMESTAMPTZ,
    sync_seq            BIGSERIAL NOT NULL
);
```

### 3.3 Unified Inventory Core (Immutable Ledger + Materialized Balance)

```sql
CREATE TABLE stock_balances (
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    location_id     UUID NOT NULL REFERENCES locations(id),
    product_id      UUID NOT NULL REFERENCES products(id),
    qty_on_hand     NUMERIC(18,4) NOT NULL DEFAULT 0, -- Selalu dalam Base Unit
    qty_in_transit  NUMERIC(18,4) NOT NULL DEFAULT 0, -- Stok keluar yang sedang dikirim ke lokasi lain
    avg_cost        NUMERIC(18,4) NOT NULL DEFAULT 0, -- Moving Weighted Average Cost per Base Unit
    reorder_point   NUMERIC(18,4) NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, location_id, product_id)
);

CREATE TABLE stock_ledger (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    location_id         UUID NOT NULL REFERENCES locations(id),
    product_id          UUID NOT NULL REFERENCES products(id),
    tx_type             VARCHAR(30) NOT NULL,
    -- GRN_IN, TRANSFER_OUT, TRANSFER_IN, TRANSFER_LOSS, POS_SALE, POS_RETURN, OPNAME_ADJ, MANUAL_ADJ
    ref_type            VARCHAR(30) NOT NULL, -- GOODS_RECEIPT, STOCK_TRANSFER, SALES_ORDER, STOCK_OPNAME
    ref_id              UUID NOT NULL,
    ref_number          VARCHAR(64) NOT NULL,
    qty_delta           NUMERIC(18,4) NOT NULL, -- + masuk, - keluar (Base Unit)
    qty_before          NUMERIC(18,4) NOT NULL,
    qty_after           NUMERIC(18,4) NOT NULL,
    unit_cost           NUMERIC(18,4) NOT NULL, -- Cost per Base Unit saat transaksi
    total_cost_delta    NUMERIC(18,2) NOT NULL,
    actor_id            UUID NOT NULL REFERENCES users(id),
    notes               TEXT,
    occurred_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Extensible Batch/Expiry layer untuk Phase 2 FEFO
CREATE TABLE stock_batches (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    location_id     UUID NOT NULL REFERENCES locations(id),
    product_id      UUID NOT NULL REFERENCES products(id),
    batch_number    VARCHAR(64) NOT NULL,
    expiry_date     DATE,
    qty_remaining   NUMERIC(18,4) NOT NULL DEFAULT 0,
    unit_cost       NUMERIC(18,4) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, location_id, product_id, batch_number)
);
```

### 3.4 WMS Module Tables (PO, GRN, Transfers, Opname)

```sql
CREATE TABLE suppliers (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id),
    code        VARCHAR(32) NOT NULL,
    name        VARCHAR(150) NOT NULL,
    phone       VARCHAR(40),
    payment_term_days INT NOT NULL DEFAULT 0,
    UNIQUE (tenant_id, code)
);

CREATE TABLE purchase_orders (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    po_number       VARCHAR(50) NOT NULL,
    supplier_id     UUID NOT NULL REFERENCES suppliers(id),
    dest_location_id UUID NOT NULL REFERENCES locations(id),
    status          VARCHAR(30) NOT NULL, -- DRAFT, APPROVED, PARTIALLY_RECEIVED, COMPLETED, CANCELLED
    total_amount    NUMERIC(18,2) NOT NULL DEFAULT 0,
    created_by      UUID NOT NULL REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, po_number)
);

CREATE TABLE purchase_order_items (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    po_id           UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id      UUID NOT NULL REFERENCES products(id),
    product_uom_id  UUID NOT NULL REFERENCES product_uoms(id),
    qty_ordered     NUMERIC(18,4) NOT NULL,
    qty_received    NUMERIC(18,4) NOT NULL DEFAULT 0,
    unit_cost       NUMERIC(18,2) NOT NULL -- Harga beli dalam satuan UoM PO
);

CREATE TABLE goods_receipts (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    grn_number      VARCHAR(50) NOT NULL,
    po_id           UUID REFERENCES purchase_orders(id),
    location_id     UUID NOT NULL REFERENCES locations(id),
    status          VARCHAR(20) NOT NULL, -- DRAFT, POSTED
    received_by     UUID NOT NULL REFERENCES users(id),
    posted_at       TIMESTAMPTZ,
    UNIQUE (tenant_id, grn_number)
);

CREATE TABLE stock_transfers (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    transfer_number     VARCHAR(50) NOT NULL,
    source_location_id  UUID NOT NULL REFERENCES locations(id),
    dest_location_id    UUID NOT NULL REFERENCES locations(id),
    status              VARCHAR(30) NOT NULL, -- DRAFT, APPROVED, IN_TRANSIT, RECEIVED, PARTIALLY_RECEIVED, DISPUTED
    shipped_by          UUID REFERENCES users(id),
    received_by         UUID REFERENCES users(id),
    shipped_at          TIMESTAMPTZ,
    received_at         TIMESTAMPTZ,
    UNIQUE (tenant_id, transfer_number)
);

CREATE TABLE stock_transfer_items (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    transfer_id     UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
    product_id      UUID NOT NULL REFERENCES products(id),
    product_uom_id  UUID NOT NULL REFERENCES product_uoms(id),
    qty_shipped_base  NUMERIC(18,4) NOT NULL,
    qty_received_base NUMERIC(18,4) NOT NULL DEFAULT 0,
    discrepancy_reason VARCHAR(50)
);

CREATE TABLE stock_opnames (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    opname_number   VARCHAR(50) NOT NULL,
    location_id     UUID NOT NULL REFERENCES locations(id),
    is_blind        BOOLEAN NOT NULL DEFAULT TRUE,
    status          VARCHAR(30) NOT NULL, -- COUNTING, REVIEW_VARIANCE, APPROVED, CANCELLED
    created_by      UUID NOT NULL REFERENCES users(id),
    approved_by     UUID REFERENCES users(id),
    approved_at     TIMESTAMPTZ,
    UNIQUE (tenant_id, opname_number)
);

CREATE TABLE stock_opname_items (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    opname_id       UUID NOT NULL REFERENCES stock_opnames(id) ON DELETE CASCADE,
    product_id      UUID NOT NULL REFERENCES products(id),
    system_qty_base NUMERIC(18,4) NOT NULL,
    counted_qty_base NUMERIC(18,4),
    variance_qty_base NUMERIC(18,4) GENERATED ALWAYS AS (COALESCE(counted_qty_base, 0) - system_qty_base) STORED,
    unit_cost_snapshot NUMERIC(18,4) NOT NULL
);
```

### 3.5 POS Module & Reliability Tables

```sql
CREATE TABLE registers (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    location_id     UUID NOT NULL REFERENCES locations(id),
    code            VARCHAR(32) NOT NULL,
    name            VARCHAR(80) NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (tenant_id, location_id, code)
);

CREATE TABLE pos_shifts (
    id                  UUID PRIMARY KEY, -- Dibuat di client (UUIDv7) agar aman offline
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    location_id         UUID NOT NULL REFERENCES locations(id),
    register_id         UUID NOT NULL REFERENCES registers(id),
    cashier_id          UUID NOT NULL REFERENCES users(id),
    status              VARCHAR(20) NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
    opening_cash        NUMERIC(18,2) NOT NULL DEFAULT 0,
    expected_cash       NUMERIC(18,2) NOT NULL DEFAULT 0,
    actual_cash_counted NUMERIC(18,2),
    cash_variance       NUMERIC(18,2),
    opened_at           TIMESTAMPTZ NOT NULL,
    closed_at           TIMESTAMPTZ
);

CREATE TABLE shift_cash_movements (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    shift_id        UUID NOT NULL REFERENCES pos_shifts(id),
    movement_type   VARCHAR(20) NOT NULL CHECK (movement_type IN ('CASH_IN', 'CASH_OUT')),
    amount          NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    reason          TEXT NOT NULL,
    occurred_at     TIMESTAMPTZ NOT NULL
);

CREATE TABLE sales_orders (
    id                  UUID PRIMARY KEY, -- Client UUIDv7 = source of truth idempotency
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    location_id         UUID NOT NULL REFERENCES locations(id),
    register_id         UUID NOT NULL REFERENCES registers(id),
    shift_id            UUID NOT NULL REFERENCES pos_shifts(id),
    receipt_number      VARCHAR(64) NOT NULL,
    cashier_id          UUID NOT NULL REFERENCES users(id),
    status              VARCHAR(20) NOT NULL CHECK (status IN ('COMPLETED', 'VOIDED', 'PARTIALLY_RETURNED', 'RETURNED')),
    subtotal_amount     NUMERIC(18,2) NOT NULL,
    discount_amount     NUMERIC(18,2) NOT NULL DEFAULT 0,
    dpp_amount          NUMERIC(18,2) NOT NULL DEFAULT 0,
    dpp_other_val_amount NUMERIC(18,2) NOT NULL DEFAULT 0, -- DPP Nilai Lain 11/12 (PMK 131/2024)
    tax_amount          NUMERIC(18,2) NOT NULL DEFAULT 0,
    rounding_amount     NUMERIC(18,2) NOT NULL DEFAULT 0,
    grand_total         NUMERIC(18,2) NOT NULL,
    is_offline_created  BOOLEAN NOT NULL DEFAULT FALSE,
    has_stock_exception BOOLEAN NOT NULL DEFAULT FALSE,
    has_price_variance  BOOLEAN NOT NULL DEFAULT FALSE,
    occurred_at         TIMESTAMPTZ NOT NULL,
    synced_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, receipt_number)
);

CREATE TABLE sales_order_items (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    sales_order_id      UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    product_id          UUID NOT NULL REFERENCES products(id),
    product_uom_id      UUID NOT NULL REFERENCES product_uoms(id),
    qty_uom             NUMERIC(18,4) NOT NULL,
    conversion_to_base  NUMERIC(18,4) NOT NULL,
    qty_base            NUMERIC(18,4) NOT NULL,
    unit_price          NUMERIC(18,2) NOT NULL,
    discount_amount     NUMERIC(18,2) NOT NULL DEFAULT 0,
    tax_amount          NUMERIC(18,2) NOT NULL DEFAULT 0,
    line_total          NUMERIC(18,2) NOT NULL,
    cogs_unit_amount    NUMERIC(18,4) NOT NULL DEFAULT 0 -- Snapshot WAC per base unit
);

CREATE TABLE sales_payments (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    sales_order_id  UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    method          VARCHAR(30) NOT NULL, -- CASH, QRIS_DYNAMIC, QRIS_STATIC, CARD_EDC, BANK_TRANSFER, CREDIT_TERMS
    amount          NUMERIC(18,2) NOT NULL,
    tendered_amount NUMERIC(18,2) NOT NULL,
    change_amount   NUMERIC(18,2) NOT NULL DEFAULT 0,
    external_ref    VARCHAR(100), -- ID transaksi Midtrans/Xendit/Approval Code EDC
    paid_at         TIMESTAMPTZ NOT NULL
);

CREATE TABLE sales_returns (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id),
    sales_order_id      UUID NOT NULL REFERENCES sales_orders(id),
    return_number       VARCHAR(64) NOT NULL,
    supervisor_id       UUID NOT NULL REFERENCES users(id),
    total_refund        NUMERIC(18,2) NOT NULL,
    restock_condition   VARCHAR(20) NOT NULL CHECK (restock_condition IN ('RESTOCKABLE', 'DAMAGED')),
    reason              TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, return_number)
);

CREATE TABLE idempotency_keys (
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    idem_key        UUID NOT NULL,
    request_hash    CHAR(64) NOT NULL,
    status_code     INT NOT NULL,
    response_body   JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, idem_key)
);

CREATE TABLE outbox_events (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    event_type      VARCHAR(80) NOT NULL, -- inventory.stock_changed, sales.created, stock.low
    payload         JSONB NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING, PROCESSED, FAILED
    retry_count     INT NOT NULL DEFAULT 0,
    next_retry_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    actor_id        UUID,
    action          VARCHAR(80) NOT NULL,
    entity_type     VARCHAR(50) NOT NULL,
    entity_id       UUID NOT NULL,
    before_data     JSONB,
    after_data      JSONB,
    ip_address      INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 3.6 Template PostgreSQL RLS Policy

Diterapkan pada **seluruh tabel bertenant**:

```sql
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_products ON products
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Pola identik diterapkan via script migrasi Goose ke seluruh tabel berkolom tenant_id.
```

---

## 4. Simulasi Numerik Stock Ledger & WAC (HPP)

Contoh nyata perjalanan produk **Minyak Goreng 1L** (`Base Unit: PCS`, `1 DUS = 12 PCS`):

| Langkah | Kejadian Bisnis | Lokasi | Qty Dokumen | `qty_delta` (Base PCS) | Saldo Setelah (PCS) | Harga Transaksi / PCS | Perhitungan WAC Baru (per PCS) | `unit_cost` Ledger |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| 1 | **GRN #1:** Beli 10 Dus @Rp120.000/Dus | Gudang Pusat | +10 Dus | `+120` | `120` | Rp10.000,00 | `(0 + 120 × 10.000) / 120` = **Rp10.000,00** | Rp10.000,00 |
| 2 | **GRN #2:** Beli 5 Dus @Rp132.000/Dus | Gudang Pusat | +5 Dus | `+60` | `180` | Rp11.000,00 | `(120 × 10.000 + 60 × 11.000) / 180` = **Rp10.333,3333** | Rp11.000,00 |
| 3 | **Transfer Out:** Kirim 2 Dus ke Toko A | Gudang Pusat | -2 Dus | `-24` | `156` (Transit: +24) | - | WAC tidak berubah saat keluar: **Rp10.333,3333** | Rp10.333,3333 |
| 4 | **Transfer In:** Toko A terima 2 Dus | Toko A | +2 Dus | `+24` | `24` (Transit Gudang: 0) | Rp10.333,3333 | `(0 + 24 × 10.333,3333) / 24` = **Rp10.333,3333** | Rp10.333,3333 |
| 5 | **POS Sale:** Kasir Toko A jual 5 Pcs @Rp14.000 | Toko A | -5 Pcs | `-5` | `19` | Jual: Rp14.000 | HPP tercatat = `5 × 10.333,33` = Rp51.666,67 (Margin Rp18.333,33) | Rp10.333,3333 |
| 6 | **POS Return:** Pelanggan retur 1 Pcs (layak jual) | Toko A | +1 Pcs | `+1` | `20` | Cost snapshot: Rp10.333,3333 | Kembali menggunakan `cogs_unit_amount` saat penjualan asal | Rp10.333,3333 |
| 7 | **Opname:** Hitung fisik Toko A hanya 18 Pcs (-2 Pcs) | Toko A | -2 Pcs | `-2` | `18` | - | Beban selisih opname = `2 × 10.333,33` = Rp20.666,67; WAC tetap | Rp10.333,3333 |

**Kesimpulan Audit:** Total nilai persediaan akhir Toko A (`18 × Rp10.333,3333 = Rp186.000,00`) + Gudang Pusat (`156 × Rp10.333,3333 = Rp1.612.000,00`) + HPP Penjualan Bersih (`4 × Rp10.333,3333 = Rp41.333,33`) + Beban Selisih Opname (`Rp20.666,67`) = **Rp1.860.000,00** (tepat sama dengan total pembelian `Rp1.200.000 + Rp660.000`). **Zero drift.**

---

## 5. Strategi Indexing & Partitioning

1. **Composite Index Berawalan `tenant_id`:**
   - `CREATE INDEX idx_ledger_tenant_loc_prod_time ON stock_ledger (tenant_id, location_id, product_id, occurred_at DESC);` (Query Kartu Stok instan).
   - `CREATE INDEX idx_sales_tenant_loc_time ON sales_orders (tenant_id, location_id, occurred_at DESC);`
   - `CREATE INDEX idx_barcodes_lookup ON product_barcodes (tenant_id, barcode);`
   - `CREATE INDEX idx_products_sync ON products (tenant_id, sync_seq) WHERE deleted_at IS NULL;` (Delta pull POS).
2. **Partial Index untuk Worker:**
   - `CREATE INDEX idx_outbox_pending ON outbox_events (next_retry_at) WHERE status = 'PENDING';` — menjaga ukuran index tetap sangat kecil walau jutaan event sudah `PROCESSED`.
3. **Table Partitioning (Stage 2 Scaling):**
   - `stock_ledger` dan `sales_orders` dirancang kompatibel untuk **Range Partitioning per bulan/kuartal** berdasarkan `occurred_at` ketika baris melewati 20 juta row, serta retensi `idempotency_keys` otomatis dipurge setelah 30 hari via scheduled worker.
