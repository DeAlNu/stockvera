-- +goose Up
-- +goose StatementBegin

-- 1. Suppliers
CREATE TABLE suppliers (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code              VARCHAR(32) NOT NULL,
    name              VARCHAR(150) NOT NULL,
    phone             VARCHAR(40),
    payment_term_days INT NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

-- 2. Purchase Orders & Goods Receipts (Partial GRN + Landed Cost)
CREATE TABLE purchase_orders (
    id               UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    po_number        VARCHAR(50) NOT NULL,
    supplier_id      UUID NOT NULL REFERENCES suppliers(id),
    dest_location_id UUID NOT NULL REFERENCES locations(id),
    status           VARCHAR(30) NOT NULL CHECK (
        status IN ('DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED')
    ),
    total_amount     NUMERIC(18,2) NOT NULL DEFAULT 0,
    created_by       UUID NOT NULL REFERENCES users(id),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, po_number)
);

CREATE INDEX idx_po_tenant_created ON purchase_orders (tenant_id, created_at DESC);

CREATE TABLE purchase_order_items (
    id             UUID PRIMARY KEY,
    tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    po_id          UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id     UUID NOT NULL REFERENCES products(id),
    product_uom_id UUID NOT NULL REFERENCES product_uoms(id),
    qty_ordered    NUMERIC(18,4) NOT NULL CHECK (qty_ordered > 0),
    qty_received   NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
    unit_cost      NUMERIC(18,2) NOT NULL CHECK (unit_cost >= 0)
);

CREATE TABLE goods_receipts (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    grn_number  VARCHAR(50) NOT NULL,
    po_id       UUID REFERENCES purchase_orders(id),
    location_id UUID NOT NULL REFERENCES locations(id),
    status      VARCHAR(20) NOT NULL CHECK (status IN ('DRAFT', 'POSTED')),
    landed_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (landed_cost >= 0),
    received_by UUID NOT NULL REFERENCES users(id),
    posted_at   TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, grn_number)
);

CREATE TABLE goods_receipt_items (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    grn_id            UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
    po_item_id        UUID REFERENCES purchase_order_items(id),
    product_id        UUID NOT NULL REFERENCES products(id),
    product_uom_id    UUID NOT NULL REFERENCES product_uoms(id),
    qty_received_doc  NUMERIC(18,4) NOT NULL CHECK (qty_received_doc > 0),
    qty_received_base NUMERIC(18,4) NOT NULL CHECK (qty_received_base > 0),
    unit_cost_base    NUMERIC(18,4) NOT NULL CHECK (unit_cost_base >= 0)
);

-- 3. Multi-Location Stock Transfers (IN_TRANSIT + Discrepancy Tracking)
CREATE TABLE stock_transfers (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    transfer_number    VARCHAR(50) NOT NULL,
    source_location_id UUID NOT NULL REFERENCES locations(id),
    dest_location_id   UUID NOT NULL REFERENCES locations(id),
    status             VARCHAR(30) NOT NULL CHECK (
        status IN ('DRAFT', 'APPROVED', 'IN_TRANSIT', 'RECEIVED', 'PARTIALLY_RECEIVED', 'DISPUTED')
    ),
    shipped_by         UUID REFERENCES users(id),
    received_by        UUID REFERENCES users(id),
    shipped_at         TIMESTAMPTZ,
    received_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, transfer_number)
);

CREATE INDEX idx_transfers_tenant_created ON stock_transfers (tenant_id, created_at DESC);

CREATE TABLE stock_transfer_items (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    transfer_id        UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
    product_id         UUID NOT NULL REFERENCES products(id),
    product_uom_id     UUID NOT NULL REFERENCES product_uoms(id),
    qty_shipped_base   NUMERIC(18,4) NOT NULL CHECK (qty_shipped_base > 0),
    qty_received_base  NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (qty_received_base >= 0),
    unit_cost_snapshot NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot >= 0),
    discrepancy_reason VARCHAR(50)
);

-- 4. Blind Stock Opname (Cycle Count + Manager Approval)
CREATE TABLE stock_opnames (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opname_number VARCHAR(50) NOT NULL,
    location_id   UUID NOT NULL REFERENCES locations(id),
    is_blind      BOOLEAN NOT NULL DEFAULT TRUE,
    status        VARCHAR(30) NOT NULL CHECK (
        status IN ('COUNTING', 'REVIEW_VARIANCE', 'APPROVED', 'CANCELLED')
    ),
    created_by    UUID NOT NULL REFERENCES users(id),
    approved_by   UUID REFERENCES users(id),
    approved_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, opname_number)
);

CREATE INDEX idx_opnames_tenant_created ON stock_opnames (tenant_id, created_at DESC);

CREATE TABLE stock_opname_items (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opname_id          UUID NOT NULL REFERENCES stock_opnames(id) ON DELETE CASCADE,
    product_id         UUID NOT NULL REFERENCES products(id),
    system_qty_base    NUMERIC(18,4) NOT NULL,
    counted_qty_base   NUMERIC(18,4),
    variance_qty_base  NUMERIC(18,4) GENERATED ALWAYS AS (COALESCE(counted_qty_base, 0) - system_qty_base) STORED,
    unit_cost_snapshot NUMERIC(18,4) NOT NULL
);

-- 5. Grants for non-superuser role stockvera_app
GRANT SELECT, INSERT, UPDATE, DELETE ON
    suppliers,
    purchase_orders,
    purchase_order_items,
    goods_receipts,
    goods_receipt_items,
    stock_transfers,
    stock_transfer_items,
    stock_opnames,
    stock_opname_items
TO stockvera_app;

-- 6. Mandatory Row-Level Security (RLS) on all 9 WMS Tables
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_suppliers ON suppliers
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_purchase_orders ON purchase_orders
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_purchase_order_items ON purchase_order_items
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE goods_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE goods_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_goods_receipts ON goods_receipts
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE goods_receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE goods_receipt_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_goods_receipt_items ON goods_receipt_items
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_transfers ON stock_transfers
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfer_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_transfer_items ON stock_transfer_items
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_opnames ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_opnames FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_opnames ON stock_opnames
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_opname_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_opname_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_opname_items ON stock_opname_items
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS stock_opname_items;
DROP TABLE IF EXISTS stock_opnames;
DROP TABLE IF EXISTS stock_transfer_items;
DROP TABLE IF EXISTS stock_transfers;
DROP TABLE IF EXISTS goods_receipt_items;
DROP TABLE IF EXISTS goods_receipts;
DROP TABLE IF EXISTS purchase_order_items;
DROP TABLE IF EXISTS purchase_orders;
DROP TABLE IF EXISTS suppliers;
-- +goose StatementEnd
