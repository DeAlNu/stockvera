export type LocaleLike = "en" | "id";

const CATEGORY_MAP_ID: Record<string, string> = {
  Staples: "Sembako & Pokok",
  Groceries: "Bahan Masak",
  Beverages: "Minuman",
  Dairy: "Susu & Olahan",
  Snacks: "Makanan Ringan",
  Household: "Rumah Tangga",
  "Personal Care": "Perawatan Diri",
  "Fresh & Bakery": "Segar & Roti",
};

const MOVEMENT_MAP_ID: Record<string, string> = {
  GRN_IN: "Penerimaan (GRN)",
  POS_SALE: "Penjualan POS",
  POS_RETURN: "Retur POS",
  TRANSFER_OUT: "Mutasi Keluar",
  TRANSFER_IN: "Mutasi Masuk",
  TRANSFER_LOSS: "Selisih Kirim",
  OPNAME_ADJ: "Opname Stok",
  MANUAL_ADJ: "Penyesuaian Manual",
};

const PAYMENT_MAP_ID: Record<string, string> = {
  CASH: "Tunai",
  QRIS_DYNAMIC: "QRIS Dinamis",
  QRIS_STATIC: "QRIS Statis",
  CARD_EDC: "Kartu / EDC",
};

export function localizeCategory(raw: string, locale: LocaleLike): string {
  if (locale !== "id") return raw;
  return CATEGORY_MAP_ID[raw] || raw;
}

export function localizeMovementType(raw: string, locale: LocaleLike): string {
  if (locale !== "id") return raw;
  return MOVEMENT_MAP_ID[raw] || raw;
}

export function localizePaymentMethod(raw: string, locale: LocaleLike): string {
  if (locale !== "id") return raw;
  return PAYMENT_MAP_ID[raw] || raw;
}
