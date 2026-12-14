-- name: GetTenantEntitlement :one
SELECT
    tenant_id,
    plan_code,
    wms_enabled,
    pos_enabled,
    public_api_enabled,
    max_locations,
    max_registers,
    max_skus,
    max_monthly_tx,
    history_retention_days,
    allow_negative_stock
FROM tenant_entitlements
WHERE tenant_id = $1;

-- name: ListLocations :many
SELECT
    id,
    tenant_id,
    code,
    name,
    location_type,
    receipt_locale,
    use_bin_locations,
    is_active,
    created_at
FROM locations
ORDER BY created_at ASC;
