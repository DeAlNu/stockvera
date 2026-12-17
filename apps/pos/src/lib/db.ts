import Dexie, { type Table } from "dexie";

export interface PosProductRecord {
  id: string;
  sku: string;
  name: string;
  category_name: string;
  base_uom_code: string;
  tax_profile_id: string;
  tax_code: string;
  sync_seq: number;
}

export interface PosUomRecord {
  id: string;
  product_id: string;
  uom_code: string;
  uom_name: string;
  conversion_to_base: string;
  is_base_uom: boolean;
  base_selling_price: string;
  sync_seq: number;
}

export interface PosBarcodeRecord {
  id: string;
  product_uom_id: string;
  barcode: string;
  is_primary: boolean;
}

export interface PosTierRecord {
  id: string;
  product_uom_id: string;
  customer_group_code?: string | null;
  min_qty: string;
  unit_price: string;
}

export interface PosTaxProfileRecord {
  id: string;
  code: string;
  name: string;
  statutory_rate: string;
  dpp_factor: string;
  effective_rate: string;
  is_inclusive: boolean;
}

export interface PosRegisterRecord {
  id: string;
  location_id: string;
  code: string;
  name: string;
  is_active: boolean;
}

export interface PosBalanceRecord {
  key: string; // `${location_id}:${product_id}`
  location_id: string;
  product_id: string;
  qty_on_hand: string;
  avg_cost: string;
}

export interface PosShiftRecord {
  id: string;
  location_id: string;
  register_id: string;
  cashier_id: string;
  status: "OPEN" | "CLOSED";
  opening_cash: string;
  expected_cash: string;
  actual_cash_counted?: string | null;
  cash_variance?: string | null;
  opened_at: string;
  closed_at?: string | null;
}

export interface PosMetaRecord {
  key: string;
  value: unknown;
}

export interface CartItemSnapshot {
  product_id: string;
  sku: string;
  name: string;
  product_uom_id: string;
  uom_code: string;
  qty_uom: string;
  unit_price: string;
  tax_profile_id: string;
}

export interface HeldCartRecord {
  id: string;
  label: string;
  held_at: string;
  items: CartItemSnapshot[];
}

export interface PushOrderPayload {
  id: string;
  location_id: string;
  register_id: string;
  shift_id: string;
  receipt_number: string;
  customer_group: string;
  is_offline_created: boolean;
  occurred_at: string;
  items: Array<{
    product_id: string;
    product_uom_id: string;
    qty_uom: string;
    unit_price: string;
  }>;
  payments: Array<{
    method: "CASH" | "CARD_EDC" | "QRIS_STATIC" | "QRIS_DYNAMIC";
    amount: string;
    tendered_amount: string;
    change_amount: string;
    external_ref: string;
  }>;
}

export interface OfflineOrderQueueRecord {
  id: string;
  status: "PENDING" | "SYNCING" | "FAILED";
  created_at: string;
  last_error?: string;
  payload: PushOrderPayload;
  subtotal: string;
  tax_amount: string;
  grand_total: string;
  summary_items: CartItemSnapshot[];
}

class StockveraPosDB extends Dexie {
  products!: Table<PosProductRecord, string>;
  uoms!: Table<PosUomRecord, string>;
  barcodes!: Table<PosBarcodeRecord, string>;
  priceTiers!: Table<PosTierRecord, string>;
  taxProfiles!: Table<PosTaxProfileRecord, string>;
  registers!: Table<PosRegisterRecord, string>;
  balances!: Table<PosBalanceRecord, string>;
  meta!: Table<PosMetaRecord, string>;
  heldCarts!: Table<HeldCartRecord, string>;
  offlineQueue!: Table<OfflineOrderQueueRecord, string>;

  constructor() {
    super("stockvera_pos_db");
    this.version(1).stores({
      products: "id, sku, name, category_name, sync_seq",
      uoms: "id, product_id, uom_code",
      barcodes: "id, product_uom_id, barcode",
      priceTiers: "id, product_uom_id, customer_group_code",
      taxProfiles: "id, code",
      registers: "id, location_id, code",
      balances: "key, location_id, product_id",
      meta: "key",
      heldCarts: "id, held_at",
      offlineQueue: "id, status, created_at",
    });
  }
}

let dbInstance: StockveraPosDB | null = null;

export function getPosDB(): StockveraPosDB {
  if (!dbInstance) {
    dbInstance = new StockveraPosDB();
  }
  return dbInstance;
}

/**
 * Generates an RFC 9562 time-ordered UUIDv7 in pure browser Web Crypto.
 */
export function generateUUIDv7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 0xffn);
  bytes[1] = Number((now >> 32n) & 0xffn);
  bytes[2] = Number((now >> 24n) & 0xffn);
  bytes[3] = Number((now >> 16n) & 0xffn);
  bytes[4] = Number((now >> 8n) & 0xffn);
  bytes[5] = Number(now & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[7] = (bytes[7] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Integer BigInt decimal helpers (zero IEEE-754 float drift on money or qty).
export function parseDecimalScaled(raw: string | number | undefined, scale: number): bigint {
  const str = String(raw ?? "0").trim();
  if (!str) return 0n;
  const neg = str.startsWith("-");
  const clean = neg ? str.slice(1) : str;
  const [wholeRaw, fracRaw = ""] = clean.split(".");
  const whole = wholeRaw.replace(/\D/g, "") || "0";
  const fracPadded = fracRaw.replace(/\D/g, "").padEnd(scale, "0").slice(0, scale);
  const scaled = BigInt(whole) * 10n ** BigInt(scale) + BigInt(fracPadded || "0");
  return neg ? -scaled : scaled;
}

export function formatScaled(value: bigint, scale: number): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const factor = 10n ** BigInt(scale);
  const whole = abs / factor;
  const frac = (abs % factor).toString().padStart(scale, "0");
  const out = scale === 0 ? whole.toString() : `${whole}.${frac}`;
  return neg ? `-${out}` : out;
}

export function roundDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) return 0n;
  const half = denominator / 2n;
  if (numerator >= 0n) {
    return (numerator + half) / denominator;
  }
  return -((-numerator + half) / denominator);
}

export function formatCurrency(raw: string | number, currencyCode = "IDR"): string {
  const cents = parseDecimalScaled(raw, 2);
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = abs / 100n;
  const frac = Number(abs % 100n);
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const prefix = currencyCode === "IDR" ? "Rp" : `${currencyCode} `;
  const sign = neg ? "-" : "";
  if (currencyCode === "IDR" && frac === 0) {
    return `${sign}${prefix}${grouped}`;
  }
  return `${sign}${prefix}${grouped}.${frac.toString().padStart(2, "0")}`;
}

export function resolveLocalUnitPrice(
  uom: PosUomRecord,
  tiers: PosTierRecord[],
  qtyUomStr: string,
  customerGroup = "RETAIL"
): string {
  const qtyScaled = parseDecimalScaled(qtyUomStr, 4);
  const matching = tiers
    .filter((t) => {
      if (t.product_uom_id !== uom.id) return false;
      const minScaled = parseDecimalScaled(t.min_qty, 4);
      if (qtyScaled < minScaled) return false;
      return !t.customer_group_code || t.customer_group_code === customerGroup;
    })
    .sort((a, b) => {
      const aSpec = a.customer_group_code === customerGroup ? 1 : 0;
      const bSpec = b.customer_group_code === customerGroup ? 1 : 0;
      if (aSpec !== bSpec) return bSpec - aSpec;
      const aMin = parseDecimalScaled(a.min_qty, 4);
      const bMin = parseDecimalScaled(b.min_qty, 4);
      return aMin > bMin ? -1 : aMin < bMin ? 1 : 0;
    });

  return matching.length > 0 ? matching[0].unit_price : uom.base_selling_price;
}

export function calculateLocalLineTax(
  lineAmountStr: string,
  taxProfile?: PosTaxProfileRecord
): { base: string; tax: string; total: string } {
  const amtCents = parseDecimalScaled(lineAmountStr, 2);
  if (amtCents <= 0n || !taxProfile) {
    const zero = formatScaled(0n, 2);
    const val = formatScaled(amtCents, 2);
    return { base: val, tax: zero, total: val };
  }
  const effRateScaled = parseDecimalScaled(taxProfile.effective_rate, 6);
  if (effRateScaled <= 0n) {
    const zero = formatScaled(0n, 2);
    const val = formatScaled(amtCents, 2);
    return { base: val, tax: zero, total: val };
  }
  if (taxProfile.is_inclusive) {
    const denom = 1_000_000n + effRateScaled;
    const baseCents = roundDivBigInt(amtCents * 1_000_000n, denom);
    const taxCents = amtCents - baseCents;
    return {
      base: formatScaled(baseCents, 2),
      tax: formatScaled(taxCents, 2),
      total: formatScaled(amtCents, 2),
    };
  }
  const dppFactorScaled = parseDecimalScaled(taxProfile.dpp_factor, 6);
  const statRateScaled = parseDecimalScaled(taxProfile.statutory_rate, 6);
  const dppCents = roundDivBigInt(amtCents * dppFactorScaled, 1_000_000n);
  const taxCents = roundDivBigInt(dppCents * statRateScaled, 1_000_000n);
  const totalCents = amtCents + taxCents;
  return {
    base: formatScaled(amtCents, 2),
    tax: formatScaled(taxCents, 2),
    total: formatScaled(totalCents, 2),
  };
}
