// Stockvera Spatial Glass Exploration Studio (Zero External Dependencies)
const THEME_DNA = {
  pearl: {
    en: "Pearl canvas (#ECEFF5), concentric squircle 24->16, frosted floating bar + solid cards",
    id: "Kanvas pearl (#ECEFF5), sudut squircle 24->16, bar kaca melayang + kartu solid",
  },
  ceramic: {
    en: "Warm porcelain (#F3F1EC), eye-comfort shift mode, deep cobalt #1E40AF accents",
    id: "Porcelain hangat (#F3F1EC), nyaman untuk shift 8-10 jam, aksen cobalt #1E40AF",
  },
  arctic: {
    en: "Glacier ice (#EAF1F2), deep ocean teal #0F766E primary, crisp logistics precision",
    id: "Es glacier (#EAF1F2), aksen ocean teal #0F766E, presisi tinggi untuk gudang",
  },
  smoked: {
    en: "Night-shift smoked glass (#0B101B), specular 1px rim, high-contrast solid slate cards",
    id: "Kaca gelap shift malam (#0B101B), pantulan tepi 1px, kartu solid kontras tinggi",
  },
};

const I18N = {
  en: {
    studioLabel: "Spatial Glass Studio:",
    navPos: "POS Cashier",
    navWms: "WMS Stock Ledger",
    navMobile: "Mobile PDA (390px)",
    navPlans: "Plans & Billing",
    outletSub: "Jakarta Store A | Reg #01 | Shift #04",
    onlineLabel: "ONLINE | SYNCED",
    offlineLabel: "OFFLINE | QUEUED:",
    reconnectBtn: "Reconnect & Sync",
    offlineBanner:
      "OFFLINE MODE ACTIVE: Orders are saved to local IndexedDB queue. Cash, Card EDC, and Static QRIS remain active; Dynamic QRIS is disabled offline.",
    searchPlaceholder: "Scan barcode or search SKU / product name...",
    clearBtn: "Clear",
    catAll: "All Items",
    catGroceries: "Groceries",
    catBeverages: "Beverages",
    catWholesale: "Wholesale Dus",
    catHousehold: "Household",
    scSearch: "Search",
    scUnit: "Switch Unit",
    scHold: "Hold Cart",
    scPay: "Checkout",
    scClose: "Close Modal",
    orderPrefix: "Order #",
    customerMeta: "Walk-in Customer | Store A",
    holdBtn: "Hold",
    heldBtn: "Held",
    stockLbl: "Stock:",
    lowLbl: "Low:",
    noMatchTitle: "No matching SKU found",
    noMatchSub: "No products match this query in the selected category.",
    emptyCartTitle: "Cart is empty",
    emptyCartSub: "Click any SKU card or scan a barcode to start checkout.",
    deductsLbl: "Deducts",
    wholesaleLbl: "WHOLESALE",
    subtotal: "Subtotal",
    savings: "Wholesale Tier Savings",
    vat: "Included VAT / PPN (11% eff. PMK 131)",
    totalDue: "TOTAL DUE",
    clearCart: "Clear Cart",
    payNow: "Pay Now",
    wmsTitle: "Stock Ledger & Multi-Location Balance",
    wmsSub:
      "Immutable append-only stock ledger with Moving Weighted Average Cost (WAC) across Central Warehouse and Store A.",
    exportCsv: "Export CSV",
    postGrn: "+ Post Goods Receipt (GRN)",
    kpiVal: "MNY-1L Inventory Valuation (WAC)",
    kpiSync: "Offline Queue Pending",
    kpiLow: "Low Stock Alert",
    mobTitle: "Mobile Warehouse PDA (390px Reflow)",
    mobSub:
      "Single-column touch-first workflows (>= 48px targets) for floor stocktake and receiving.",
    plansTitle: "Modular Plans: Free Forever, 14-Day Trial & Paid",
    plansSub:
      "Start with a 14-day Unified Business trial (no card required), then keep Starter Free or pick WMS/POS modules.",
  },
  id: {
    studioLabel: "Studio Spatial Glass:",
    navPos: "Kasir (POS)",
    navWms: "Kartu Stok (WMS)",
    navMobile: "PDA Gudang (390px)",
    navPlans: "Paket & Harga",
    outletSub: "Toko Jakarta A | Kasir #01 | Shift #04",
    onlineLabel: "ONLINE | SINKRON",
    offlineLabel: "OFFLINE | ANTREAN:",
    reconnectBtn: "Sambung & Sinkronkan",
    offlineBanner:
      "MODE OFFLINE AKTIF: Transaksi disimpan ke antrean IndexedDB lokal. Tunai, EDC, dan Static QRIS tetap aktif; Dynamic QRIS nonaktif saat offline.",
    searchPlaceholder: "Scan barcode atau cari SKU / nama produk...",
    clearBtn: "Hapus",
    catAll: "Semua Produk",
    catGroceries: "Sembako",
    catBeverages: "Minuman",
    catWholesale: "Grosir Dus",
    catHousehold: "Rumah Tangga",
    scSearch: "Cari",
    scUnit: "Ganti Satuan",
    scHold: "Tahan",
    scPay: "Bayar",
    scClose: "Tutup",
    orderPrefix: "Pesanan #",
    customerMeta: "Pelanggan Umum | Toko A",
    holdBtn: "Tahan",
    heldBtn: "Ditahan",
    stockLbl: "Stok:",
    lowLbl: "Menipis:",
    noMatchTitle: "SKU tidak ditemukan",
    noMatchSub: "Tidak ada produk yang cocok pada kategori ini.",
    emptyCartTitle: "Keranjang kosong",
    emptyCartSub: "Klik kartu SKU atau scan barcode untuk mulai transaksi.",
    deductsLbl: "Potong",
    wholesaleLbl: "GROSIR",
    subtotal: "Subtotal",
    savings: "Hemat Harga Grosir",
    vat: "Termasuk PPN (11% efektif PMK 131)",
    totalDue: "TOTAL BAYAR",
    clearCart: "Kosongkan",
    payNow: "Bayar Sekarang",
    wmsTitle: "Kartu Stok & Saldo Multi-Lokasi",
    wmsSub:
      "Buku besar stok append-only dengan Moving Weighted Average Cost (WAC) lintas Gudang Pusat dan Toko A.",
    exportCsv: "Ekspor CSV",
    postGrn: "+ Terima Barang (GRN)",
    kpiVal: "Valuasi Stok MNY-1L (WAC)",
    kpiSync: "Antrean Sync Offline",
    kpiLow: "Peringatan Stok Minimum",
    mobTitle: "PDA Gudang Mobile (Reflow 390px)",
    mobSub:
      "Alur satu kolom dengan tombol sentuh >= 48px untuk hitung fisik opname dan penerimaan barang.",
    plansTitle: "Paket Modular: Gratis Selamanya, Trial 14 Hari & Berbayar",
    plansSub:
      "Mulai dengan uji coba Unified Business 14 hari tanpa kartu kredit, lalu lanjutkan Starter Gratis atau pilih modul WMS/POS.",
  },
};

const CAT_COLORS = {
  groceries: "#1D4ED8",
  beverages: "#047857",
  wholesale: "#C2410C",
  household: "#6D28D9",
};

function productSvg(kind, color) {
  const svgs = {
    oil: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="8" y="3" width="8" height="3" rx="1" fill="${color}"/><path d="M7 9C7 7.9 7.9 7 9 7H15C16.1 7 17 7.9 17 9V19C17 20.1 16.1 21 15 21H9C7.9 21 7 20.1 7 19V9Z" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.8"/><rect x="9.5" y="11" width="5" height="5" rx="1" fill="${color}"/></svg>`,
    box: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M3 7L12 3L21 7V17L12 21L3 17V7Z" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.8"/><path d="M3 7L12 11L21 7M12 11V21" stroke="${color}" stroke-width="1.8"/></svg>`,
    bag: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M6 7H18L19.5 20H4.5L6 7Z" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.8"/><path d="M9 7V5.5C9 4.1 10.3 3 12 3C13.7 3 15 4.1 15 5.5V7" stroke="${color}" stroke-width="1.8"/></svg>`,
    bottle: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="9.5" y="2.5" width="5" height="2.5" rx="0.8" fill="${color}"/><path d="M8 9L9.5 6H14.5L16 9V19.5C16 20.6 15.1 21.5 14 21.5H10C8.9 21.5 8 20.6 8 19.5V9Z" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.8"/></svg>`,
  };
  return svgs[kind] || svgs.box;
}

const state = {
  theme: "pearl",
  shell: "pill",
  radius: "squircle",
  density: "grid",
  material: "glass",
  font: "jakarta",
  locale: "en",
  view: "pos",
  isOffline: false,
  search: "",
  category: "all",
  orderSeq: 412,
  paymentMethod: "CASH",
  ledgerFilter: "ALL",
  wmsUiState: "live",
  pdaBlind: true,
  pdaUnit: "PCS",
  pdaCount: 18,
  grnScanned: 6,
  grnTotal: 10,
  billingCurrency: "USD",
  billingCycle: "MONTHLY",
  whStockMny: 156,
  wacMny: 10333.33,
  products: [
    {
      id: "p1", sku: "MNY-1L", barcode: "8991002100017", name: "Cooking Oil 1L",
      category: "groceries", icon: "oil", stockBase: 19, minStock: 8,
      baseUom: "PCS", altUom: "DUS", altConv: 12,
      priceBase: 14000, tierMinQty: 6, tierPrice: 13500, priceAlt: 160000,
    },
    {
      id: "p2", sku: "IND-GRG", barcode: "8998866200011", name: "Instant Noodles",
      category: "wholesale", icon: "box", stockBase: 480, minStock: 80,
      baseUom: "PCS", altUom: "DUS", altConv: 40,
      priceBase: 3100, tierMinQty: 10, tierPrice: 2950, priceAlt: 112000,
    },
    {
      id: "p3", sku: "GUL-1KG", barcode: "8992702000022", name: "White Sugar 1kg",
      category: "groceries", icon: "bag", stockBase: 45, minStock: 10,
      baseUom: "PCS", altUom: "SAK", altConv: 20,
      priceBase: 16500, tierMinQty: 5, tierPrice: 16000, priceAlt: 315000,
    },
    {
      id: "p4", sku: "AIR-600", barcode: "8991234000600", name: "Mineral Water 600ml",
      category: "beverages", icon: "bottle", stockBase: 144, minStock: 24,
      baseUom: "PCS", altUom: "DUS", altConv: 24,
      priceBase: 3500, tierMinQty: 24, tierPrice: 3000, priceAlt: 68000,
    },
    {
      id: "p5", sku: "SUS-UHT1", barcode: "8992753000105", name: "UHT Full Cream 1L",
      category: "beverages", icon: "box", stockBase: 28, minStock: 12,
      baseUom: "PCS", altUom: "DUS", altConv: 12,
      priceBase: 19500, tierMinQty: 6, tierPrice: 18500, priceAlt: 218000,
    },
    {
      id: "p6", sku: "KOP-200", barcode: "8997701200200", name: "Roast Coffee 200g",
      category: "beverages", icon: "bag", stockBase: 4, minStock: 10,
      baseUom: "PCS", altUom: "PACK", altConv: 6,
      priceBase: 22000, tierMinQty: 6, tierPrice: 20500, priceAlt: 122000,
    },
    {
      id: "p7", sku: "SAB-750", barcode: "8999999000750", name: "Dish Liquid 750ml",
      category: "household", icon: "oil", stockBase: 31, minStock: 10,
      baseUom: "PCS", altUom: "DUS", altConv: 12,
      priceBase: 15000, tierMinQty: 6, tierPrice: 14200, priceAlt: 168000,
    },
    {
      id: "p8", sku: "BRS-5KG", barcode: "8995501005001", name: "Premium Rice 5kg",
      category: "wholesale", icon: "bag", stockBase: 18, minStock: 5,
      baseUom: "SAK", altUom: "PALLET", altConv: 10,
      priceBase: 74500, tierMinQty: 4, tierPrice: 72500, priceAlt: 715000,
    },
  ],
  cart: [
    { productId: "p1", unitMode: "BASE", qty: 6 },
    { productId: "p2", unitMode: "ALT", qty: 1 },
    { productId: "p3", unitMode: "BASE", qty: 2 },
  ],
  heldCarts: [
    {
      id: "HOLD-01",
      label: "Customer #01 (2 items)",
      items: [{ productId: "p8", unitMode: "BASE", qty: 1 }, { productId: "p4", unitMode: "ALT", qty: 1 }],
    },
  ],
  offlineQueue: [],
  ledger: [
    { ref: "OPN-TKA-001", type: "OPNAME_ADJ", sku: "MNY-1L", loc: "Jakarta Store A", docQty: "-2 PCS", delta: -2, bal: 18, cost: 10333.33, ts: "17 Dec 10:15" },
    { ref: "RET-TKA-014", type: "POS_RETURN", sku: "MNY-1L", loc: "Jakarta Store A", docQty: "+1 PCS", delta: 1, bal: 20, cost: 10333.33, ts: "17 Dec 09:40" },
    { ref: "POS-TKA-0411", type: "POS_SALE", sku: "MNY-1L", loc: "Jakarta Store A", docQty: "-5 PCS", delta: -5, bal: 19, cost: 10333.33, ts: "17 Dec 09:12" },
    { ref: "TRF-WH1-029", type: "TRANSFER_IN", sku: "MNY-1L", loc: "Jakarta Store A", docQty: "+2 DUS", delta: 24, bal: 24, cost: 10333.33, ts: "16 Dec 16:30" },
    { ref: "TRF-WH1-029", type: "TRANSFER_OUT", sku: "MNY-1L", loc: "Central Warehouse", docQty: "-2 DUS", delta: -24, bal: 156, cost: 10333.33, ts: "16 Dec 14:05" },
    { ref: "GRN-2026-084", type: "GRN_IN", sku: "MNY-1L", loc: "Central Warehouse", docQty: "+5 DUS", delta: 60, bal: 180, cost: 11000.00, ts: "15 Dec 11:20" },
    { ref: "GRN-2026-079", type: "GRN_IN", sku: "MNY-1L", loc: "Central Warehouse", docQty: "+10 DUS", delta: 120, bal: 120, cost: 10000.00, ts: "14 Dec 09:00" },
  ],
};

function fmtIDR(n) {
  return "Rp" + Math.round(n).toLocaleString("en-US");
}

function showToast(msg) {
  const el = document.getElementById("app-toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2800);
}

function getLinePricing(item) {
  const prod = state.products.find((p) => p.id === item.productId);
  const isAlt = item.unitMode === "ALT";
  const uomName = isAlt ? prod.altUom : prod.baseUom;
  const conv = isAlt ? prod.altConv : 1;
  const baseDeduction = item.qty * conv;

  let unitPrice = isAlt ? prod.priceAlt : prod.priceBase;
  let regularUnitPrice = unitPrice;
  let tierApplied = false;

  if (!isAlt && item.qty >= prod.tierMinQty) {
    unitPrice = prod.tierPrice;
    tierApplied = true;
  }

  return {
    prod,
    uomName,
    conv,
    baseDeduction,
    unitPrice,
    lineTotal: unitPrice * item.qty,
    savings: (regularUnitPrice - unitPrice) * item.qty,
    tierApplied,
  };
}

function getCartTotals() {
  let total = 0;
  let savings = 0;
  let baseUnits = 0;
  for (const item of state.cart) {
    const p = getLinePricing(item);
    total += p.lineTotal;
    savings += p.savings;
    baseUnits += p.baseDeduction;
  }
  const dpp = Math.round(total / 1.11);
  const vat = total - dpp;
  return { total, savings, baseUnits, vat };
}

function applyTheme(theme) {
  const safeTheme = THEME_DNA[theme] ? theme : "pearl";
  state.theme = safeTheme;
  document.documentElement.setAttribute("data-theme", safeTheme);
  document.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.setTheme === safeTheme);
  });
  document.getElementById("theme-dna-text").textContent = THEME_DNA[safeTheme][state.locale];
}

function applyStudioAttr(attrName, value, selector, dataKey) {
  state[attrName] = value;
  document.documentElement.setAttribute(`data-${attrName}`, value);
  document.querySelectorAll(selector).forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset[dataKey] === value);
  });
}

function applyLocale() {
  const t = I18N[state.locale];
  document.documentElement.lang = state.locale;
  document.getElementById("studio-label").textContent = t.studioLabel;
  document.getElementById("theme-dna-text").textContent = THEME_DNA[state.theme][state.locale];
  document.getElementById("nav-pos").textContent = t.navPos;
  document.getElementById("nav-wms").textContent = t.navWms;
  document.getElementById("nav-mobile").textContent = t.navMobile;
  document.getElementById("nav-plans").textContent = t.navPlans;
  document.getElementById("outlet-subtitle").textContent = t.outletSub;
  document.getElementById("offline-banner-text").textContent = t.offlineBanner;
  document.getElementById("btn-sync-now").textContent = t.reconnectBtn;
  document.getElementById("btn-banner-sync").textContent = t.reconnectBtn;
  document.getElementById("pos-search-input").placeholder = t.searchPlaceholder;
  document.getElementById("btn-clear-search").textContent = t.clearBtn;
  document.getElementById("cat-all").textContent = t.catAll;
  document.getElementById("cat-groceries").textContent = t.catGroceries;
  document.getElementById("cat-beverages").textContent = t.catBeverages;
  document.getElementById("cat-wholesale").textContent = t.catWholesale;
  document.getElementById("cat-household").textContent = t.catHousehold;
  document.getElementById("cart-customer-label").textContent = t.customerMeta;
  document.getElementById("lbl-hold-cart").textContent = t.holdBtn;
  document.getElementById("lbl-held-carts").textContent = t.heldBtn;
  document.getElementById("lbl-subtotal").textContent = t.subtotal;
  document.getElementById("lbl-savings").textContent = t.savings;
  document.getElementById("lbl-vat").textContent = t.vat;
  document.getElementById("lbl-total-due").textContent = t.totalDue;
  document.getElementById("btn-clear-cart").textContent = t.clearCart;
  document.getElementById("lbl-pay-now").textContent = t.payNow;
  document.getElementById("wms-title").textContent = t.wmsTitle;
  document.getElementById("wms-subtitle").textContent = t.wmsSub;
  document.getElementById("btn-export-csv").textContent = t.exportCsv;
  document.getElementById("btn-open-grn").textContent = t.postGrn;
  document.getElementById("kpi-val-lbl").textContent = t.kpiVal;
  document.getElementById("kpi-sync-lbl").textContent = t.kpiSync;
  document.getElementById("kpi-low-lbl").textContent = t.kpiLow;
  document.getElementById("mob-title").textContent = t.mobTitle;
  document.getElementById("mob-subtitle").textContent = t.mobSub;
  document.getElementById("plans-title").textContent = t.plansTitle;
  document.getElementById("plans-subtitle").textContent = t.plansSub;

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.dataset.i18n;
    if (t[k]) el.textContent = t[k];
  });
  renderProducts();
  renderCart();
}

function renderNetworkStatus() {
  const t = I18N[state.locale];
  const pill = document.getElementById("btn-toggle-network");
  const lbl = document.getElementById("network-status-label");
  const banner = document.getElementById("offline-banner");
  const syncBtn = document.getElementById("btn-sync-now");

  if (state.isOffline) {
    pill.className = "status-pill is-offline";
    pill.setAttribute("aria-pressed", "true");
    lbl.textContent = `${t.offlineLabel} ${state.offlineQueue.length}`;
    banner.classList.remove("hidden");
    syncBtn.classList.remove("hidden");
  } else {
    pill.className = "status-pill is-online";
    pill.setAttribute("aria-pressed", "false");
    lbl.textContent = `${t.onlineLabel} ${state.offlineQueue.length}`;
    banner.classList.add("hidden");
    syncBtn.classList.toggle("hidden", state.offlineQueue.length === 0);
  }
  document.getElementById("kpi-pending-sync").textContent = String(state.offlineQueue.length);
  document.getElementById("kpi-sync-sub").textContent = state.offlineQueue.length
    ? `${state.offlineQueue.length} local order(s) waiting for push`
    : "All POS shifts reconciled";
}

function renderProducts() {
  const t = I18N[state.locale];
  const grid = document.getElementById("pos-product-grid");
  const q = state.search.trim().toLowerCase();
  const filtered = state.products.filter((p) => {
    const catOk = state.category === "all" || p.category === state.category;
    const qOk = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q);
    return catOk && qOk;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="panel state-box" style="grid-column:1/-1">
      <strong>${t.noMatchTitle}</strong>
      <span class="muted-sm">${t.noMatchSub}</span>
    </div>`;
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const catColor = CAT_COLORS[p.category] || "#1D4ED8";
      const isLow = p.stockBase <= p.minStock;
      return `<button type="button" class="sku-card" data-add-sku="${p.id}">
        <span class="sku-cat-strip" style="background:${catColor}" aria-hidden="true"></span>
        <div class="sku-top">
          <span class="sku-icon-box" aria-hidden="true">${productSvg(p.icon, catColor)}</span>
          <span class="sku-code">${p.sku}</span>
        </div>
        <div class="sku-title">${p.name}</div>
        <div class="sku-stock ${isLow ? "is-low" : ""}">
          ${isLow ? `${t.lowLbl} ${p.stockBase} ${p.baseUom}` : `${t.stockLbl} ${p.stockBase} ${p.baseUom}`}
        </div>
        <div class="sku-bottom">
          <span class="sku-price tabular">${fmtIDR(p.priceBase)}</span>
          <span class="sku-tier-hint">>=${p.tierMinQty}: ${fmtIDR(p.tierPrice)}</span>
        </div>
      </button>`;
    })
    .join("");
}

function renderCart() {
  const t = I18N[state.locale];
  const list = document.getElementById("cart-items-list");
  document.getElementById("cart-order-number").textContent = `${t.orderPrefix}POS-TKA-0${state.orderSeq}`;
  document.getElementById("held-count").textContent = String(state.heldCarts.length);

  if (state.cart.length === 0) {
    list.innerHTML = `<div class="state-box">
      <strong>${t.emptyCartTitle}</strong>
      <span class="muted-sm">${t.emptyCartSub}</span>
    </div>`;
  } else {
    list.innerHTML = state.cart
      .map((item, idx) => {
        const p = getLinePricing(item);
        return `<div class="cart-row">
          <div class="cart-row-top">
            <div>
              <strong>${p.prod.name}</strong>
              <div class="muted-sm tabular">${fmtIDR(p.unitPrice)} / ${p.uomName} (${t.deductsLbl} ${p.baseDeduction} ${p.prod.baseUom})</div>
            </div>
            <strong class="tabular">${fmtIDR(p.lineTotal)}</strong>
          </div>
          <div class="cart-row-controls">
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <button type="button" class="btn btn-outline btn-sm" data-switch-uom="${idx}">
                ${p.uomName} (${p.prod.altUom}/${p.prod.baseUom})
              </button>
              ${p.tierApplied ? `<span class="badge is-emerald">${t.wholesaleLbl} >= ${p.prod.tierMinQty}</span>` : ""}
            </div>
            <div class="stepper">
              <button type="button" class="btn btn-outline btn-sm" data-qty-delta="${idx}:-1" aria-label="Decrease quantity">-</button>
              <span class="tabular" style="min-width:24px;text-align:center;font-weight:700">${item.qty}</span>
              <button type="button" class="btn btn-outline btn-sm" data-qty-delta="${idx}:1" aria-label="Increase quantity">+</button>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  const tot = getCartTotals();
  document.getElementById("val-subtotal").textContent = fmtIDR(tot.total);
  document.getElementById("val-savings").textContent = tot.savings > 0 ? `-${fmtIDR(tot.savings)}` : "Rp0";
  document.getElementById("val-vat").textContent = fmtIDR(tot.vat);
  document.getElementById("val-grand-total").textContent = fmtIDR(tot.total);
  document.getElementById("btn-pay-now").disabled = state.cart.length === 0;
}

function renderWMS() {
  const mny = state.products.find((p) => p.id === "p1");
  const totalBase = state.whStockMny + mny.stockBase;
  const val = totalBase * state.wacMny;
  const whPct = totalBase > 0 ? Math.round((state.whStockMny / totalBase) * 100) : 0;

  document.getElementById("kpi-valuation").textContent = fmtIDR(val);
  document.getElementById("kpi-wac-detail").textContent = `${totalBase} Base PCS total | WAC ${fmtIDR(state.wacMny)} / PCS`;
  document.getElementById("alloc-wh-bar").style.width = `${whPct}%`;
  document.getElementById("alloc-store-bar").style.width = `${100 - whPct}%`;
  document.getElementById("alloc-wh-qty").textContent = `${state.whStockMny} PCS`;
  document.getElementById("alloc-store-qty").textContent = `${mny.stockBase} PCS`;

  const container = document.getElementById("wms-table-container");
  if (state.wmsUiState === "empty") {
    container.innerHTML = `<div class="state-box">
      <strong>No stock movements match this view</strong>
      <span class="muted-sm">Post a Goods Receipt (GRN) or sync a POS shift to record immutable ledger events.</span>
    </div>`;
    return;
  }
  if (state.wmsUiState === "loading") {
    container.innerHTML = `<div class="state-box">
      <strong>Loading stock_ledger entries...</strong>
      <span class="muted-sm">Querying PostgreSQL 17 with RLS tenant context.</span>
    </div>`;
    return;
  }
  if (state.wmsUiState === "error") {
    container.innerHTML = `<div class="state-box">
      <span class="badge is-crimson">RFC 7807: 422 Insufficient Stock</span>
      <strong>Transfer dispatch rejected for Central Warehouse</strong>
      <span class="muted-sm">Available balance: ${state.whStockMny} PCS. Reduce transfer quantity or post a GRN first.</span>
    </div>`;
    return;
  }

  const rows = state.ledger.filter((r) => {
    if (state.ledgerFilter === "ALL") return true;
    if (state.ledgerFilter === "TRANSFER") return r.type.startsWith("TRANSFER");
    return r.type === state.ledgerFilter;
  });

  container.innerHTML = `<table class="ledger-table">
    <thead>
      <tr>
        <th>Document Ref</th>
        <th>Event Type</th>
        <th>SKU</th>
        <th>Location</th>
        <th>Doc Qty</th>
        <th class="num">Base Delta</th>
        <th class="num">Balance After</th>
        <th class="num">Unit Cost (WAC)</th>
        <th>Timestamp</th>
      </tr>
    </thead>
    <tbody>
      ${rows
        .map((r) => {
          const bCls = r.type === "GRN_IN" || r.type === "POS_RETURN"
            ? "is-emerald"
            : r.type.startsWith("TRANSFER")
              ? "is-cobalt"
              : r.type === "OPNAME_ADJ"
                ? "is-amber"
                : "is-crimson";
          return `<tr>
            <td><strong>${r.ref}</strong></td>
            <td><span class="badge ${bCls}">${r.type}</span></td>
            <td class="tabular">${r.sku}</td>
            <td>${r.loc}</td>
            <td class="tabular">${r.docQty}</td>
            <td class="num tabular" style="color:${r.delta >= 0 ? "var(--emerald-text)" : "var(--crimson-text)"};font-weight:700">${r.delta > 0 ? `+${r.delta}` : r.delta}</td>
            <td class="num tabular"><strong>${r.bal} PCS</strong></td>
            <td class="num tabular">${fmtIDR(r.cost)}</td>
            <td class="muted-sm">${r.ts}</td>
          </tr>`;
        })
        .join("")}
    </tbody>
  </table>`;
}

function renderMobilePDA() {
  const blindBanner = document.getElementById("pda-blind-banner");
  const hint = document.getElementById("pda-system-hint");
  const mny = state.products.find((p) => p.id === "p1");
  if (state.pdaBlind) {
    blindBanner.textContent = "BLIND MODE: System balance hidden";
    hint.textContent = "Count physical units accurately before submission.";
  } else {
    blindBanner.textContent = `MANAGER VIEW: System expects ${mny.stockBase} PCS`;
    hint.textContent = `Variance preview: ${state.pdaCount * (state.pdaUnit === "DUS" ? 12 : 1) - mny.stockBase} PCS`;
  }
  document.getElementById("pda-qty").textContent = String(state.pdaCount);
  document.getElementById("pda-unit-pcs").className = `btn touch-48 ${state.pdaUnit === "PCS" ? "btn-primary" : "btn-outline"}`;
  document.getElementById("pda-unit-dus").className = `btn touch-48 ${state.pdaUnit === "DUS" ? "btn-primary" : "btn-outline"}`;

  const pct = Math.round((state.grnScanned / state.grnTotal) * 100);
  document.getElementById("grn-progress-label").textContent = `${state.grnScanned} / ${state.grnTotal} DUS (${pct}%)`;
  document.getElementById("grn-progress-bar").style.width = `${pct}%`;
  document.getElementById("grn-item-count").textContent = `Scanned: ${state.grnScanned} of ${state.grnTotal} DUS`;
}

function renderPlans() {
  const isAnnual = state.billingCycle === "ANNUAL";
  const isIDR = state.billingCurrency === "IDR";
  document.getElementById("btn-toggle-currency").textContent = `Currency: ${state.billingCurrency}`;
  document.getElementById("btn-toggle-cycle").textContent = isAnnual ? "Billing: Annual (-20%)" : "Billing: Monthly";

  const plans = [
    {
      name: "Starter (Free Forever)",
      usdM: 0, idrM: 0,
      desc: "Micro retail counter with core offline POS.",
      items: ["1 Location, 1 POS Register", "250 SKUs, 300 orders / month", "2 UoM levels per SKU", "30-day ledger history"],
      cta: "Active Default Tier", featured: false,
    },
    {
      name: "POS Pro (Standalone)",
      usdM: 19, idrM: 149000,
      desc: "Unlimited offline POS checkout, blind shift & QRIS.",
      items: ["Unlimited SKUs & monthly orders", "2 POS Registers included", "Dynamic QRIS (Midtrans/Xendit)", "Unlimited sales & tax history"],
      cta: "Start 14-Day Trial", featured: false,
    },
    {
      name: "WMS Pro (Standalone)",
      usdM: 29, idrM: 229000,
      desc: "Multi-warehouse procurement, transfer & blind opname.",
      items: ["PO & Partial GRN with Moving WAC", "In-Transit Stock Transfers", "Blind Cycle Count & Approval", "Public REST API (10k req/day)"],
      cta: "Start 14-Day Trial", featured: false,
    },
    {
      name: "Unified Business (WMS + POS)",
      usdM: 39, idrM: 299000,
      desc: "One immutable stock ledger linking warehouses and stores.",
      items: ["1 Warehouse + 1 Store, 3 Registers", "Real-time & offline sync engine", "Full Coretax PPN & margin reports", "Public API & HMAC Webhooks (25k/day)"],
      cta: "Start 14-Day Unified Trial", featured: true,
    },
  ];

  document.getElementById("plans-grid").innerHTML = plans
    .map((p) => {
      const base = isIDR ? p.idrM : p.usdM;
      const val = isAnnual ? Math.round(base * 0.8) : base;
      const priceText = base === 0
        ? (isIDR ? "Rp0" : "$0")
        : (isIDR ? fmtIDR(val) : `$${val}`);
      return `<article class="panel plan-card ${p.featured ? "is-featured" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3>${p.name}</h3>
          ${p.featured ? `<span class="badge is-cobalt">BUNDLED</span>` : ""}
        </div>
        <div class="plan-price tabular">${priceText}<span class="muted-sm" style="font-size:13px"> / mo</span></div>
        <p class="muted-sm" style="margin:0">${p.desc}</p>
        <ul class="plan-list">${p.items.map((i) => `<li>${i}</li>`).join("")}</ul>
        <button type="button" class="btn ${p.featured ? "btn-primary" : "btn-outline"} touch-48" data-select-plan="${p.name}">
          ${p.cta}
        </button>
      </article>`;
    })
    .join("");
}

function updateThermalPreview() {
  const tot = getCartTotals();
  const tendered = Number(document.getElementById("input-cash-tendered").value || 0);
  const change = Math.max(0, tendered - tot.total);
  document.getElementById("modal-total-due").textContent = fmtIDR(tot.total);
  document.getElementById("modal-change-due").textContent = fmtIDR(change);

  const lines = state.cart.map((item) => {
    const p = getLinePricing(item);
    return `${p.prod.name}\n  ${item.qty} ${p.uomName} x ${fmtIDR(p.unitPrice)} = ${fmtIDR(p.lineTotal)}`;
  });

  document.getElementById("thermal-receipt-preview").textContent =
`      STOCKVERA MART - STORE A
    Jl. Kebon Jeruk No. 18, Jakarta
--------------------------------------
Order: POS-TKA-0${state.orderSeq}
Mode : ${state.isOffline ? "OFFLINE QUEUED" : "ONLINE SYNCED"}
Pay  : ${state.paymentMethod}
--------------------------------------
${lines.join("\n")}
--------------------------------------
TOTAL         : ${fmtIDR(tot.total)}
TENDERED      : ${fmtIDR(tendered)}
CHANGE        : ${fmtIDR(change)}
Incl. VAT 11% : ${fmtIDR(tot.vat)}
--------------------------------------
     Thank you for your purchase`;
}

function openCheckoutModal() {
  if (state.cart.length === 0) return;
  const tot = getCartTotals();
  document.getElementById("checkout-order-meta").textContent =
    `Order #POS-TKA-0${state.orderSeq} | ${state.isOffline ? "Offline UUIDv7 Queue" : "Online Direct Commit"}`;
  const dynBtn = document.getElementById("pm-dynamic-qris");
  dynBtn.disabled = state.isOffline;
  dynBtn.textContent = state.isOffline ? "Dynamic QRIS (Offline)" : "Dynamic QRIS";
  if (state.isOffline && state.paymentMethod === "QRIS_DYNAMIC") {
    state.paymentMethod = "CASH";
  }
  document.querySelectorAll(".pm-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.pm === state.paymentMethod));
  document.getElementById("input-cash-tendered").value = String(Math.max(tot.total, 250000));
  updateThermalPreview();
  document.getElementById("modal-checkout").classList.remove("hidden");
}

function commitCheckout() {
  const tot = getCartTotals();
  const receipt = `POS-TKA-0${state.orderSeq}`;
  const orderItems = state.cart.map((c) => getLinePricing(c));

  for (const line of orderItems) {
    line.prod.stockBase = Math.max(0, line.prod.stockBase - line.baseDeduction);
  }

  const mnyLine = orderItems.find((l) => l.prod.id === "p1");
  const ledgerEntry = mnyLine
    ? {
        ref: receipt,
        type: "POS_SALE",
        sku: "MNY-1L",
        loc: "Jakarta Store A",
        docQty: `-${mnyLine.prod.altUom && mnyLine.uomName === mnyLine.prod.altUom ? mnyLine.baseDeduction / mnyLine.prod.altConv + " DUS" : mnyLine.baseDeduction + " PCS"}`,
        delta: -mnyLine.baseDeduction,
        bal: mnyLine.prod.stockBase,
        cost: state.wacMny,
        ts: "Just now",
      }
    : {
        ref: receipt,
        type: "POS_SALE",
        sku: orderItems[0].prod.sku,
        loc: "Jakarta Store A",
        docQty: `-${orderItems[0].baseDeduction} ${orderItems[0].prod.baseUom}`,
        delta: -orderItems[0].baseDeduction,
        bal: orderItems[0].prod.stockBase,
        cost: orderItems[0].unitPrice,
        ts: "Just now",
      };

  if (state.isOffline) {
    state.offlineQueue.push({ receipt, total: tot.total, ledgerEntry });
    showToast(`${receipt} saved offline (${state.offlineQueue.length} queued).`);
  } else {
    state.ledger.unshift(ledgerEntry);
    showToast(`${receipt} committed to Stock Ledger (${fmtIDR(tot.total)}).`);
  }

  state.orderSeq += 1;
  state.cart = [];
  document.getElementById("modal-checkout").classList.add("hidden");
  renderProducts();
  renderCart();
  renderNetworkStatus();
  renderWMS();
}

function syncOfflineQueue() {
  if (state.isOffline) {
    state.isOffline = false;
  }
  const count = state.offlineQueue.length;
  while (state.offlineQueue.length > 0) {
    const q = state.offlineQueue.shift();
    state.ledger.unshift(q.ledgerEntry);
  }
  renderNetworkStatus();
  renderWMS();
  showToast(count > 0 ? `Synced ${count} offline order(s) to Stock Ledger.` : "Back online.");
}

function switchView(view) {
  state.view = view;
  document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("is-active", t.dataset.view === view));
  document.querySelectorAll(".rail-btn").forEach((r) => r.classList.toggle("is-active", r.dataset.railView === view));
  document.querySelectorAll(".view-section").forEach((s) => s.classList.toggle("hidden", s.id !== `view-${view}`));
  if (view === "wms") renderWMS();
  if (view === "mobile") renderMobilePDA();
  if (view === "plans") renderPlans();
}

// Event Wiring
document.querySelectorAll("[data-set-theme]").forEach((btn) => {
  btn.addEventListener("click", () => applyTheme(btn.dataset.setTheme));
});
document.querySelectorAll("[data-set-shell]").forEach((btn) => {
  btn.addEventListener("click", () => applyStudioAttr("shell", btn.dataset.setShell, "[data-set-shell]", "setShell"));
});
document.querySelectorAll("[data-set-radius]").forEach((btn) => {
  btn.addEventListener("click", () => applyStudioAttr("radius", btn.dataset.setRadius, "[data-set-radius]", "setRadius"));
});
document.querySelectorAll("[data-set-density]").forEach((btn) => {
  btn.addEventListener("click", () => applyStudioAttr("density", btn.dataset.setDensity, "[data-set-density]", "setDensity"));
});
document.querySelectorAll("[data-set-material]").forEach((btn) => {
  btn.addEventListener("click", () => applyStudioAttr("material", btn.dataset.setMaterial, "[data-set-material]", "setMaterial"));
});
document.querySelectorAll("[data-set-font]").forEach((btn) => {
  btn.addEventListener("click", () => applyStudioAttr("font", btn.dataset.setFont, "[data-set-font]", "setFont"));
});

document.querySelectorAll(".nav-tab").forEach((tab) => {
  tab.addEventListener("click", () => switchView(tab.dataset.view));
});
document.querySelectorAll(".rail-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.railView));
});

document.getElementById("btn-toggle-locale").addEventListener("click", () => {
  state.locale = state.locale === "en" ? "id" : "en";
  applyLocale();
  renderNetworkStatus();
});

document.getElementById("btn-toggle-network").addEventListener("click", () => {
  state.isOffline = !state.isOffline;
  renderNetworkStatus();
  showToast(state.isOffline ? "Simulated network disconnect (Offline Mode)." : "Network reconnected.");
});

document.getElementById("btn-sync-now").addEventListener("click", syncOfflineQueue);
document.getElementById("btn-banner-sync").addEventListener("click", syncOfflineQueue);

document.getElementById("pos-search-input").addEventListener("input", (e) => {
  state.search = e.target.value;
  renderProducts();
});
document.getElementById("btn-clear-search").addEventListener("click", () => {
  state.search = "";
  document.getElementById("pos-search-input").value = "";
  renderProducts();
});

document.querySelectorAll("[data-cat]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.category = btn.dataset.cat;
    document.querySelectorAll("[data-cat]").forEach((c) => c.classList.toggle("is-active", c.dataset.cat === state.category));
    renderProducts();
  });
});

document.getElementById("pos-product-grid").addEventListener("click", (e) => {
  const card = e.target.closest("[data-add-sku]");
  if (!card) return;
  const pid = card.dataset.addSku;
  const existing = state.cart.find((i) => i.productId === pid && i.unitMode === "BASE");
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({ productId: pid, unitMode: "BASE", qty: 1 });
  }
  renderCart();
});

document.getElementById("cart-items-list").addEventListener("click", (e) => {
  const uomBtn = e.target.closest("[data-switch-uom]");
  if (uomBtn) {
    const idx = Number(uomBtn.dataset.switchUom);
    const item = state.cart[idx];
    item.unitMode = item.unitMode === "BASE" ? "ALT" : "BASE";
    renderCart();
    return;
  }
  const qtyBtn = e.target.closest("[data-qty-delta]");
  if (qtyBtn) {
    const [idxStr, deltaStr] = qtyBtn.dataset.qtyDelta.split(":");
    const idx = Number(idxStr);
    const nextQty = state.cart[idx].qty + Number(deltaStr);
    if (nextQty <= 0) {
      state.cart.splice(idx, 1);
    } else {
      state.cart[idx].qty = nextQty;
    }
    renderCart();
  }
});

document.getElementById("btn-clear-cart").addEventListener("click", () => {
  state.cart = [];
  renderCart();
});

document.getElementById("btn-hold-cart").addEventListener("click", () => {
  if (state.cart.length === 0) return;
  state.heldCarts.push({
    id: `HOLD-0${state.heldCarts.length + 1}`,
    label: `Order #POS-TKA-0${state.orderSeq} (${state.cart.length} lines)`,
    items: state.cart.map((c) => ({ ...c })),
  });
  state.cart = [];
  state.orderSeq += 1;
  renderCart();
  showToast("Cart parked to Hold queue.");
});

document.getElementById("btn-open-holds").addEventListener("click", () => {
  const container = document.getElementById("held-carts-list");
  if (state.heldCarts.length === 0) {
    container.innerHTML = `<p class="muted-sm">No held carts right now.</p>`;
  } else {
    container.innerHTML = state.heldCarts
      .map((h, i) => `<div class="panel" style="padding:12px;display:flex;justify-content:space-between;align-items:center">
        <div><strong>${h.id}</strong><div class="muted-sm">${h.label}</div></div>
        <button type="button" class="btn btn-primary btn-sm" data-restore-hold="${i}">Restore</button>
      </div>`)
      .join("");
  }
  document.getElementById("modal-holds").classList.remove("hidden");
});

document.getElementById("held-carts-list").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-restore-hold]");
  if (!btn) return;
  const idx = Number(btn.dataset.restoreHold);
  const [restored] = state.heldCarts.splice(idx, 1);
  state.cart = restored.items;
  document.getElementById("modal-holds").classList.add("hidden");
  renderCart();
  showToast(`Restored ${restored.id}.`);
});

document.getElementById("btn-pay-now").addEventListener("click", openCheckoutModal);
document.getElementById("btn-close-checkout").addEventListener("click", () => document.getElementById("modal-checkout").classList.add("hidden"));
document.getElementById("btn-close-holds").addEventListener("click", () => document.getElementById("modal-holds").classList.add("hidden"));

document.querySelectorAll(".pm-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.disabled) return;
    state.paymentMethod = btn.dataset.pm;
    document.querySelectorAll(".pm-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.pm === state.paymentMethod));
    updateThermalPreview();
  });
});

document.getElementById("input-cash-tendered").addEventListener("input", updateThermalPreview);
document.getElementById("btn-cash-exact").addEventListener("click", () => {
  document.getElementById("input-cash-tendered").value = String(getCartTotals().total);
  updateThermalPreview();
});
document.querySelectorAll("[data-cash]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById("input-cash-tendered").value = btn.dataset.cash;
    updateThermalPreview();
  });
});
document.getElementById("btn-confirm-checkout").addEventListener("click", commitCheckout);

// WMS Ledger Controls
document.querySelectorAll("[data-ledger-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.ledgerFilter = btn.dataset.ledgerFilter;
    document.querySelectorAll("[data-ledger-filter]").forEach((b) => b.classList.toggle("is-active", b.dataset.ledgerFilter === state.ledgerFilter));
    renderWMS();
  });
});
document.querySelectorAll("[data-ui-state]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.wmsUiState = btn.dataset.uiState;
    document.querySelectorAll("[data-ui-state]").forEach((b) => b.classList.toggle("is-selected", b.dataset.uiState === state.wmsUiState));
    renderWMS();
  });
});

document.getElementById("btn-export-csv").addEventListener("click", () => {
  const header = "ref,type,sku,location,doc_qty,base_delta,balance_after,unit_cost_idr,timestamp\n";
  const body = state.ledger.map((r) => `${r.ref},${r.type},${r.sku},"${r.loc}",${r.docQty},${r.delta},${r.bal},${r.cost},${r.ts}`).join("\n");
  const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "stockvera-ledger.csv";
  a.click();
  URL.revokeObjectURL(url);
  showToast("Downloaded stockvera-ledger.csv");
});

function updateWacPreview() {
  const qtyDus = Number(document.getElementById("grn-qty-dus").value || 0);
  const costDus = Number(document.getElementById("grn-cost-dus").value || 0);
  const qtyBase = qtyDus * 12;
  const costBase = costDus / 12;
  const mny = state.products.find((p) => p.id === "p1");
  const oldTotalQty = state.whStockMny + mny.stockBase;
  const newWac = (oldTotalQty * state.wacMny + qtyBase * costBase) / Math.max(1, oldTotalQty + qtyBase);
  document.getElementById("grn-wac-preview").textContent =
    `Adds ${qtyBase} PCS | New Moving WAC: ${fmtIDR(newWac)} / PCS`;
}

document.getElementById("btn-open-grn").addEventListener("click", () => {
  updateWacPreview();
  document.getElementById("modal-grn").classList.remove("hidden");
});
document.getElementById("btn-close-grn").addEventListener("click", () => document.getElementById("modal-grn").classList.add("hidden"));
document.getElementById("grn-qty-dus").addEventListener("input", updateWacPreview);
document.getElementById("grn-cost-dus").addEventListener("input", updateWacPreview);

document.getElementById("form-grn").addEventListener("submit", (e) => {
  e.preventDefault();
  const qtyDus = Number(document.getElementById("grn-qty-dus").value);
  const costDus = Number(document.getElementById("grn-cost-dus").value);
  const qtyBase = qtyDus * 12;
  const costBase = costDus / 12;
  const mny = state.products.find((p) => p.id === "p1");
  const oldTotalQty = state.whStockMny + mny.stockBase;
  state.wacMny = (oldTotalQty * state.wacMny + qtyBase * costBase) / (oldTotalQty + qtyBase);
  state.whStockMny += qtyBase;

  state.ledger.unshift({
    ref: `GRN-2026-0${85 + state.ledger.length}`,
    type: "GRN_IN",
    sku: "MNY-1L",
    loc: "Central Warehouse",
    docQty: `+${qtyDus} DUS`,
    delta: qtyBase,
    bal: state.whStockMny,
    cost: costBase,
    ts: "Just now",
  });

  document.getElementById("modal-grn").classList.add("hidden");
  renderWMS();
  showToast(`Posted GRN (+${qtyBase} PCS). WAC updated to ${fmtIDR(state.wacMny)}.`);
});

// Mobile PDA Controls
document.getElementById("btn-toggle-blind").addEventListener("click", () => {
  state.pdaBlind = !state.pdaBlind;
  renderMobilePDA();
});
document.getElementById("pda-unit-pcs").addEventListener("click", () => { state.pdaUnit = "PCS"; renderMobilePDA(); });
document.getElementById("pda-unit-dus").addEventListener("click", () => { state.pdaUnit = "DUS"; renderMobilePDA(); });
document.getElementById("pda-minus").addEventListener("click", () => { state.pdaCount = Math.max(0, state.pdaCount - 1); renderMobilePDA(); });
document.getElementById("pda-plus").addEventListener("click", () => { state.pdaCount += 1; renderMobilePDA(); });
document.getElementById("btn-pda-save").addEventListener("click", () => {
  document.getElementById("pda-save-status").textContent = `Saved ${state.pdaCount} ${state.pdaUnit} for MNY-1L.`;
  showToast(`Physical count saved: ${state.pdaCount} ${state.pdaUnit}`);
});
document.getElementById("btn-grn-scan").addEventListener("click", () => {
  if (state.grnScanned < state.grnTotal) state.grnScanned += 1;
  renderMobilePDA();
});
document.getElementById("btn-grn-reset").addEventListener("click", () => {
  state.grnScanned = 6;
  renderMobilePDA();
});

// Plans & Billing
document.getElementById("btn-toggle-currency").addEventListener("click", () => {
  state.billingCurrency = state.billingCurrency === "USD" ? "IDR" : "USD";
  renderPlans();
});
document.getElementById("btn-toggle-cycle").addEventListener("click", () => {
  state.billingCycle = state.billingCycle === "MONTHLY" ? "ANNUAL" : "MONTHLY";
  renderPlans();
});
document.getElementById("plans-grid").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-select-plan]");
  if (!btn) return;
  showToast(`Selected plan: ${btn.dataset.selectPlan}`);
});

// Global Keyboard Shortcuts (F1, F3, F4, F8, Esc)
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    return;
  }
  if (e.key === "F1") {
    e.preventDefault();
    switchView("pos");
    document.getElementById("pos-search-input").focus();
  } else if (e.key === "F3" && state.view === "pos" && state.cart.length > 0) {
    e.preventDefault();
    state.cart[0].unitMode = state.cart[0].unitMode === "BASE" ? "ALT" : "BASE";
    renderCart();
  } else if (e.key === "F4" && state.view === "pos") {
    e.preventDefault();
    document.getElementById("btn-hold-cart").click();
  } else if (e.key === "F8" && state.view === "pos") {
    e.preventDefault();
    openCheckoutModal();
  }
});

// Boot
applyTheme("pearl");
applyStudioAttr("shell", state.shell, "[data-set-shell]", "setShell");
applyStudioAttr("radius", state.radius, "[data-set-radius]", "setRadius");
applyStudioAttr("density", state.density, "[data-set-density]", "setDensity");
applyStudioAttr("material", state.material, "[data-set-material]", "setMaterial");
applyStudioAttr("font", state.font, "[data-set-font]", "setFont");
applyLocale();
renderNetworkStatus();
renderProducts();
renderCart();
renderWMS();
renderMobilePDA();
renderPlans();
