import type { AppearancePreferences } from "@stockvera/design-tokens/wcag-guardrail";
import type {
  PosBarcodeRecord,
  PosProductRecord,
  PosRegisterRecord,
  PosShiftRecord,
  PosTaxProfileRecord,
  PosTierRecord,
  PosUomRecord,
  PushOrderPayload,
} from "./db";

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8080";
export const PRINT_BRIDGE_URL = process.env.NEXT_PUBLIC_PRINT_BRIDGE_URL ?? "http://127.0.0.1:9191";
export const POS_SESSION_KEY = "stockvera_pos_session";

export interface PosSession {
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
    pos_enabled: boolean;
    wms_enabled: boolean;
    allow_negative_stock: boolean;
  };
  preferences?: AppearancePreferences;
}

export interface LocationItem {
  id: string;
  code: string;
  name: string;
  location_type: "WAREHOUSE" | "STORE";
  is_active: boolean;
}

export interface SyncPullPayload {
  location_id: string;
  sync_seq: number;
  products: PosProductRecord[];
  uoms: PosUomRecord[];
  barcodes: PosBarcodeRecord[];
  price_tiers: PosTierRecord[];
  tax_profiles: PosTaxProfileRecord[];
  registers: PosRegisterRecord[];
  balances: Array<{ product_id: string; qty_on_hand: string; avg_cost: string }>;
  synced_at: string;
}

export interface PushOrderResult {
  order_id: string;
  receipt_number: string;
  status: string;
  grand_total: string;
  has_price_variance: boolean;
  has_stock_exception: boolean;
  idempotent_replay: boolean;
}

export interface OrderSummary {
  id: string;
  receipt_number: string;
  status: string;
  grand_total: string;
  is_offline_created: boolean;
  has_price_variance: boolean;
  has_stock_exception: boolean;
  occurred_at: string;
}

export interface QRISIntent {
  id: string;
  location_id: string;
  amount: string;
  qr_payload: string;
  status: "PENDING" | "PAID" | "EXPIRED";
  external_ref: string;
  expires_at: string;
  paid_at?: string;
}

let posInflightRefresh: Promise<string | null> | null = null;

async function refreshPosToken(): Promise<string | null> {
  if (posInflightRefresh) return posInflightRefresh;
  posInflightRefresh = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) return null;
      const fresh = (await res.json()) as PosSession;
      if (typeof window !== "undefined" && fresh.access_token) {
        localStorage.setItem(POS_SESSION_KEY, JSON.stringify(fresh));
      }
      return fresh.access_token || null;
    } catch {
      return null;
    } finally {
      posInflightRefresh = null;
    }
  })();
  return posInflightRefresh;
}

async function posRequest<T>(
  path: string,
  opts: RequestInit = {},
  token?: string,
  locale = "en",
  retried = false
): Promise<T> {
  const headers = new Headers(opts.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Accept-Language", locale);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...opts,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && !retried && token && !path.startsWith("/v1/auth/")) {
    const freshToken = await refreshPosToken();
    if (freshToken) {
      return posRequest<T>(path, opts, freshToken, locale, true);
    }
  }

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const problem = (await res.json()) as { detail?: string; title?: string };
      message = problem.detail || problem.title || message;
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function posLogin(
  payload: { tenant_code: string; email: string; password: string },
  locale: string
): Promise<PosSession> {
  return posRequest<PosSession>("/v1/auth/login", { method: "POST", body: JSON.stringify(payload) }, undefined, locale);
}

export async function posLogout(token: string, locale: string): Promise<void> {
  await posRequest("/v1/auth/logout", { method: "POST" }, token, locale);
}

export async function listLocations(token: string, locale: string): Promise<LocationItem[]> {
  const res = await posRequest<{ items: LocationItem[] }>("/v1/locations", { method: "GET" }, token, locale);
  return res.items || [];
}

export async function listRegisters(token: string, locale: string): Promise<PosRegisterRecord[]> {
  const res = await posRequest<{ items: PosRegisterRecord[] }>("/v1/pos/registers", { method: "GET" }, token, locale);
  return res.items || [];
}

export async function getActiveShift(
  token: string,
  registerId: string,
  locale: string
): Promise<PosShiftRecord | null> {
  const res = await posRequest<{ shift: PosShiftRecord | null }>(
    `/v1/pos/shifts/active?register_id=${encodeURIComponent(registerId)}`,
    { method: "GET" },
    token,
    locale
  );
  return res.shift;
}

export async function openShift(
  token: string,
  payload: { id: string; location_id: string; register_id: string; opening_cash: string },
  locale: string
): Promise<PosShiftRecord> {
  return posRequest<PosShiftRecord>("/v1/pos/shifts/open", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function closeShift(
  token: string,
  shiftId: string,
  actualCashCounted: string,
  locale: string
): Promise<PosShiftRecord> {
  return posRequest<PosShiftRecord>(
    `/v1/pos/shifts/${shiftId}/close`,
    { method: "POST", body: JSON.stringify({ actual_cash_counted: actualCashCounted }) },
    token,
    locale
  );
}

export async function pullPosSync(
  token: string,
  locationId: string,
  sinceSeq: number,
  locale: string
): Promise<SyncPullPayload> {
  return posRequest<SyncPullPayload>(
    `/v1/pos/sync/pull?location_id=${encodeURIComponent(locationId)}&since_seq=${sinceSeq}`,
    { method: "GET" },
    token,
    locale
  );
}

export async function pushPosOrders(
  token: string,
  orders: PushOrderPayload[],
  locale: string
): Promise<PushOrderResult[]> {
  const res = await posRequest<{ results: PushOrderResult[] }>(
    "/v1/pos/sync/push",
    { method: "POST", body: JSON.stringify({ orders }) },
    token,
    locale
  );
  return res.results || [];
}

export async function listPosOrders(token: string, locale: string): Promise<OrderSummary[]> {
  const res = await posRequest<{ items: OrderSummary[] }>("/v1/pos/orders", { method: "GET" }, token, locale);
  return res.items || [];
}

export async function setSupervisorPIN(token: string, pin: string, locale: string): Promise<void> {
  await posRequest("/v1/pos/supervisor-pin", { method: "PUT", body: JSON.stringify({ pin }) }, token, locale);
}

export async function returnPosOrder(
  token: string,
  orderId: string,
  payload: {
    supervisor_email: string;
    supervisor_pin: string;
    restock_condition: "RESTOCKABLE" | "DAMAGED";
    reason: string;
  },
  locale: string
): Promise<void> {
  await posRequest(`/v1/pos/orders/${orderId}/return`, { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function createQRISIntent(
  token: string,
  payload: { location_id: string; amount: string },
  locale: string
): Promise<QRISIntent> {
  return posRequest<QRISIntent>("/v1/pos/qris/create", { method: "POST", body: JSON.stringify(payload) }, token, locale);
}

export async function simulateQRISPaid(token: string, intentId: string, locale: string): Promise<QRISIntent> {
  return posRequest<QRISIntent>(`/v1/pos/qris/${intentId}/simulate-paid`, { method: "POST", body: "{}" }, token, locale);
}

/**
 * Connects to /v1/pos/qris/{id}/events using authenticated fetch streaming because
 * browser EventSource cannot attach custom Authorization Bearer headers.
 */
export async function subscribeQRISStream(
  token: string,
  intentId: string,
  onEvent: (event: string, data: string) => void,
  signal: AbortSignal
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/v1/pos/qris/${intentId}/events`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "text/event-stream",
    },
    signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`QRIS stream error: HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const frame = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      let eventName = "message";
      let dataLine = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLine += line.slice(5).trim();
        }
      }
      onEvent(eventName, dataLine);
      sepIdx = buffer.indexOf("\n\n");
    }
  }
}

export async function printViaLocalBridge(rawBase64: string, targetAddr = ""): Promise<{ status: string; mode: string; bytes: number }> {
  const res = await fetch(`${PRINT_BRIDGE_URL}/print`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw_base64: rawBase64, target_addr: targetAddr }),
  });
  if (!res.ok) {
    throw new Error(`Print bridge HTTP ${res.status}`);
  }
  return (await res.json()) as { status: string; mode: string; bytes: number };
}
