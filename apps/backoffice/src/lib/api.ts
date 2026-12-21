import type { AppearancePreferences } from "@stockvera/design-tokens/wcag-guardrail";

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8080";

export interface SessionData {
  access_token: string;
  user: {
    id: string;
    email: string;
    full_name: string;
    role_code: string;
    preferred_locale: string;
  };
  tenant: {
    id: string;
    code: string;
    name: string;
    default_locale: string;
    currency_code: string;
  };
  entitlements: {
    plan_code: string;
    wms_enabled: boolean;
    pos_enabled: boolean;
    public_api_enabled: boolean;
    max_locations: number;
    max_registers: number;
    max_skus: number;
    max_monthly_tx: number;
    history_retention_days: number;
    allow_negative_stock: boolean;
  };
  preferences: AppearancePreferences;
  session_mode?: "device_remember" | "tab_session" | "strict_duration";
  session_max_minutes?: number;
  idle_timeout_minutes?: number;
}

export interface ApiProblem {
  title: string;
  detail: string;
  error_code?: string;
}

let inflightRefresh: Promise<string | null> | null = null;
let memoryAccessToken: string | null = null;
let authChannel: BroadcastChannel | null = null;

function getAuthChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!authChannel) {
    authChannel = new BroadcastChannel("stockvera-auth");
    authChannel.onmessage = (ev) => {
      if (ev.data?.type === "token" && typeof ev.data.token === "string") {
        memoryAccessToken = ev.data.token;
        if (ev.data.session) {
          window.dispatchEvent(new CustomEvent("stockvera:token-refreshed", { detail: ev.data.session }));
        }
      } else if (ev.data?.type === "logout") {
        memoryAccessToken = null;
        window.dispatchEvent(new CustomEvent("stockvera:signed-out"));
      }
    };
  }
  return authChannel;
}

if (typeof window !== "undefined") {
  // Purge any legacy persisted access tokens (SEC-03: keep access tokens in memory only).
  localStorage.removeItem("stockvera_access_token");
  sessionStorage.removeItem("stockvera_access_token");
  getAuthChannel();
}

export function hasSessionHint(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split(";").some((c) => c.trim().startsWith("sv_has_session=1"));
}

export function getStoredAccessToken(): string | null {
  return memoryAccessToken;
}

export function setStoredAccessToken(token: string, sessionMode?: string): void {
  memoryAccessToken = token;
  if (typeof window === "undefined") return;
  localStorage.removeItem("stockvera_access_token");
  sessionStorage.removeItem("stockvera_access_token");
  if (sessionMode) {
    localStorage.setItem("stockvera_session_mode", sessionMode);
  }
}

export function clearStoredAccessToken(): void {
  memoryAccessToken = null;
  if (typeof window === "undefined") return;
  localStorage.removeItem("stockvera_access_token");
  sessionStorage.removeItem("stockvera_access_token");
  getAuthChannel()?.postMessage({ type: "logout" });
}

async function runSingleTabRefresh(): Promise<string | null> {
  const res = await fetch(`${API_BASE_URL}/v1/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: { "X-Stockvera-App": "backoffice" },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as SessionData;
  if (typeof window !== "undefined" && data.access_token) {
    setStoredAccessToken(data.access_token, data.session_mode);
    window.dispatchEvent(new CustomEvent("stockvera:token-refreshed", { detail: data }));
    getAuthChannel()?.postMessage({ type: "token", token: data.access_token, session: data });
  }
  return data.access_token || null;
}

export async function tryRefreshAccessToken(): Promise<string | null> {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.locks?.request) {
        return await navigator.locks.request("stockvera-auth-refresh", async () => {
          return await runSingleTabRefresh();
        });
      }
      return await runSingleTabRefresh();
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

async function apiRequest<T>(
  path: string,
  opts: RequestInit = {},
  token?: string,
  locale = "en",
  retried = false
): Promise<T> {
  const activeToken = retried ? getStoredAccessToken() || token : token || getStoredAccessToken() || undefined;
  const headers = new Headers(opts.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Accept-Language", locale);
  headers.set("X-Stockvera-App", "backoffice");
  if (activeToken) {
    headers.set("Authorization", `Bearer ${activeToken}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...opts,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && !retried && activeToken && !path.startsWith("/v1/auth/")) {
    const freshToken = await tryRefreshAccessToken();
    if (freshToken) {
      return apiRequest<T>(path, opts, freshToken, locale, true);
    }
  }

  if (!res.ok) {
    let errBody: ApiProblem = { title: "Request failed", detail: `HTTP ${res.status}` };
    try {
      errBody = (await res.json()) as ApiProblem;
    } catch {
      // Ignore parse errors on empty error payloads.
    }
    throw new Error(errBody.detail || errBody.title || `HTTP ${res.status}`);
  }

  return (await res.json()) as T;
}

export async function createDemoSession(
  role: "owner" | "manager" | "warehouse" | "cashier" | "accountant",
  locale: string
): Promise<SessionData> {
  return apiRequest<SessionData>(
    "/v1/demo/session",
    { method: "POST", body: JSON.stringify({ role: role.toUpperCase() }) },
    undefined,
    locale
  );
}

export async function registerWorkspace(payload: {
  tenant_code: string;
  tenant_name: string;
  full_name: string;
  email: string;
  password: string;
  locale: string;
  currency: string;
}, locale: string): Promise<SessionData> {
  return apiRequest<SessionData>("/v1/auth/register", { method: "POST", body: JSON.stringify(payload) }, undefined, locale);
}

export async function loginWorkspace(payload: {
  tenant_code: string;
  email: string;
  password: string;
}, locale: string): Promise<SessionData> {
  return apiRequest<SessionData>("/v1/auth/login", { method: "POST", body: JSON.stringify(payload) }, undefined, locale);
}

export async function logoutWorkspace(token: string | undefined, locale: string): Promise<void> {
  await apiRequest("/v1/auth/logout", { method: "POST" }, token, locale);
}

export async function fetchMe(token: string, locale: string): Promise<SessionData> {
  return apiRequest<SessionData>("/v1/auth/me", { method: "GET" }, token, locale);
}

export async function updateAppearance(
  token: string,
  prefs: AppearancePreferences,
  locale: string
): Promise<AppearancePreferences> {
  return apiRequest<AppearancePreferences>(
    "/v1/preferences/appearance",
    { method: "PUT", body: JSON.stringify(prefs) },
    token,
    locale
  );
}

export interface LocationItem {
  id: string;
  code: string;
  name: string;
  location_type: "WAREHOUSE" | "STORE";
  receipt_locale: string;
  use_bin_locations: boolean;
  is_active: boolean;
}

export interface TaxProfileItem {
  id: string;
  code: string;
  name: string;
  statutory_rate: string;
  dpp_factor: string;
  effective_rate: string;
  is_inclusive: boolean;
}

export interface ProductUomItem {
  id: string;
  uom_code: string;
  uom_name: string;
  conversion_to_base: string;
  is_base_uom: boolean;
  base_selling_price: string;
  barcodes: string[];
  tiers: Array<{ id: string; customer_group_code?: string | null; min_qty: string; unit_price: string }>;
}

export interface ProductItem {
  id: string;
  sku: string;
  name: string;
  category_name: string;
  base_uom_code: string;
  tax_code: string;
  tax_profile_id: string;
  is_active: boolean;
  uoms: ProductUomItem[];
}

export interface BalanceItem {
  location_id: string;
  location_code: string;
  location_name: string;
  product_id: string;
  sku: string;
  product_name: string;
  base_uom_code: string;
  qty_on_hand: string;
  qty_in_transit: string;
  avg_cost: string;
  valuation: string;
  reorder_point: string;
}

export interface LedgerEntryItem {
  id: string;
  location_id: string;
  location_name: string;
  product_id: string;
  sku: string;
  product_name: string;
  tx_type: string;
  ref_type: string;
  ref_number: string;
  qty_delta: string;
  qty_before: string;
  qty_after: string;
  unit_cost: string;
  total_cost_delta: string;
  notes: string;
  occurred_at: string;
}

export async function listLocations(token: string, locale: string): Promise<{ items: LocationItem[] }> {
  return apiRequest("/v1/locations", { method: "GET" }, token, locale);
}

export async function createLocation(
  token: string,
  payload: { code: string; name: string; location_type: "WAREHOUSE" | "STORE"; receipt_locale: string },
  locale: string
): Promise<LocationItem> {
  return apiRequest("/v1/locations", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function listTaxProfiles(token: string, locale: string): Promise<{ items: TaxProfileItem[] }> {
  return apiRequest("/v1/tax-profiles", { method: "GET" }, token, locale);
}

export interface ProductQueryOptions {
  q?: string;
  category?: string;
  tax_code?: string;
  sort_by?: string;
  sort_dir?: "asc" | "desc";
  page?: number;
  page_size?: number;
  signal?: AbortSignal;
}

export interface PaginatedProductsResponse {
  items: ProductItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export async function listProducts(
  token: string,
  qOrOpts: string | ProductQueryOptions,
  locale: string
): Promise<PaginatedProductsResponse> {
  const opts: ProductQueryOptions = typeof qOrOpts === "string" ? { q: qOrOpts } : qOrOpts;
  const params = new URLSearchParams();
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  if (opts.category?.trim()) params.set("category", opts.category.trim());
  if (opts.tax_code?.trim()) params.set("tax_code", opts.tax_code.trim());
  if (opts.sort_by) params.set("sort_by", opts.sort_by);
  if (opts.sort_dir) params.set("sort_dir", opts.sort_dir);
  if (opts.page) params.set("page", String(opts.page));
  if (opts.page_size) params.set("page_size", String(opts.page_size));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiRequest(`/v1/products${qs}`, { method: "GET", signal: opts.signal }, token, locale);
}

export async function createProduct(
  token: string,
  payload: {
    sku: string;
    name: string;
    category_name: string;
    base_uom_code: string;
    selling_price: string;
    tax_code: string;
    barcode?: string;
    alt_uom_code?: string;
    alt_conversion?: string;
    alt_selling_price?: string;
    tier_min_qty?: string;
    tier_price?: string;
  },
  locale: string
): Promise<ProductItem> {
  return apiRequest("/v1/products", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function importProductsCSV(
  token: string,
  csv: string,
  locale: string
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  return apiRequest("/v1/products/import-csv", { method: "POST", body: JSON.stringify({ csv }) }, token, locale);
}

export interface BalanceQueryOptions {
  q?: string;
  location_id?: string;
  sort_by?: string;
  sort_dir?: "asc" | "desc";
  page?: number;
  page_size?: number;
  signal?: AbortSignal;
}

export async function listBalances(
  token: string,
  locale: string,
  opts: BalanceQueryOptions = {}
): Promise<{ items: BalanceItem[]; total_valuation: string; total: number; page: number; page_size: number; total_pages: number }> {
  const params = new URLSearchParams();
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  if (opts.location_id) params.set("location_id", opts.location_id);
  if (opts.sort_by) params.set("sort_by", opts.sort_by);
  if (opts.sort_dir) params.set("sort_dir", opts.sort_dir);
  if (opts.page) params.set("page", String(opts.page));
  if (opts.page_size) params.set("page_size", String(opts.page_size));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiRequest(`/v1/inventory/balances${qs}`, { method: "GET", signal: opts.signal }, token, locale);
}

export interface LedgerQueryOptions {
  tx_type?: string;
  location_id?: string;
  q?: string;
  sort_by?: string;
  sort_dir?: "asc" | "desc";
  page?: number;
  page_size?: number;
  signal?: AbortSignal;
}

export async function listLedger(
  token: string,
  txTypeOrOpts: string | LedgerQueryOptions,
  locale: string
): Promise<{ items: LedgerEntryItem[]; total: number; page: number; page_size: number; total_pages: number }> {
  const opts: LedgerQueryOptions = typeof txTypeOrOpts === "string" ? { tx_type: txTypeOrOpts } : txTypeOrOpts;
  const params = new URLSearchParams();
  if (opts.tx_type && opts.tx_type !== "ALL") params.set("tx_type", opts.tx_type);
  if (opts.location_id) params.set("location_id", opts.location_id);
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  if (opts.sort_by) params.set("sort_by", opts.sort_by);
  if (opts.sort_dir) params.set("sort_dir", opts.sort_dir);
  if (opts.page) params.set("page", String(opts.page));
  if (opts.page_size) params.set("page_size", String(opts.page_size));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiRequest(`/v1/inventory/ledger${qs}`, { method: "GET", signal: opts.signal }, token, locale);
}

export async function recordMovement(
  token: string,
  payload: {
    location_id: string;
    product_id: string;
    tx_type: string;
    ref_number: string;
    qty_delta: string;
    unit_cost: string;
    notes?: string;
  },
  locale: string
): Promise<{ ledger_id: string; qty_after: string; new_avg_cost: string }> {
  return apiRequest("/v1/inventory/movements", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

// Phase 2 WMS Contracts & Client Methods
export interface SupplierItem {
  id: string;
  code: string;
  name: string;
  phone: string;
  payment_term_days: number;
}

export interface POItemView {
  id: string;
  product_id: string;
  sku: string;
  product_name: string;
  product_uom_id: string;
  uom_code: string;
  conversion_to_base: string;
  qty_ordered: string;
  qty_received: string;
  unit_cost: string;
}

export interface POView {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  dest_location_id: string;
  dest_location_name: string;
  status: string;
  total_amount: string;
  created_at: string;
  items: POItemView[];
}

export interface TransferItemView {
  id: string;
  product_id: string;
  sku: string;
  product_name: string;
  uom_code: string;
  qty_shipped_base: string;
  qty_received_base: string;
  unit_cost_snapshot: string;
  discrepancy_reason: string;
}

export interface TransferView {
  id: string;
  transfer_number: string;
  source_location_id: string;
  source_location_name: string;
  dest_location_id: string;
  dest_location_name: string;
  status: string;
  shipped_at?: string;
  received_at?: string;
  items: TransferItemView[];
}

export interface OpnameItemView {
  id: string;
  product_id: string;
  sku: string;
  product_name: string;
  base_uom_code: string;
  system_qty_base?: string | null;
  counted_qty_base?: string | null;
  variance_qty_base?: string | null;
  unit_cost_snapshot: string;
}

export interface OpnameView {
  id: string;
  opname_number: string;
  location_id: string;
  location_name: string;
  is_blind: boolean;
  status: string;
  approved_at?: string;
  created_at: string;
  items: OpnameItemView[];
}

export interface ReorderAlertItem {
  location_id: string;
  location_code: string;
  location_name: string;
  product_id: string;
  sku: string;
  product_name: string;
  base_uom_code: string;
  qty_on_hand: string;
  reorder_point: string;
}

export async function listSuppliers(token: string, locale: string): Promise<{ items: SupplierItem[] }> {
  return apiRequest("/v1/wms/suppliers", { method: "GET" }, token, locale);
}

export async function createSupplier(
  token: string,
  payload: { code: string; name: string; phone?: string; payment_term_days?: number },
  locale: string
): Promise<SupplierItem> {
  return apiRequest("/v1/wms/suppliers", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function listPOs(token: string, locale: string): Promise<{ items: POView[] }> {
  return apiRequest("/v1/wms/purchase-orders", { method: "GET" }, token, locale);
}

export async function createPO(
  token: string,
  payload: {
    po_number: string;
    supplier_id: string;
    dest_location_id: string;
    items: Array<{ product_id: string; product_uom_id: string; qty_ordered: string; unit_cost: string }>;
  },
  locale: string
): Promise<POView> {
  return apiRequest("/v1/wms/purchase-orders", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function postGRN(
  token: string,
  poID: string,
  payload: { grn_number: string; landed_cost: string; lines: Array<{ po_item_id: string; qty_received_doc: string }> },
  locale: string
): Promise<{ id: string; grn_number: string; po_status: string }> {
  return apiRequest(`/v1/wms/purchase-orders/${poID}/grn`, { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function listTransfers(token: string, locale: string): Promise<{ items: TransferView[] }> {
  return apiRequest("/v1/wms/transfers", { method: "GET" }, token, locale);
}

export async function dispatchTransfer(
  token: string,
  payload: {
    transfer_number: string;
    source_location_id: string;
    dest_location_id: string;
    lines: Array<{ product_id: string; product_uom_id: string; qty_doc: string }>;
  },
  locale: string
): Promise<TransferView> {
  return apiRequest("/v1/wms/transfers", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function receiveTransfer(
  token: string,
  transferID: string,
  lines: Array<{ transfer_item_id: string; qty_received_base: string; discrepancy_reason?: string }>,
  locale: string
): Promise<TransferView> {
  return apiRequest(`/v1/wms/transfers/${transferID}/receive`, { method: "POST", body: JSON.stringify({ lines }) }, token, locale);
}

export async function listOpnames(token: string, locale: string): Promise<{ items: OpnameView[] }> {
  return apiRequest("/v1/wms/opnames", { method: "GET" }, token, locale);
}

export async function startOpname(
  token: string,
  payload: { opname_number: string; location_id: string; is_blind: boolean },
  locale: string
): Promise<OpnameView> {
  return apiRequest("/v1/wms/opnames", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function submitOpnameCounts(
  token: string,
  opnameID: string,
  counts: Array<{ opname_item_id: string; counted_qty_base: string }>,
  locale: string
): Promise<OpnameView> {
  return apiRequest(`/v1/wms/opnames/${opnameID}/counts`, { method: "POST", body: JSON.stringify({ counts }) }, token, locale);
}

export async function approveOpname(token: string, opnameID: string, locale: string): Promise<OpnameView> {
  return apiRequest(`/v1/wms/opnames/${opnameID}/approve`, { method: "POST", body: "{}" }, token, locale);
}

export async function listReorderAlerts(token: string, locale: string): Promise<{ items: ReorderAlertItem[] }> {
  return apiRequest("/v1/wms/alerts/reorder", { method: "GET" }, token, locale);
}

export async function setReorderPoint(
  token: string,
  payload: { location_id: string; product_id: string; reorder_point: string },
  locale: string
): Promise<{ updated: boolean }> {
  return apiRequest("/v1/wms/reorder-point", { method: "PUT", body: JSON.stringify(payload) }, token, locale);
}

// Phase 4: Finance & Coretax PPN Reports
export interface MarginABCReport {
  summary: {
    from_date: string;
    to_date: string;
    order_count: number;
    gross_revenue: string;
    net_revenue: string;
    total_tax_collected: string;
    total_cogs: string;
    gross_profit: string;
    gross_margin_pct: string;
  };
  items: Array<{
    product_id: string;
    sku: string;
    name: string;
    category_name: string;
    base_uom_code: string;
    qty_sold_base: string;
    net_revenue: string;
    total_cogs: string;
    gross_profit: string;
    revenue_share_pct: string;
    cumulative_pct: string;
    abc_class: "A" | "B" | "C";
  }> | null;
}

export interface CoretaxRecapReport {
  from_date: string;
  to_date: string;
  total_invoices: number;
  total_dpp: string;
  total_dpp_other_val: string;
  total_tax: string;
  total_gross: string;
  profiles: Array<{
    tax_code: string;
    tax_name: string;
    statutory_rate: string;
    dpp_factor: string;
    effective_rate: string;
    invoice_count: number;
    dpp_amount: string;
    dpp_other_val_amount: string;
    tax_amount: string;
    gross_total: string;
  }> | null;
}

export async function getMarginABCReport(token: string, from: string, to: string, locale: string): Promise<MarginABCReport> {
  return apiRequest(`/v1/reports/margin-abc?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { method: "GET" }, token, locale);
}

export async function getCoretaxPPNRecap(token: string, from: string, to: string, locale: string): Promise<CoretaxRecapReport> {
  return apiRequest(`/v1/reports/coretax-ppn?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { method: "GET" }, token, locale);
}

export async function downloadCoretaxCSV(token: string, from: string, to: string): Promise<string> {
  const res = await fetch(`${API_BASE_URL}/v1/reports/coretax-ppn.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

// Phase 4: SaaS Billing, Quotas & Invoices
export interface PlanSpec {
  code: string;
  name: string;
  monthly_usd: string;
  annual_monthly_usd: string;
  monthly_idr: string;
  annual_monthly_idr: string;
  wms_enabled: boolean;
  pos_enabled: boolean;
  public_api_enabled: boolean;
  max_locations: number;
  max_registers: number;
  max_skus: number;
  max_monthly_tx: number;
  history_retention_days: number;
}

export interface BillingOverview {
  subscription: {
    plan_code: string;
    billing_cycle: "MONTHLY" | "ANNUAL";
    currency: "USD" | "IDR";
    status: string;
    provider: string;
    trial_ends_at?: string;
    current_period_end?: string;
  };
  entitlements: {
    plan_code: string;
    wms_enabled: boolean;
    pos_enabled: boolean;
    public_api_enabled: boolean;
    max_locations: number;
    max_registers: number;
    max_skus: number;
    max_monthly_tx: number;
    history_retention_days: number;
  };
  usage: {
    active_skus: number;
    locations: number;
    registers: number;
    monthly_orders: number;
    api_calls_month: number;
  };
  plans: PlanSpec[];
  invoices: Array<{
    id: string;
    invoice_number: string;
    plan_code: string;
    billing_cycle: string;
    currency: string;
    amount: string;
    status: string;
    provider: string;
    issued_at: string;
    paid_at?: string;
  }> | null;
}

export async function getBillingOverview(token: string, locale: string): Promise<BillingOverview> {
  return apiRequest("/v1/billing/overview", { method: "GET" }, token, locale);
}

export async function changeBillingPlan(
  token: string,
  payload: { plan_code: string; billing_cycle: "MONTHLY" | "ANNUAL"; currency: "USD" | "IDR"; provider?: string },
  locale: string
): Promise<BillingOverview> {
  return apiRequest("/v1/billing/change-plan", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

// Phase 4: Public API Keys & HMAC Webhooks
export interface APIKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at?: string;
  revoked_at?: string;
  created_at: string;
}

export interface WebhookEndpointItem {
  id: string;
  url: string;
  secret_hint: string;
  event_types: string[];
  is_active: boolean;
  created_at: string;
}

export interface WebhookDeliveryItem {
  id: string;
  endpoint_id: string;
  endpoint_url: string;
  event_type: string;
  status_code?: number;
  error_message?: string;
  delivered_at: string;
}

export async function listAPIKeys(token: string, locale: string): Promise<{ items: APIKeyItem[] | null }> {
  return apiRequest("/v1/integrations/api-keys", { method: "GET" }, token, locale);
}

export async function createAPIKey(
  token: string,
  payload: { name: string; scopes: string[] },
  locale: string
): Promise<{ key: APIKeyItem; plaintext_key: string }> {
  return apiRequest("/v1/integrations/api-keys", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function revokeAPIKey(token: string, id: string, locale: string): Promise<void> {
  await apiRequest(`/v1/integrations/api-keys/${id}`, { method: "DELETE" }, token, locale);
}

export async function listWebhooks(token: string, locale: string): Promise<{ items: WebhookEndpointItem[] | null }> {
  return apiRequest("/v1/integrations/webhooks", { method: "GET" }, token, locale);
}

export async function createWebhook(
  token: string,
  payload: { url: string; event_types: string[] },
  locale: string
): Promise<{ endpoint: WebhookEndpointItem; secret: string }> {
  return apiRequest("/v1/integrations/webhooks", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function deleteWebhook(token: string, id: string, locale: string): Promise<void> {
  await apiRequest(`/v1/integrations/webhooks/${id}`, { method: "DELETE" }, token, locale);
}

export async function listWebhookDeliveries(token: string, locale: string): Promise<{ items: WebhookDeliveryItem[] | null }> {
  return apiRequest("/v1/integrations/deliveries", { method: "GET" }, token, locale);
}

export async function sendTestWebhook(token: string, locale: string): Promise<{ event_id: string; status: string }> {
  return apiRequest("/v1/integrations/webhooks/test", { method: "POST", body: "{}" }, token, locale);
}

// Phase 5: Team RBAC, FEFO Batches, Omnichannel Marketplaces, and Demo Simulation Seeder
export interface TeamMemberItem {
  id: string;
  email: string;
  full_name: string;
  role_code: string;
  preferred_locale: string;
  has_supervisor_pin: boolean;
  is_active: boolean;
  created_at: string;
}

export async function listTeamUsers(
  token: string,
  locale: string
): Promise<{ items: TeamMemberItem[] | null; plan_code: string; max_staff: number }> {
  return apiRequest("/v1/team/users", { method: "GET" }, token, locale);
}

export async function createTeamUser(
  token: string,
  payload: {
    email: string;
    full_name: string;
    role_code: string;
    password: string;
    supervisor_pin?: string;
    preferred_locale?: string;
  },
  locale: string
): Promise<TeamMemberItem> {
  return apiRequest("/v1/team/users", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function updateTeamUser(
  token: string,
  userId: string,
  payload: { role_code: string; is_active: boolean },
  locale: string
): Promise<TeamMemberItem> {
  return apiRequest(`/v1/team/users/${userId}`, { method: "PATCH", body: JSON.stringify(payload) }, token, locale);
}

export interface BatchItem {
  id: string;
  location_id: string;
  location_code: string;
  location_name: string;
  product_id: string;
  sku: string;
  product_name: string;
  base_uom_code: string;
  batch_number: string;
  expiry_date: string;
  days_to_expiry: number;
  alert_level: "OK" | "NEAR_30D" | "CRITICAL_7D" | "EXPIRED" | string;
  qty_remaining: string;
  unit_cost: string;
  received_at: string;
}

export async function listBatches(token: string, locale: string): Promise<{ items: BatchItem[] | null }> {
  return apiRequest("/v1/wms/batches", { method: "GET" }, token, locale);
}

export async function receiveBatch(
  token: string,
  payload: {
    location_id: string;
    product_id: string;
    batch_number: string;
    expiry_date: string;
    qty_base: string;
    unit_cost?: string;
  },
  locale: string
): Promise<BatchItem> {
  return apiRequest("/v1/wms/batches", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function consumeBatchFEFO(
  token: string,
  payload: {
    location_id: string;
    product_id: string;
    qty_base: string;
    reason?: string;
  },
  locale: string
): Promise<{ consumed_batches: string[] }> {
  return apiRequest("/v1/wms/batches/consume", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export interface ChannelMappingItem {
  id: string;
  product_id: string;
  sku: string;
  product_name: string;
  external_item_id: string;
  external_sku: string;
  last_pushed_qty: string;
  last_synced_at?: string;
}

export interface ChannelConnectionItem {
  id: string;
  channel_code: string;
  shop_name: string;
  shop_external_id: string;
  sync_location_id: string;
  location_code: string;
  auto_sync_stock: boolean;
  buffer_qty: string;
  status: string;
  last_synced_at?: string;
  mappings: ChannelMappingItem[] | null;
}

export interface ChannelSyncLogItem {
  id: string;
  connection_id: string;
  channel_code: string;
  shop_name: string;
  direction: string;
  items_synced: number;
  status: string;
  summary: string;
  synced_at: string;
}

export async function listChannels(
  token: string,
  locale: string
): Promise<{ connections: ChannelConnectionItem[] | null; logs: ChannelSyncLogItem[] | null }> {
  return apiRequest("/v1/integrations/channels", { method: "GET" }, token, locale);
}

export async function connectChannel(
  token: string,
  payload: {
    channel_code: string;
    shop_name: string;
    shop_external_id: string;
    sync_location_id: string;
    buffer_qty: string;
  },
  locale: string
): Promise<{ id: string }> {
  return apiRequest("/v1/integrations/channels", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function addChannelMapping(
  token: string,
  connectionId: string,
  payload: {
    product_id: string;
    external_item_id: string;
    external_sku: string;
  },
  locale: string
): Promise<{ id: string }> {
  return apiRequest(`/v1/integrations/channels/${connectionId}/mappings`, { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function syncChannelStock(token: string, connectionId: string, locale: string): Promise<ChannelSyncLogItem> {
  return apiRequest(`/v1/integrations/channels/${connectionId}/sync`, { method: "POST", body: "{}" }, token, locale);
}

export interface DemoSeedResult {
  already_seeded: boolean;
  tenant_id: string;
  locations_total?: number;
  products_created: number;
  staff_created: number;
  batches_created: number;
  orders_seeded: number;
  channels_synced: number;
  demo_credentials: string[];
}

export async function seedDemoSimulation(token: string, locale: string): Promise<DemoSeedResult> {
  return apiRequest("/v1/demo/seed", { method: "POST", body: "{}" }, token, locale);
}

// Phase 6: Workspace UX Settings, Executive Dashboard, and Owner Activity Audit
export interface WorkspaceSettings {
  default_forms_expanded: boolean;
  search_debounce_ms: number;
  default_page_size: number;
  audit_auto_archive_enabled: boolean;
  audit_archive_interval_days: number;
  audit_retention_days: number;
  show_billing_nav: boolean;
  low_stock_warn_pct: number;
  expiry_warn_days: number;
  expiry_critical_days: number;
  updated_at?: string;
}

export interface DashboardWidgetConfig {
  visible_widgets: string[];
  chart_days: number;
  chart_type: "bar" | "line" | "area";
}

export interface UXPreferences {
  onboarding_completed: boolean;
  dashboard_config: DashboardWidgetConfig;
  session_mode?: "device_remember" | "tab_session" | "strict_duration";
  session_max_minutes?: number;
  idle_timeout_minutes?: number;
}

export async function getWorkspaceSettings(token: string, locale: string, signal?: AbortSignal): Promise<WorkspaceSettings> {
  return apiRequest("/v1/settings/workspace", { method: "GET", signal }, token, locale);
}

export async function updateWorkspaceSettings(
  token: string,
  payload: WorkspaceSettings,
  locale: string
): Promise<WorkspaceSettings> {
  return apiRequest("/v1/settings/workspace", { method: "PUT", body: JSON.stringify(payload) }, token, locale);
}

export async function getUXPreferences(token: string, locale: string, signal?: AbortSignal): Promise<UXPreferences> {
  return apiRequest("/v1/preferences/ux", { method: "GET", signal }, token, locale);
}

export async function updateUXPreferences(
  token: string,
  payload: UXPreferences,
  locale: string
): Promise<UXPreferences> {
  return apiRequest("/v1/preferences/ux", { method: "PUT", body: JSON.stringify(payload) }, token, locale);
}

export interface DashboardSummary {
  days: number;
  from_date: string;
  to_date: string;
  kpis: {
    total_skus: number;
    total_valuation: string;
    revenue_period: string;
    gross_profit_period: string;
    gross_margin_pct: string;
    orders_period: number;
    low_stock_count: number;
    out_of_stock_count: number;
    critical_expiry_count: number;
    near_expiry_count: number;
    in_transit_count: number;
  };
  alerts: Array<{
    code: string;
    severity: "CRITICAL" | "WARNING" | "INFO" | "HEALTHY" | string;
    title_en: string;
    title_id: string;
    detail_en: string;
    detail_id: string;
    count: number;
    href: string;
  }>;
  daily_sales: Array<{
    date: string;
    revenue: string;
    profit: string;
    orders: number;
  }>;
  valuation_by_category: Array<{
    category: string;
    valuation: string;
    sku_count: number;
    total_qty: string;
  }>;
  valuation_by_location: Array<{
    location_code: string;
    location_name: string;
    valuation: string;
    sku_count: number;
  }>;
  movements_by_type: Array<{
    tx_type: string;
    count: number;
    total_qty_abs: string;
  }>;
}

export async function getDashboardSummary(
  token: string,
  days: number,
  locale: string,
  signal?: AbortSignal
): Promise<DashboardSummary> {
  return apiRequest(`/v1/reports/dashboard-summary?days=${days}`, { method: "GET", signal }, token, locale);
}

export interface AuditLogItem {
  id: string;
  actor_user_id?: string;
  actor_name: string;
  actor_email: string;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  summary: string;
  metadata: Record<string, unknown>;
  ip_address: string;
  occurred_at: string;
}

export interface AuditLogPage {
  items: AuditLogItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AuditArchiveSummary {
  id: string;
  period_start: string;
  period_end: string;
  record_count: number;
  summary_by_action: Record<string, number>;
  summary_by_actor: Record<string, number>;
  archived_by_user_id?: string;
  archived_at: string;
}

export interface AuditArchiveDetail extends AuditArchiveSummary {
  archived_entries: AuditLogItem[];
}

export async function listAuditLogs(
  token: string,
  opts: {
    actor_id?: string;
    action?: string;
    q?: string;
    from?: string;
    to?: string;
    sort_by?: string;
    sort_dir?: "asc" | "desc";
    page?: number;
    page_size?: number;
    signal?: AbortSignal;
  },
  locale: string
): Promise<AuditLogPage> {
  const params = new URLSearchParams();
  if (opts.actor_id) params.set("actor_id", opts.actor_id);
  if (opts.action) params.set("action", opts.action);
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  if (opts.sort_by) params.set("sort_by", opts.sort_by);
  if (opts.sort_dir) params.set("sort_dir", opts.sort_dir);
  if (opts.page) params.set("page", String(opts.page));
  if (opts.page_size) params.set("page_size", String(opts.page_size));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiRequest(`/v1/audit/logs${qs}`, { method: "GET", signal: opts.signal }, token, locale);
}

export async function listAuditArchives(
  token: string,
  locale: string,
  signal?: AbortSignal
): Promise<{ items: AuditArchiveSummary[] }> {
  return apiRequest("/v1/audit/archives", { method: "GET", signal }, token, locale);
}

export async function getAuditArchive(
  token: string,
  id: string,
  locale: string
): Promise<AuditArchiveDetail> {
  return apiRequest(`/v1/audit/archives/${id}`, { method: "GET" }, token, locale);
}

export async function archiveAuditNow(
  token: string,
  olderThanDays: number,
  locale: string
): Promise<AuditArchiveSummary> {
  return apiRequest(
    "/v1/audit/archive-now",
    { method: "POST", body: JSON.stringify({ older_than_days: olderThanDays, confirm: true }) },
    token,
    locale
  );
}

export async function updateProduct(
  token: string,
  productId: string,
  payload: {
    name?: string;
    category_name?: string;
    selling_price?: string;
    allow_decimal_qty?: boolean;
    is_active?: boolean;
  },
  locale: string
): Promise<ProductItem> {
  return apiRequest<ProductItem>(
    `/v1/products/${encodeURIComponent(productId)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
    token,
    locale
  );
}

export async function archiveProduct(
  token: string,
  productId: string,
  locale: string
): Promise<{ archived: boolean }> {
  return apiRequest<{ archived: boolean }>(
    `/v1/products/${encodeURIComponent(productId)}/archive`,
    { method: "POST", body: JSON.stringify({}) },
    token,
    locale
  );
}

// Real-Time Deep Analytics & Conflict-Free Pulse
export interface AnalyticsPulse {
  ledger_count: number;
  orders_count: number;
  latest_ts: string;
  snapshot_hash: string;
  server_time: string;
}

export interface AnalyticsSummary {
  gross_revenue: string;
  net_revenue: string;
  total_cogs: string;
  gross_profit: string;
  gross_margin_pct: string;
  avg_order_value: string;
  orders_count: number;
  units_sold: string;
  total_valuation: string;
  active_skus: number;
  in_transit_count: number;
  critical_expiry_count: number;
  low_stock_count: number;
  out_of_stock_count: number;
  open_pos_count: number;
}

export interface AnalyticsSeriesPoint {
  period: string;
  revenue: string;
  cogs: string;
  profit: string;
  orders: number;
  units: string;
}

export interface BranchMetric {
  location_id: string;
  location_code: string;
  location_name: string;
  revenue: string;
  profit: string;
  orders: number;
  avg_order_value: string;
  valuation: string;
}

export interface PaymentMetric {
  method: string;
  amount: string;
  orders: number;
  share_pct: string;
}

export interface CategoryMetric {
  category: string;
  valuation: string;
  revenue: string;
  profit: string;
  units_sold: string;
  sku_count: number;
}

export interface StockHealthFunnel {
  healthy: number;
  low_stock: number;
  out_of_stock: number;
  critical_fefo: number;
  near_fefo: number;
  in_transit: number;
}

export interface HourlyMetric {
  hour: number;
  orders: number;
  revenue: string;
}

export interface TopSKUMetric {
  sku: string;
  name: string;
  category: string;
  units_sold: string;
  revenue: string;
  profit: string;
  margin_pct: string;
  stock_on_hand: string;
}

export interface LiveEventItem {
  occurred_at: string;
  tx_type: string;
  location_code: string;
  sku: string;
  product_name: string;
  qty_delta: string;
  ref_number: string;
}

export interface DeepAnalyticsReport {
  server_time: string;
  snapshot_hash: string;
  financial_visible: boolean;
  from_date: string;
  to_date: string;
  granularity: string;
  summary: AnalyticsSummary;
  time_series: AnalyticsSeriesPoint[];
  branch_comparison: BranchMetric[];
  payment_breakdown: PaymentMetric[];
  category_performance: CategoryMetric[];
  stock_health_funnel: StockHealthFunnel;
  hourly_heatmap: HourlyMetric[];
  top_skus: TopSKUMetric[];
  recent_events: LiveEventItem[];
}

export async function getAnalyticsPulse(token: string, locale: string, signal?: AbortSignal): Promise<AnalyticsPulse> {
  return apiRequest("/v1/analytics/pulse", { method: "GET", signal }, token, locale);
}

export async function getDeepAnalytics(
  token: string,
  params: { from: string; to: string; location_id?: string; category?: string; payment_method?: string; granularity?: "day" | "week" },
  locale: string,
  signal?: AbortSignal
): Promise<DeepAnalyticsReport> {
  const qs = new URLSearchParams();
  if (params.from) qs.set("from", params.from);
  if (params.to) qs.set("to", params.to);
  if (params.location_id) qs.set("location_id", params.location_id);
  if (params.category) qs.set("category", params.category);
  if (params.payment_method) qs.set("payment_method", params.payment_method);
  if (params.granularity) qs.set("granularity", params.granularity);
  return apiRequest(`/v1/analytics/deep?${qs.toString()}`, { method: "GET", signal }, token, locale);
}




