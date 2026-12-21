"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PosViewMode } from "@stockvera/design-tokens/wcag-guardrail";
import { buildReceipt58mm, bytesToBase64 } from "@stockvera/escpos";
import enDict from "@stockvera/i18n/locales/en/common.json";
import idDict from "@stockvera/i18n/locales/id/common.json";
import { PosCatalog, type CatalogItemView } from "../components/PosCatalog";
import { BlindCloseModal, HeldCartsModal, OrdersReturnModal, PaymentModal } from "../components/PosModals";
import {
  calculateLocalLineTax,
  formatCurrency,
  formatScaled,
  generateUUIDv7,
  getPosDB,
  parseDecimalScaled,
  resolveLocalUnitPrice,
  type CartItemSnapshot,
  type HeldCartRecord,
  type OfflineOrderQueueRecord,
  type PosBalanceRecord,
  type PosBarcodeRecord,
  type PosProductRecord,
  type PosRegisterRecord,
  type PosShiftRecord,
  type PosTaxProfileRecord,
  type PosTierRecord,
  type PosUomRecord,
  type PushOrderPayload,
} from "../lib/db";
import {
  API_BASE_URL,
  clearPosProfile,
  closeShift,
  createQRISIntent,
  fetchPosAppearance,
  getActiveShift,
  hasPosSessionHint,
  listLocations,
  listPosOrders,
  listRegisters,
  loadPosProfile,
  openShift,
  posLogin,
  posLogout,
  printViaLocalBridge,
  pullPosSync,
  pushPosOrders,
  refreshPosSession,
  returnPosOrder,
  savePosProfile,
  setSupervisorPIN,
  simulateQRISPaid,
  subscribeQRISStream,
  type LocationItem,
  type OrderSummary,
  type PosSession,
  type QRISIntent,
} from "../lib/pos-api";

export default function PosTerminalPage() {
  const [locale, setLocale] = useState<"en" | "id">("en");
  const dict = locale === "id" ? idDict : enDict;
  const currencyCode = "IDR";

  const [session, setSession] = useState<PosSession | null>(null);
  const [loginCode, setLoginCode] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [registers, setRegisters] = useState<PosRegisterRecord[]>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState("");
  const [activeShift, setActiveShift] = useState<PosShiftRecord | null>(null);
  const [openingCashInput, setOpeningCashInput] = useState("500000");

  const [products, setProducts] = useState<PosProductRecord[]>([]);
  const [uoms, setUoms] = useState<PosUomRecord[]>([]);
  const [barcodes, setBarcodes] = useState<PosBarcodeRecord[]>([]);
  const [priceTiers, setPriceTiers] = useState<PosTierRecord[]>([]);
  const [taxProfiles, setTaxProfiles] = useState<PosTaxProfileRecord[]>([]);
  const [balances, setBalances] = useState<PosBalanceRecord[]>([]);
  const [heldCarts, setHeldCarts] = useState<HeldCartRecord[]>([]);
  const [queuedOrders, setQueuedOrders] = useState<OfflineOrderQueueRecord[]>([]);

  const [browserOnline, setBrowserOnline] = useState(true);
  const [serverReachable, setServerReachable] = useState(true);
  const isOffline = !browserOnline || !serverReachable;
  const [syncing, setSyncing] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<PosViewMode>("visual_grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [cart, setCart] = useState<CartItemSnapshot[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Payment & Receipt modal state
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<"CASH" | "CARD_EDC" | "QRIS_STATIC" | "QRIS_DYNAMIC">("CASH");
  const [tenderedCash, setTenderedCash] = useState("0");
  const [externalRef, setExternalRef] = useState("");
  const [qrisIntent, setQrisIntent] = useState<QRISIntent | null>(null);
  const [qrisStreamState, setQrisStreamState] = useState<"idle" | "listening" | "paid" | "error">("idle");
  const [lastReceiptText, setLastReceiptText] = useState<string | null>(null);
  const [lastReceiptBytes, setLastReceiptBytes] = useState<Uint8Array | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Shift close, held carts, orders & return modals
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [closedShiftResult, setClosedShiftResult] = useState<PosShiftRecord | null>(null);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [ordersModalOpen, setOrdersModalOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [recentOrders, setRecentOrders] = useState<OrderSummary[]>([]);
  const [ordersStatusMsg, setOrdersStatusMsg] = useState<string | null>(null);

  const qrisAbortRef = useRef<AbortController | null>(null);
  const qrisSettledRef = useRef<Set<string>>(new Set());

  const activeCurrency = session?.tenant.currency_code || currencyCode;

  const applyPreferences = useCallback((prefs?: PosSession["preferences"]) => {
    if (!prefs || typeof document === "undefined") return;
    document.documentElement.setAttribute("data-theme", prefs.theme_preset || "pearl");
    document.documentElement.setAttribute("data-glass", prefs.glass_intensity || "balanced");
    document.documentElement.setAttribute("data-font", prefs.font_family || "geist");
    if (prefs.custom_accent_hex) {
      document.documentElement.style.setProperty("--sv-accent", prefs.custom_accent_hex);
      document.documentElement.style.setProperty("--sv-accent-strong", prefs.custom_accent_hex);
    } else {
      document.documentElement.style.removeProperty("--sv-accent");
      document.documentElement.style.removeProperty("--sv-accent-strong");
    }
    if (prefs.pos_view_mode) {
      setViewMode(prefs.pos_view_mode);
    }
  }, []);

  // Reload Dexie local snapshots into React state.
  const reloadFromDexie = useCallback(async (locId: string) => {
    const db = getPosDB();
    const [prods, uomList, bcList, tierList, taxList, regList, balList, heldList, queueList, shiftMeta] =
      await Promise.all([
        db.products.toArray(),
        db.uoms.toArray(),
        db.barcodes.toArray(),
        db.priceTiers.toArray(),
        db.taxProfiles.toArray(),
        db.registers.toArray(),
        locId ? db.balances.where("location_id").equals(locId).toArray() : db.balances.toArray(),
        db.heldCarts.orderBy("held_at").reverse().toArray(),
        db.offlineQueue.orderBy("created_at").toArray(),
        db.meta.get("active_shift"),
      ]);
    setProducts(prods);
    setUoms(uomList);
    setBarcodes(bcList);
    setPriceTiers(tierList);
    setTaxProfiles(taxList);
    if (regList.length > 0) setRegisters(regList);
    setBalances(balList);
    setHeldCarts(heldList);
    setQueuedOrders(queueList);
    if (shiftMeta?.value) {
      const sh = shiftMeta.value as PosShiftRecord;
      if (sh.status === "OPEN") {
        setActiveShift(sh);
      }
    }
  }, []);

  // Pull catalog + registers + balances from backend and store into IndexedDB.
  const runSyncPull = useCallback(
    async (tok: string, locId: string, locCode: "en" | "id") => {
      if (!tok || !locId) return;
      const db = getPosDB();
      const seqMeta = await db.meta.get(`sync_seq_${locId}`);
      const sinceSeq = typeof seqMeta?.value === "number" ? seqMeta.value : 0;
      const pull = await pullPosSync(tok, locId, sinceSeq, locCode);

      await db.transaction(
        "rw",
        [db.products, db.uoms, db.barcodes, db.priceTiers, db.taxProfiles, db.registers, db.balances, db.meta],
        async () => {
          if (pull.products.length > 0) {
            await db.products.clear();
            await db.products.bulkPut(pull.products);
          }
          if (pull.uoms.length > 0) {
            await db.uoms.clear();
            await db.uoms.bulkPut(pull.uoms);
          }
          if (pull.barcodes.length > 0) {
            await db.barcodes.clear();
            await db.barcodes.bulkPut(pull.barcodes);
          }
          if (pull.price_tiers.length > 0) {
            await db.priceTiers.clear();
            await db.priceTiers.bulkPut(pull.price_tiers);
          }
          if (pull.tax_profiles.length > 0) await db.taxProfiles.bulkPut(pull.tax_profiles);
          if (pull.registers.length > 0) await db.registers.bulkPut(pull.registers);

          await db.balances.where("location_id").equals(locId).delete();
          if (pull.balances.length > 0) {
            await db.balances.bulkPut(
              pull.balances.map((b) => ({
                key: `${locId}:${b.product_id}`,
                location_id: locId,
                product_id: b.product_id,
                qty_on_hand: b.qty_on_hand,
                avg_cost: b.avg_cost,
              }))
            );
          }
          await db.meta.put({ key: `sync_seq_${locId}`, value: pull.sync_seq });
        }
      );
      await reloadFromDexie(locId);
    },
    [reloadFromDexie]
  );

  // Flush offline queued orders in strict FIFO order when online.
  const flushOfflineQueue = useCallback(async () => {
    if (!session || isOffline) return;
    const db = getPosDB();
    const pending = await db.offlineQueue.orderBy("created_at").toArray();
    if (pending.length === 0) return;

    setSyncing(true);
    try {
      for (const item of pending) {
        await db.offlineQueue.update(item.id, { status: "SYNCING" });
        await pushPosOrders(session.access_token, [item.payload], locale);
        await db.offlineQueue.delete(item.id);
      }
      if (selectedLocationId) {
        await runSyncPull(session.access_token, selectedLocationId, locale);
      } else {
        await reloadFromDexie(selectedLocationId);
      }
      setStatusBanner(`Synced ${pending.length} queued offline order(s) successfully.`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : "Failed to sync queued orders");
      await reloadFromDexie(selectedLocationId);
    } finally {
      setSyncing(false);
    }
  }, [session, isOffline, locale, selectedLocationId, runSyncPull, reloadFromDexie]);

  // Bootstrap session + service worker + automatic network & /healthz heartbeat listeners.
  useEffect(() => {
    if (typeof window === "undefined") return;
    setBrowserOnline(navigator.onLine);

    const probeServer = async () => {
      if (!navigator.onLine) {
        setServerReachable(false);
        return;
      }
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 4000);
      try {
        const res = await fetch(`${API_BASE_URL}/healthz`, {
          method: "GET",
          cache: "no-store",
          signal: ctrl.signal,
        });
        setServerReachable(res.ok);
      } catch {
        setServerReachable(false);
      } finally {
        window.clearTimeout(t);
      }
    };

    const onOnline = () => {
      setBrowserOnline(true);
      void probeServer();
    };
    const onOffline = () => {
      setBrowserOnline(false);
      setServerReachable(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    void probeServer();
    const hbTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void probeServer();
      }
    }, 15000);

    if ("serviceWorker" in navigator) {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      navigator.serviceWorker.register(`${basePath}/sw.js`).catch(() => {});
    }

    // U-04: Hydrate latest shared appearance from Backoffice localStorage immediately.
    try {
      const sharedPrefs = localStorage.getItem("stockvera_appearance");
      if (sharedPrefs) {
        applyPreferences(JSON.parse(sharedPrefs) as PosSession["preferences"]);
      }
    } catch {
      // Ignore malformed local preferences
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "stockvera_appearance" && ev.newValue) {
        try {
          applyPreferences(JSON.parse(ev.newValue) as PosSession["preferences"]);
        } catch {
          // Ignore invalid JSON
        }
      }
    };
    const onIdentityChanged = () => {
      setSession(null);
      setActiveShift(null);
      setCart([]);
      setStatusBanner(locale === "id" ? "Sesi POS berubah. Silakan masuk kembali." : "POS identity changed. Please sign in again.");
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("stockvera:pos-identity-changed", onIdentityChanged);

    // SEC-03 & F2-10: Recover access token strictly in memory via POS-scoped cookie when hint exists.
    const savedProfile = loadPosProfile();
    if (hasPosSessionHint()) {
      void refreshPosSession(savedProfile?.user?.id).then((fresh) => {
        if (!fresh) return;
        setSession(fresh);
        applyPreferences(fresh.preferences);
        if (fresh.user.preferred_locale === "id" || fresh.user.preferred_locale === "en") {
          setLocale(fresh.user.preferred_locale);
        }
      });
    } else if (savedProfile?.preferences) {
      applyPreferences(savedProfile.preferences);
    }

    return () => {
      window.clearInterval(hbTimer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("stockvera:pos-identity-changed", onIdentityChanged);
    };
  }, [applyPreferences, locale]);

  // U-04: Refresh server appearance preferences when POS window regains focus.
  useEffect(() => {
    if (!session || isOffline) return;
    const syncPrefs = () => {
      void fetchPosAppearance(session.access_token, locale)
        .then((prefs) => applyPreferences(prefs))
        .catch(() => {});
    };
    syncPrefs();
    window.addEventListener("focus", syncPrefs);
    return () => window.removeEventListener("focus", syncPrefs);
  }, [session, isOffline, locale, applyPreferences]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Initialize locations, registers, shift, and initial Dexie hydration once signed in.
  useEffect(() => {
    if (!session) return;
    let active = true;
    (async () => {
      const db = getPosDB();
      const savedLocMeta = await db.meta.get("selected_location_id");
      const savedRegMeta = await db.meta.get("selected_register_id");
      let locId = typeof savedLocMeta?.value === "string" ? savedLocMeta.value : "";
      let regId = typeof savedRegMeta?.value === "string" ? savedRegMeta.value : "";

      await reloadFromDexie(locId);

      if (isOffline) return;
      try {
        const [locs, regs] = await Promise.all([
          listLocations(session.access_token, locale),
          listRegisters(session.access_token, locale),
        ]);
        if (!active) return;
        setLocations(locs);
        setRegisters(regs);

        if (!locId || !locs.some((l) => l.id === locId)) {
          const storeLoc = locs.find((l) => l.location_type === "STORE") || locs[0];
          locId = storeLoc?.id || "";
        }
        if (!regId || !regs.some((r) => r.id === regId && (!locId || r.location_id === locId))) {
          const matchingReg = regs.find((r) => !locId || r.location_id === locId) || regs[0];
          regId = matchingReg?.id || "";
        }
        setSelectedLocationId(locId);
        setSelectedRegisterId(regId);
        if (locId) await db.meta.put({ key: "selected_location_id", value: locId });
        if (regId) await db.meta.put({ key: "selected_register_id", value: regId });

        if (regId) {
          const sh = await getActiveShift(session.access_token, regId, locale);
          if (!active) return;
          setActiveShift(sh);
          if (sh) {
            await db.meta.put({ key: "active_shift", value: sh });
          } else {
            await db.meta.delete("active_shift");
          }
        }
        if (locId) {
          await runSyncPull(session.access_token, locId, locale);
        }
      } catch (err) {
        if (active) {
          setStatusBanner(err instanceof Error ? err.message : "Using cached POS data");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [session, isOffline, locale, reloadFromDexie, runSyncPull]);

  // Auto-flush queued offline orders whenever connectivity returns.
  useEffect(() => {
    if (!isOffline && session && queuedOrders.length > 0 && !syncing) {
      void flushOfflineQueue();
    }
  }, [isOffline, session, queuedOrders.length, syncing, flushOfflineQueue]);

  // Catalog view joining products + base UoM + all UoMs + location stock balance.
  const catalogItems = useMemo<CatalogItemView[]>(() => {
    const uomsByProd = new Map<string, PosUomRecord[]>();
    for (const u of uoms) {
      const arr = uomsByProd.get(u.product_id) || [];
      arr.push(u);
      uomsByProd.set(u.product_id, arr);
    }
    const balByProd = new Map<string, PosBalanceRecord>();
    for (const b of balances) {
      balByProd.set(b.product_id, b);
    }

    const q = debouncedSearch.trim().toLowerCase();
    const out: CatalogItemView[] = [];
    for (const product of products) {
      if (selectedCategory !== "ALL" && product.category_name !== selectedCategory) continue;
      const prodUoms = (uomsByProd.get(product.id) || []).sort((a, b) =>
        a.is_base_uom === b.is_base_uom ? 0 : a.is_base_uom ? -1 : 1
      );
      if (prodUoms.length === 0) continue;
      if (q) {
        const matchesText =
          product.sku.toLowerCase().includes(q) ||
          product.name.toLowerCase().includes(q) ||
          barcodes.some((bc) => prodUoms.some((u) => u.id === bc.product_uom_id) && bc.barcode.toLowerCase().includes(q));
        if (!matchesText) continue;
      }
      out.push({
        product,
        baseUom: prodUoms[0],
        allUoms: prodUoms,
        balance: balByProd.get(product.id),
      });
    }
    return out;
  }, [products, uoms, balances, barcodes, debouncedSearch, selectedCategory]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category_name) set.add(p.category_name);
    }
    return ["ALL", ...Array.from(set).sort()];
  }, [products]);

  const cartSummary = useMemo(() => {
    const taxById = new Map(taxProfiles.map((tp) => [tp.id, tp]));
    let subtotalCents = 0n;
    let taxCents = 0n;
    let totalCents = 0n;

    for (const line of cart) {
      const qtyScaled = parseDecimalScaled(line.qty_uom, 4);
      const priceCents = parseDecimalScaled(line.unit_price, 2);
      const lineGrossCents = (qtyScaled * priceCents) / 10000n;
      const calc = calculateLocalLineTax(formatScaled(lineGrossCents, 2), taxById.get(line.tax_profile_id));
      subtotalCents += parseDecimalScaled(calc.base, 2);
      taxCents += parseDecimalScaled(calc.tax, 2);
      totalCents += parseDecimalScaled(calc.total, 2);
    }

    return {
      subtotal: formatScaled(subtotalCents, 2),
      taxAmount: formatScaled(taxCents, 2),
      grandTotal: formatScaled(totalCents, 2),
    };
  }, [cart, taxProfiles]);

  const addUomToCart = useCallback(
    (product: PosProductRecord, uom: PosUomRecord, qtyDelta = 1) => {
      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (line) => line.product_id === product.id && line.product_uom_id === uom.id
        );
        if (existingIdx >= 0) {
          return prev
            .map((line, idx) => {
              if (idx !== existingIdx) return line;
              const nextQty = Math.max(0, Number(line.qty_uom) + qtyDelta);
              if (nextQty === 0) return null;
              const nextQtyStr = String(nextQty);
              const nextUnitPrice = resolveLocalUnitPrice(uom, priceTiers, nextQtyStr, "RETAIL");
              return { ...line, qty_uom: nextQtyStr, unit_price: nextUnitPrice };
            })
            .filter((x): x is CartItemSnapshot => x !== null);
        }
        if (qtyDelta <= 0) return prev;
        const qtyStr = String(qtyDelta);
        const unitPrice = resolveLocalUnitPrice(uom, priceTiers, qtyStr, "RETAIL");
        return [
          ...prev,
          {
            product_id: product.id,
            sku: product.sku,
            name: product.name,
            product_uom_id: uom.id,
            uom_code: uom.uom_code,
            qty_uom: qtyStr,
            unit_price: unitPrice,
            tax_profile_id: product.tax_profile_id,
          },
        ];
      });
    },
    [priceTiers]
  );

  const cycleLineUom = useCallback(
    (index: number) => {
      const targetLine = cart[index];
      if (!targetLine) return;
      const prodUoms = uoms.filter((u) => u.product_id === targetLine.product_id);
      if (prodUoms.length <= 1) return;
      const curIdx = prodUoms.findIndex((u) => u.id === targetLine.product_uom_id);
      const nextUom = prodUoms[(curIdx + 1) % prodUoms.length];
      setCart((prev) =>
        prev.map((line, idx) => {
          if (idx !== index) return line;
          const nextPrice = resolveLocalUnitPrice(nextUom, priceTiers, line.qty_uom, "RETAIL");
          return {
            ...line,
            product_uom_id: nextUom.id,
            uom_code: nextUom.uom_code,
            unit_price: nextPrice,
          };
        })
      );
    },
    [cart, uoms, priceTiers]
  );

  const handleHoldCart = useCallback(async () => {
    if (cart.length === 0) {
      setHeldModalOpen(true);
      return;
    }
    const db = getPosDB();
    const record: HeldCartRecord = {
      id: generateUUIDv7(),
      label: `Cart ${new Date().toTimeString().slice(0, 5)}`,
      held_at: new Date().toISOString(),
      items: cart,
    };
    await db.heldCarts.put(record);
    setCart([]);
    setHeldCarts(await db.heldCarts.orderBy("held_at").reverse().toArray());
    setStatusBanner("Cart held safely in IndexedDB.");
  }, [cart]);

  const openPaymentModal = useCallback(() => {
    if (cart.length === 0 || !activeShift) return;
    setPayMethod("CASH");
    setTenderedCash(cartSummary.grandTotal.replace(/\.00$/, ""));
    setExternalRef("");
    setQrisIntent(null);
    setQrisStreamState("idle");
    setLastReceiptText(null);
    setLastReceiptBytes(null);
    setBridgeStatus(null);
    setPayOpen(true);
  }, [cart.length, activeShift, cartSummary.grandTotal]);

  const openOrdersModal = useCallback(async () => {
    setOrdersModalOpen(true);
    setOrdersStatusMsg(null);
    if (session && !isOffline) {
      try {
        const items = await listPosOrders(session.access_token, locale);
        setRecentOrders(items);
      } catch {
        // Offline / fallback uses cached queued orders
      }
    }
  }, [session, isOffline, locale]);

  // Global keyboard shortcuts (F1, F3, F4, F8, F9, Esc).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!session || !activeShift) return;
      if (e.key === "F1") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "F3") {
        e.preventDefault();
        if (cart.length > 0) cycleLineUom(cart.length - 1);
      } else if (e.key === "F4") {
        e.preventDefault();
        void handleHoldCart();
      } else if (e.key === "F8") {
        e.preventDefault();
        if (!payOpen && cart.length > 0) openPaymentModal();
      } else if (e.key === "F9") {
        e.preventDefault();
        void openOrdersModal();
      } else if (e.key === "Escape") {
        setPayOpen(false);
        setCloseShiftOpen(false);
        setHeldModalOpen(false);
        setOrdersModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [session, activeShift, cart.length, payOpen, cycleLineUom, handleHoldCart, openPaymentModal, openOrdersModal]);

  const finalizeOrder = useCallback(
    async (
      method: "CASH" | "CARD_EDC" | "QRIS_STATIC" | "QRIS_DYNAMIC",
      tenderedStr: string,
      extRef: string
    ) => {
      if (!session || !activeShift || !selectedLocationId || !selectedRegisterId || cart.length === 0) return;
      setBusy(true);
      try {
        const orderId = generateUUIDv7();
        const receiptNumber = `POS-${Date.now().toString().slice(-6)}-${orderId.slice(0, 4).toUpperCase()}`;
        const occurredAt = new Date().toISOString();
        const totalCents = parseDecimalScaled(cartSummary.grandTotal, 2);
        const tenderCents =
          method === "CASH" ? parseDecimalScaled(tenderedStr || "0", 2) : totalCents;
        const changeCents = tenderCents > totalCents ? tenderCents - totalCents : 0n;

        const payload: PushOrderPayload = {
          id: orderId,
          location_id: selectedLocationId,
          register_id: selectedRegisterId,
          shift_id: activeShift.id,
          receipt_number: receiptNumber,
          customer_group: "RETAIL",
          is_offline_created: isOffline,
          occurred_at: occurredAt,
          items: cart.map((c) => ({
            product_id: c.product_id,
            product_uom_id: c.product_uom_id,
            qty_uom: c.qty_uom,
            unit_price: c.unit_price,
          })),
          payments: [
            {
              method,
              amount: cartSummary.grandTotal,
              tendered_amount: formatScaled(tenderCents, 2),
              change_amount: formatScaled(changeCents, 2),
              external_ref: extRef.trim(),
            },
          ],
        };

        let queuedOffline = isOffline;
        if (!isOffline) {
          try {
            await pushPosOrders(session.access_token, [payload], locale);
            await runSyncPull(session.access_token, selectedLocationId, locale);
          } catch {
            queuedOffline = true;
          }
        }

        const db = getPosDB();
        if (queuedOffline) {
          payload.is_offline_created = true;
          const qRec: OfflineOrderQueueRecord = {
            id: orderId,
            status: "PENDING",
            created_at: occurredAt,
            payload,
            subtotal: cartSummary.subtotal,
            tax_amount: cartSummary.taxAmount,
            grand_total: cartSummary.grandTotal,
            summary_items: cart,
          };
          await db.offlineQueue.put(qRec);
          // Optimistically decrement store stock balance in Dexie while offline.
          for (const item of cart) {
            const uom = uoms.find((u) => u.id === item.product_uom_id);
            const convScaled = parseDecimalScaled(uom?.conversion_to_base || "1", 4);
            const qtyUomScaled = parseDecimalScaled(item.qty_uom, 4);
            const baseDeltaScaled = (qtyUomScaled * convScaled) / 10000n;
            const balKey = `${selectedLocationId}:${item.product_id}`;
            const curBal = await db.balances.get(balKey);
            if (curBal) {
              const curScaled = parseDecimalScaled(curBal.qty_on_hand, 4);
              const nextScaled = curScaled - baseDeltaScaled;
              await db.balances.put({ ...curBal, qty_on_hand: formatScaled(nextScaled, 4) });
            }
          }
          await reloadFromDexie(selectedLocationId);
        }

        const activeLoc = locations.find((l) => l.id === selectedLocationId);
        const receiptObj = {
          storeName: session.tenant.name,
          locationName: activeLoc?.name || "Store Counter",
          receiptNumber,
          occurredAt,
          cashierName: session.user.full_name,
          items: cart.map((c) => {
            const lineCents = (parseDecimalScaled(c.qty_uom, 4) * parseDecimalScaled(c.unit_price, 2)) / 10000n;
            return {
              name: c.name,
              qtyUom: c.qty_uom,
              uomCode: c.uom_code,
              unitPriceFormatted: formatCurrency(c.unit_price, activeCurrency),
              lineTotalFormatted: formatCurrency(formatScaled(lineCents, 2), activeCurrency),
            };
          }),
          subtotalFormatted: formatCurrency(cartSummary.subtotal, activeCurrency),
          taxFormatted: formatCurrency(cartSummary.taxAmount, activeCurrency),
          grandTotalFormatted: formatCurrency(cartSummary.grandTotal, activeCurrency),
          paymentMethod: method,
          tenderedFormatted: formatCurrency(formatScaled(tenderCents, 2), activeCurrency),
          changeFormatted: formatCurrency(formatScaled(changeCents, 2), activeCurrency),
          openDrawer: method === "CASH",
          offlineQueued: queuedOffline,
        };

        const rawBytes = buildReceipt58mm(receiptObj);
        const previewLines = [
          `${receiptObj.storeName} (${receiptObj.locationName})`,
          `No: ${receiptObj.receiptNumber}`,
          `Cashier: ${receiptObj.cashierName}`,
          queuedOffline ? "[OFFLINE RECEIPT - QUEUED IN INDEXEDDB]" : "[SYNCED TO LEDGER]",
          "--------------------------------",
          ...receiptObj.items.map(
            (i) => `${i.name}\n  ${i.qtyUom} ${i.uomCode} x ${i.unitPriceFormatted} = ${i.lineTotalFormatted}`
          ),
          "--------------------------------",
          `Subtotal: ${receiptObj.subtotalFormatted}`,
          `Tax:      ${receiptObj.taxFormatted}`,
          `TOTAL:    ${receiptObj.grandTotalFormatted}`,
          `${method}: ${receiptObj.tenderedFormatted} (Change ${receiptObj.changeFormatted})`,
        ].join("\n");

        setLastReceiptBytes(rawBytes);
        setLastReceiptText(previewLines);
        setCart([]);
      } finally {
        setBusy(false);
      }
    },
    [
      session,
      activeShift,
      selectedLocationId,
      selectedRegisterId,
      cart,
      cartSummary,
      isOffline,
      locale,
      runSyncPull,
      uoms,
      reloadFromDexie,
      locations,
      activeCurrency,
    ]
  );

  const handleGenerateQris = async () => {
    if (!session || !selectedLocationId || isOffline) return;
    setBusy(true);
    qrisAbortRef.current?.abort();
    const ac = new AbortController();
    qrisAbortRef.current = ac;

    try {
      const intent = await createQRISIntent(
        session.access_token,
        { location_id: selectedLocationId, amount: cartSummary.grandTotal },
        locale
      );
      setQrisIntent(intent);
      setQrisStreamState("listening");

      void subscribeQRISStream(
        session.access_token,
        intent.id,
        (eventName, dataStr) => {
          if (eventName === "paid") {
            let paidRef = intent.external_ref;
            try {
              const parsed = JSON.parse(dataStr) as QRISIntent;
              setQrisIntent(parsed);
              paidRef = parsed.external_ref || paidRef;
            } catch {
              // Keep current intent ref
            }
            if (!qrisSettledRef.current.has(intent.id)) {
              qrisSettledRef.current.add(intent.id);
              setQrisStreamState("paid");
              void finalizeOrder("QRIS_DYNAMIC", cartSummary.grandTotal, paidRef);
            }
          }
        },
        ac.signal
      ).catch(() => {
        if (!ac.signal.aborted) {
          setQrisStreamState("error");
        }
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateQrisPaid = async () => {
    if (!session || !qrisIntent) return;
    setBusy(true);
    try {
      const updated = await simulateQRISPaid(session.access_token, qrisIntent.id, locale);
      setQrisIntent(updated);
      if (!qrisSettledRef.current.has(updated.id)) {
        qrisSettledRef.current.add(updated.id);
        setQrisStreamState("paid");
        await finalizeOrder("QRIS_DYNAMIC", cartSummary.grandTotal, updated.external_ref);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const sess = await posLogin(
        {
          tenant_code: loginCode.trim(),
          email: loginEmail.trim(),
          password: loginPassword,
        },
        locale
      );
      savePosProfile(sess);
      setSession(sess);
      setStatusBanner(locale === "id" ? `Berhasil masuk sebagai ${sess.user.full_name} (${sess.user.role_code}).` : `Signed in as ${sess.user.full_name} (${sess.user.role_code}).`);
      setAuthError(null);
      applyPreferences(sess.preferences);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setLogoutConfirmOpen(false);
    if (session && !isOffline) {
      try {
        await posLogout(session.access_token, locale);
      } catch {
        // Ignore network errors on logout
      }
    }
    try {
      const db = getPosDB();
      await db.transaction(
        "rw",
        [db.products, db.uoms, db.barcodes, db.priceTiers, db.balances, db.meta],
        async () => {
          await Promise.all([
            db.products.clear(),
            db.uoms.clear(),
            db.barcodes.clear(),
            db.priceTiers.clear(),
            db.balances.clear(),
          ]);
          const allMeta = await db.meta.toArray();
          const seqKeys = allMeta
            .map((m) => m.key)
            .filter((k) => typeof k === "string" && k.startsWith("sync_seq_"));
          if (seqKeys.length > 0) {
            await db.meta.bulkDelete(seqKeys);
          }
          await db.meta.delete("active_shift");
        }
      );
    } catch {
      // Ignore IndexedDB cleanup errors on logout
    }
    clearPosProfile();
    setSession(null);
    setActiveShift(null);
    setCart([]);
    setProducts([]);
    setUoms([]);
    setBarcodes([]);
    setPriceTiers([]);
    setBalances([]);
  };

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !selectedLocationId || !selectedRegisterId) return;
    setBusy(true);
    try {
      const sh = await openShift(
        session.access_token,
        {
          id: generateUUIDv7(),
          location_id: selectedLocationId,
          register_id: selectedRegisterId,
          opening_cash: openingCashInput.trim() || "0",
        },
        locale
      );
      setActiveShift(sh);
      await getPosDB().meta.put({ key: "active_shift", value: sh });
      setStatusBanner(null);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : "Failed to open shift");
    } finally {
      setBusy(false);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) return;
    e.preventDefault();

    const exactBc = barcodes.find((b) => b.barcode.toLowerCase() === raw);
    if (exactBc) {
      const matchedUom = uoms.find((u) => u.id === exactBc.product_uom_id);
      const matchedProd = matchedUom ? products.find((p) => p.id === matchedUom.product_id) : undefined;
      if (matchedProd && matchedUom) {
        addUomToCart(matchedProd, matchedUom, 1);
        setSearchQuery("");
        return;
      }
    }
    if (catalogItems.length === 1) {
      addUomToCart(catalogItems[0].product, catalogItems[0].baseUom, 1);
      setSearchQuery("");
    }
  };

  const selectedRegObj = registers.find((r) => r.id === selectedRegisterId);
  const selectedLocObj = locations.find((l) => l.id === selectedLocationId);
  const backofficeUrl = process.env.NEXT_PUBLIC_BACKOFFICE_URL ?? "/dashboard";
  const canOpenBackoffice =
    !!session && ["OWNER", "MANAGER", "WAREHOUSE", "ACCOUNTANT"].includes(session.user.role_code);

  return (
    <main className="pos-shell">
      <header className="pos-capsule">
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <strong style={{ fontSize: 17 }}>{dict.brand.name} {dict.pos.terminal.title}</strong>
            <div style={{ fontSize: 12, color: "var(--sv-text-muted)" }}>
              {session ? `${session.tenant.name} - ${selectedLocObj?.name || "Store"} (${selectedRegObj?.code || "REG-01"})` : dict.brand.tagline}
            </div>
          </div>
          {session && (
            <span
              id="pos-connection-status"
              className={`pos-badge ${isOffline ? "pos-badge-offline" : "pos-badge-online"}`}
              aria-live="polite"
            >
              {syncing ? dict.pos.status.syncing : isOffline ? dict.pos.status.offline : dict.pos.status.online}
            </span>
          )}
          {session && queuedOrders.length > 0 && (
            <span className="pos-badge pos-badge-offline numeric-cell">
              {dict.pos.terminal.queueBadge}: {queuedOrders.length}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {canOpenBackoffice ? (
            <a href={backofficeUrl} id="pos-back-to-backoffice" className="pos-btn pos-btn-sm" style={{ textDecoration: "none" }}>
              {locale === "id" ? "Backoffice" : "Backoffice"}
            </a>
          ) : !session ? (
            <a href="/" id="pos-back-to-showcase" className="pos-btn pos-btn-sm" style={{ textDecoration: "none" }}>
              {locale === "id" ? "Beranda Utama" : "Showcase"}
            </a>
          ) : null}
          <button
            type="button"
            className="pos-btn pos-btn-sm"
            onClick={() => setLocale((prev) => (prev === "en" ? "id" : "en"))}
          >
            {locale.toUpperCase()}
          </button>
          {session && activeShift && (
            <>
              <button
                type="button"
                className="pos-btn pos-btn-sm"
                disabled={isOffline || syncing}
                onClick={() => void flushOfflineQueue()}
              >
                {dict.pos.actions.syncNow}
              </button>
              <button
                type="button"
                className="pos-btn pos-btn-sm"
                onClick={() => void openOrdersModal()}
              >
                {dict.pos.actions.returnVoid}
              </button>
              <button
                type="button"
                className="pos-btn pos-btn-sm"
                onClick={() => {
                  setClosedShiftResult(null);
                  setCloseShiftOpen(true);
                }}
              >
                {dict.pos.shift.blindClose}
              </button>
            </>
          )}
          {session && (
            <button type="button" id="pos-btn-logout" className="pos-btn pos-btn-sm" onClick={() => setLogoutConfirmOpen(true)}>
              {dict.auth.signOut}
            </button>
          )}
        </div>
      </header>

      {isOffline && session && (
        <div className="pos-badge pos-badge-offline" style={{ padding: "10px 14px" }}>
          {dict.pos.terminal.offlineWarning}
        </div>
      )}

      {statusBanner && (
        <div className="pos-badge pos-badge-neutral" style={{ padding: "10px 14px" }}>
          {statusBanner}
        </div>
      )}

      {!session ? (
        <section className="pos-panel" style={{ maxWidth: 440, margin: "32px auto", width: "100%" }}>
          <h1 style={{ margin: "0 0 12px", fontSize: 22 }}>{dict.auth.signInTitle} (POS)</h1>
          {authError && (
            <div className="pos-badge pos-badge-offline" style={{ marginBottom: 12, width: "100%" }}>
              {authError}
            </div>
          )}
          <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.auth.workspaceCode}
              <input
                type="text"
                name="organization"
                autoComplete="organization"
                className="pos-input pos-mono"
                style={{ marginTop: 4 }}
                value={loginCode}
                onChange={(e) => setLoginCode(e.target.value)}
                required
              />
            </label>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.auth.email}
              <input
                type="email"
                name="email"
                autoComplete="email"
                className="pos-input"
                style={{ marginTop: 4 }}
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
              />
            </label>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.auth.password}
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                className="pos-input"
                style={{ marginTop: 4 }}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="pos-btn pos-btn-primary" disabled={busy}>
              {dict.auth.signInBtn}
            </button>
          </form>
        </section>
      ) : !["OWNER", "MANAGER", "CASHIER"].includes(session.user.role_code) ? (
        <section className="pos-panel" style={{ maxWidth: 500, margin: "28px auto", width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>
            {locale === "id" ? "Akses Terminal Kasir Dibatasi" : "POS Terminal Access Restricted"}
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: "var(--sv-text-muted)", lineHeight: 1.55 }}>
            {locale === "id"
              ? `Akun Anda (${session.user.email} - ${session.user.role_code}) tidak memiliki izin membuka kasir POS. Gunakan Backoffice untuk operasional gudang dan laporan.`
              : `Your account (${session.user.email} - ${session.user.role_code}) does not have POS cashier permissions. Use Backoffice for warehouse and reporting workflows.`}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a href={backofficeUrl} className="pos-btn pos-btn-primary" style={{ textDecoration: "none" }}>
              {locale === "id" ? "Kembali ke Backoffice" : "Return to Backoffice"}
            </a>
            <button type="button" className="pos-btn" onClick={() => setLogoutConfirmOpen(true)}>
              {dict.auth.signOut}
            </button>
          </div>
        </section>
      ) : !activeShift ? (
        <section className="pos-panel" style={{ maxWidth: 500, margin: "28px auto", width: "100%" }}>
          <h1 style={{ margin: "0 0 8px", fontSize: 22 }}>{dict.pos.shift.open}</h1>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "var(--sv-text-muted)" }}>
            {dict.pos.shift.openPrompt}
          </p>
          <form onSubmit={handleOpenShift} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.pos.terminal.registerLabel}
              <select
                className="pos-input"
                style={{ marginTop: 4 }}
                value={selectedRegisterId}
                onChange={(e) => setSelectedRegisterId(e.target.value)}
              >
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} - {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.pos.shift.openingCash}
              <input
                type="text"
                inputMode="decimal"
                className="pos-input pos-mono"
                style={{ marginTop: 4 }}
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="pos-btn pos-btn-primary" disabled={busy || !selectedRegisterId}>
              {dict.pos.shift.open}
            </button>
          </form>
        </section>
      ) : (
        <div className="pos-workspace-grid">
          <section className="pos-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
              <input
                ref={searchInputRef}
                type="search"
                className="pos-input"
                style={{ flex: "1 1 280px" }}
                placeholder={dict.pos.terminal.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="group" aria-label={dict.pos.layouts.label}>
                {(["visual_grid", "compact_list", "large_tiles", "dense_table"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`pos-btn pos-btn-sm ${viewMode === mode ? "pos-btn-primary" : ""}`}
                    onClick={() => setViewMode(mode)}
                  >
                    {dict.pos.layouts[mode]}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pos-btn pos-btn-sm ${selectedCategory === cat ? "pos-btn-primary" : ""}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat === "ALL"
                    ? dict.pos.actions.allCategories
                    : locale === "id"
                    ? (
                        {
                          Staples: "Sembako & Pokok",
                          Groceries: "Bahan Masak",
                          Beverages: "Minuman",
                          Dairy: "Susu & Olahan",
                          Snacks: "Makanan Ringan",
                          Household: "Rumah Tangga",
                          "Personal Care": "Perawatan Diri",
                          "Fresh & Bakery": "Segar & Roti",
                        } as Record<string, string>
                      )[cat] || cat
                    : cat}
                </button>
              ))}
            </div>

            <PosCatalog
              items={catalogItems}
              viewMode={viewMode}
              currencyCode={activeCurrency}
              onAddProduct={(item) => addUomToCart(item.product, item.baseUom, 1)}
              labels={{
                inStock: dict.pos.terminal.inStock,
                add: dict.pos.actions.add,
              }}
            />
          </section>

          <aside className="pos-panel" style={{ display: "flex", flexDirection: "column", gap: 14, position: "sticky", top: 92 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <strong style={{ fontSize: 16 }}>Cart ({cart.length})</strong>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="pos-btn pos-btn-sm" onClick={() => void handleHoldCart()}>
                  {dict.pos.actions.hold}
                </button>
                {heldCarts.length > 0 && (
                  <button type="button" className="pos-btn pos-btn-sm" onClick={() => setHeldModalOpen(true)}>
                    {dict.pos.actions.recallCart} ({heldCarts.length})
                  </button>
                )}
                {cart.length > 0 && (
                  <button type="button" className="pos-btn pos-btn-crimson pos-btn-sm" onClick={() => setCart([])}>
                    {dict.pos.actions.clearCart}
                  </button>
                )}
              </div>
            </div>

            {cart.length === 0 ? (
              <p style={{ color: "var(--sv-text-muted)", fontSize: 14, margin: "20px 0" }}>
                {dict.pos.terminal.emptyCart}
              </p>
            ) : (
              <div className="pos-list-stack" style={{ maxHeight: 380, overflowY: "auto" }}>
                {cart.map((line, idx) => {
                  const prod = products.find((p) => p.id === line.product_id);
                  const uom = uoms.find((u) => u.id === line.product_uom_id);
                  const lineCents = (parseDecimalScaled(line.qty_uom, 4) * parseDecimalScaled(line.unit_price, 2)) / 10000n;
                  return (
                    <div key={`${line.product_id}:${line.product_uom_id}`} className="pos-list-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{line.name}</div>
                          <div className="pos-mono" style={{ fontSize: 11, color: "var(--sv-text-muted)" }}>
                            {line.sku} - {formatCurrency(line.unit_price, activeCurrency)} / {line.uom_code}
                          </div>
                        </div>
                        <span className="pos-price">{formatCurrency(formatScaled(lineCents, 2), activeCurrency)}</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <button
                            type="button"
                            className="pos-btn pos-btn-sm"
                            aria-label="Decrease quantity"
                            onClick={() => prod && uom && addUomToCart(prod, uom, -1)}
                          >
                            -
                          </button>
                          <span className="numeric-cell pos-mono" style={{ minWidth: 28, textAlign: "center", fontWeight: 700 }}>
                            {line.qty_uom}
                          </span>
                          <button
                            type="button"
                            className="pos-btn pos-btn-sm"
                            aria-label="Increase quantity"
                            onClick={() => prod && uom && addUomToCart(prod, uom, 1)}
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="pos-btn pos-btn-sm"
                          onClick={() => cycleLineUom(idx)}
                          title={dict.pos.actions.switchUnit}
                        >
                          {line.uom_code} (F3)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ borderTop: "1px solid var(--sv-border)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span>{dict.pos.terminal.subtotal}</span>
                <span className="numeric-cell">{formatCurrency(cartSummary.subtotal, activeCurrency)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--sv-text-muted)" }}>
                <span>{dict.pos.terminal.tax}</span>
                <span className="numeric-cell">{formatCurrency(cartSummary.taxAmount, activeCurrency)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 4 }}>
                <strong style={{ fontSize: 16 }}>{dict.pos.terminal.grandTotal}</strong>
                <span className="pos-price" style={{ fontSize: 26 }}>{formatCurrency(cartSummary.grandTotal, activeCurrency)}</span>
              </div>
            </div>

            <button
              type="button"
              className="pos-btn pos-btn-primary"
              style={{ width: "100%", minHeight: 52, fontSize: 16 }}
              disabled={cart.length === 0}
              onClick={openPaymentModal}
            >
              {dict.pos.actions.pay}
            </button>
          </aside>
        </div>
      )}

      <PaymentModal
        open={payOpen}
        currencyCode={activeCurrency}
        grandTotal={cartSummary.grandTotal}
        isOffline={isOffline}
        receiptText={lastReceiptText}
        activeMethod={payMethod}
        onChangeMethod={setPayMethod}
        tenderedCash={tenderedCash}
        onChangeTenderedCash={setTenderedCash}
        externalRef={externalRef}
        onChangeExternalRef={setExternalRef}
        qrisIntent={qrisIntent}
        qrisStreamState={qrisStreamState}
        busy={busy}
        bridgeStatus={bridgeStatus}
        onGenerateQris={() => void handleGenerateQris()}
        onSimulateQrisPaid={() => void handleSimulateQrisPaid()}
        onCompletePayment={() => void finalizeOrder(payMethod, tenderedCash, externalRef)}
        onPrintBridge={async () => {
          if (!lastReceiptBytes) return;
          setBusy(true);
          try {
            const res = await printViaLocalBridge(bytesToBase64(lastReceiptBytes));
            setBridgeStatus(`Print Bridge: ${res.status} (${res.bytes} bytes, ${res.mode})`);
          } catch (err) {
            setBridgeStatus(err instanceof Error ? err.message : "Print bridge offline on :9191");
          } finally {
            setBusy(false);
          }
        }}
        onBrowserPrint={() => window.print()}
        onNewSale={() => {
          qrisAbortRef.current?.abort();
          setPayOpen(false);
          setLastReceiptText(null);
          searchInputRef.current?.focus();
        }}
        onClose={() => {
          qrisAbortRef.current?.abort();
          setPayOpen(false);
        }}
        t={dict.pos.payment}
      />

      <BlindCloseModal
        open={closeShiftOpen}
        currencyCode={activeCurrency}
        shift={activeShift}
        closedResult={closedShiftResult}
        busy={busy}
        onSubmitClose={async (actualCashCounted) => {
          if (!session || !activeShift) return;
          setBusy(true);
          try {
            const res = await closeShift(session.access_token, activeShift.id, actualCashCounted, locale);
            setClosedShiftResult(res);
            setActiveShift(null);
            await getPosDB().meta.delete("active_shift");
          } catch (err) {
            setStatusBanner(err instanceof Error ? err.message : "Close shift failed");
          } finally {
            setBusy(false);
          }
        }}
        onClose={() => setCloseShiftOpen(false)}
        t={dict.pos.shift}
      />

      <HeldCartsModal
        open={heldModalOpen}
        heldCarts={heldCarts}
        onRestore={async (id) => {
          const target = heldCarts.find((h) => h.id === id);
          if (target) {
            setCart(target.items);
            const db = getPosDB();
            await db.heldCarts.delete(id);
            setHeldCarts(await db.heldCarts.orderBy("held_at").reverse().toArray());
            setHeldModalOpen(false);
          }
        }}
        onDelete={async (id) => {
          const db = getPosDB();
          await db.heldCarts.delete(id);
          setHeldCarts(await db.heldCarts.orderBy("held_at").reverse().toArray());
        }}
        onClose={() => setHeldModalOpen(false)}
      />

      <OrdersReturnModal
        open={ordersModalOpen}
        currencyCode={activeCurrency}
        orders={recentOrders}
        queuedOrders={queuedOrders}
        busy={busy}
        statusMsg={ordersStatusMsg}
        onSavePin={async (pin) => {
          if (!session) return;
          setBusy(true);
          try {
            await setSupervisorPIN(session.access_token, pin, locale);
            setOrdersStatusMsg("Supervisor PIN updated.");
          } catch (err) {
            setOrdersStatusMsg(err instanceof Error ? err.message : "Failed to save PIN");
          } finally {
            setBusy(false);
          }
        }}
        onSubmitReturn={async (orderId, supEmail, supPin, condition, reason) => {
          if (!session) return;
          setBusy(true);
          try {
            await returnPosOrder(
              session.access_token,
              orderId,
              { supervisor_email: supEmail, supervisor_pin: supPin, restock_condition: condition, reason },
              locale
            );
            setOrdersStatusMsg("Return authorized and inventory ledger updated.");
            const refreshed = await listPosOrders(session.access_token, locale);
            setRecentOrders(refreshed);
            if (selectedLocationId) {
              await runSyncPull(session.access_token, selectedLocationId, locale);
            }
          } catch (err) {
            setOrdersStatusMsg(err instanceof Error ? err.message : "Return rejected");
          } finally {
            setBusy(false);
          }
        }}
        onClose={() => setOrdersModalOpen(false)}
        t={dict.pos.orders}
      />

      {logoutConfirmOpen && (
        <div className="pos-modal-backdrop" role="alertdialog" aria-modal="true" onClick={() => setLogoutConfirmOpen(false)}>
          <div className="pos-modal" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: 0, fontSize: 19 }}>
              {locale === "id" ? "Konfirmasi Keluar dari POS" : "Confirm POS Sign Out"}
            </h2>
            <p style={{ margin: 0, fontSize: 14, color: "var(--sv-text-muted)", lineHeight: 1.55 }}>
              {activeShift
                ? (locale === "id"
                    ? "PERINGATAN: Shift kasir masih TERBUKA. Jika keluar sekarang, pastikan Anda sudah mencatat kas fisik atau menutup shift terlebih dahulu."
                    : "WARNING: A cashier shift is still OPEN. Close your shift first if you are finishing your shift.")
                : (locale === "id"
                    ? "Apakah Anda yakin ingin keluar dari sesi terminal kasir ini?"
                    : "Are you sure you want to sign out of this POS terminal session?")}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="pos-btn" onClick={() => setLogoutConfirmOpen(false)}>
                {locale === "id" ? "Batal" : "Cancel"}
              </button>
              <button type="button" id="pos-confirm-logout" className="pos-btn pos-btn-crimson" onClick={() => void handleLogout()}>
                {dict.auth.signOut}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
