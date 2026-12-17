"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  listBalances,
  listLedger,
  listLocations,
  listProducts,
  recordMovement,
  type BalanceItem,
  type LedgerEntryItem,
  type LocationItem,
  type ProductItem,
} from "@/lib/api";

export default function InventoryPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [balances, setBalances] = useState<BalanceItem[]>([]);
  const [totalValuation, setTotalValuation] = useState("0.00");
  const [ledger, setLedger] = useState<LedgerEntryItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [txFilter, setTxFilter] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Movement form
  const [locationId, setLocationId] = useState("");
  const [productId, setProductId] = useState("");
  const [txType, setTxType] = useState("GRN_IN");
  const [refNumber, setRefNumber] = useState("GRN-2026-001");
  const [qtyDelta, setQtyDelta] = useState("120");
  const [unitCost, setUnitCost] = useState("10000");
  const [notes, setNotes] = useState("");

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [balRes, ledRes, locRes, prodRes] = await Promise.all([
        listBalances(token, locale),
        listLedger(token, txFilter, locale),
        listLocations(token, locale),
        listProducts(token, "", locale),
      ]);
      setBalances(balRes.items);
      setTotalValuation(balRes.total_valuation);
      setLedger(ledRes.items);
      setLocations(locRes.items);
      setProducts(prodRes.items);
      if (!locationId && locRes.items.length > 0) setLocationId(locRes.items[0].id);
      if (!productId && prodRes.items.length > 0) setProductId(prodRes.items[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load inventory data");
    } finally {
      setLoading(false);
    }
  }, [token, locale, txFilter, locationId, productId]);

  useEffect(() => {
    if (token) {
      void loadData();
    }
  }, [token, loadData]);

  async function handleSubmitMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !locationId || !productId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await recordMovement(
        token,
        {
          location_id: locationId,
          product_id: productId,
          tx_type: txType,
          ref_number: refNumber,
          qty_delta: qtyDelta,
          unit_cost: unitCost,
          notes,
        },
        locale
      );
      setStatusMsg(
        isID
          ? `Mutasi ${refNumber} tercatat. Saldo baru: ${res.qty_after}, Moving WAC: Rp${Number(res.new_avg_cost).toLocaleString("en-US")}`
          : `Movement ${refNumber} posted. New balance: ${res.qty_after}, Moving WAC: Rp${Number(res.new_avg_cost).toLocaleString("en-US")}`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Movement failed");
    }
  }

  return (
    <AppShell>
      {!hydrated ? (
        <div className="sv-panel"><p className="sv-muted">Loading...</p></div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.inventory.title}</h1>
          <p className="sv-muted">{isID ? "Masuk ke workspace terlebih dahulu untuk melihat Kartu Stok." : "Sign in to view Stock Ledger and balances."}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.inventory.title}</h1>
              <p className="sv-muted" style={{ margin: "4px 0 0" }}>{dict.inventory.subtitle}</p>
            </div>
            <span className="sv-badge sv-badge-emerald">Append-Only RLS Guarded</span>
          </section>

          {errorMsg ? <div className="sv-error-box" role="alert" id="inventory-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="inventory-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          {/* Valuation KPI Strip */}
          <div className="sv-grid-3">
            <article className="sv-panel">
              <div className="sv-muted">{dict.inventory.totalValuation}</div>
              <div className="numeric-cell" id="kpi-total-valuation" style={{ fontSize: 28, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 6 }}>
                Rp{Number(totalValuation).toLocaleString("en-US", { maximumFractionDigits: 2 })}
              </div>
            </article>
            <article className="sv-panel">
              <div className="sv-muted">{dict.inventory.activeBalances}</div>
              <div className="numeric-cell" style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{balances.length}</div>
            </article>
            <article className="sv-panel">
              <div className="sv-muted">{dict.inventory.ledgerEvents}</div>
              <div className="numeric-cell" style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{ledger.length}</div>
            </article>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {/* Record Movement via LedgerService */}
            <section className="sv-panel">
              <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.inventory.recordMovement}</h2>
              <form onSubmit={handleSubmitMovement} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, alignItems: "end" }}>
                <div className="sv-field">
                  <label htmlFor="mov-loc">{isID ? "Lokasi" : "Location"}</label>
                  <select id="mov-loc" className="sv-input" value={locationId} onChange={(e) => setLocationId(e.target.value)} required>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>{l.code} | {l.name}</option>
                    ))}
                  </select>
                </div>
                <div className="sv-field">
                  <label htmlFor="mov-prod">{isID ? "Produk (SKU)" : "Product (SKU)"}</label>
                  <select id="mov-prod" className="sv-input" value={productId} onChange={(e) => setProductId(e.target.value)} required>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.sku} | {p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="sv-field">
                  <label htmlFor="mov-type">{isID ? "Jenis Mutasi" : "Event Type"}</label>
                  <select id="mov-type" className="sv-input" value={txType} onChange={(e) => setTxType(e.target.value)}>
                    <option value="GRN_IN">GRN_IN (+ Inbound)</option>
                    <option value="POS_SALE">POS_SALE (- Outbound)</option>
                    <option value="OPNAME_ADJ">OPNAME_ADJ (+/-)</option>
                    <option value="MANUAL_ADJ">MANUAL_ADJ (+/-)</option>
                  </select>
                </div>
                <div className="sv-field">
                  <label htmlFor="mov-ref">{isID ? "Nomor Referensi" : "Reference Number"}</label>
                  <input id="mov-ref" className="sv-input sv-mono" value={refNumber} onChange={(e) => setRefNumber(e.target.value)} required />
                </div>
                <div className="sv-field">
                  <label htmlFor="mov-qty">{isID ? "Qty Delta (Base UoM)" : "Qty Delta (Base UoM)"}</label>
                  <input id="mov-qty" className="sv-input numeric-cell" value={qtyDelta} onChange={(e) => setQtyDelta(e.target.value)} required />
                </div>
                <div className="sv-field">
                  <label htmlFor="mov-cost">{isID ? "Harga Pokok Masuk / Unit" : "Unit Cost (Inbound)"}</label>
                  <input id="mov-cost" className="sv-input numeric-cell" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
                </div>
                <div className="sv-field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="mov-notes">{isID ? "Catatan" : "Notes"}</label>
                  <input id="mov-notes" className="sv-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional audit notes" />
                </div>
                <div style={{ gridColumn: "1 / -1" }}>
                  <button type="submit" className="sv-btn sv-btn-primary" id="btn-submit-movement" style={{ width: "100%" }} disabled={products.length === 0}>
                    {dict.inventory.recordMovement}
                  </button>
                </div>
              </form>
            </section>

            {/* Stock Balances Table */}
            <section className="sv-panel">
              <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                {isID ? "Saldo & Moving WAC per Lokasi" : "Stock Balances & Moving WAC"}
              </h2>
              {loading ? (
                <p className="sv-muted">Loading...</p>
              ) : balances.length === 0 ? (
                <p className="sv-muted">{isID ? "Belum ada saldo stok. Catat GRN_IN terlebih dahulu." : "No stock balances yet. Post a GRN_IN movement first."}</p>
              ) : (
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <th>{isID ? "Lokasi" : "Location"}</th>
                        <th>SKU</th>
                        <th className="num">{isID ? "Saldo" : "On Hand"}</th>
                        <th className="num">Moving WAC</th>
                        <th className="num">{isID ? "Valuasi" : "Valuation"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {balances.map((b) => (
                        <tr key={`${b.location_id}-${b.product_id}`}>
                          <td><strong>{b.location_code}</strong></td>
                          <td className="sv-mono">{b.sku}</td>
                          <td className="num numeric-cell"><strong>{Number(b.qty_on_hand).toLocaleString("en-US")} {b.base_uom_code}</strong></td>
                          <td className="num numeric-cell">Rp{Number(b.avg_cost).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                          <td className="num numeric-cell">Rp{Number(b.valuation).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Immutable Stock Ledger Table */}
          <section className="sv-panel">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? "Riwayat Immutable Stock Ledger" : "Immutable Stock Ledger Audit Trail"}
              </h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {["ALL", "GRN_IN", "POS_SALE", "TRANSFER_OUT", "TRANSFER_IN", "OPNAME_ADJ"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`sv-chip ${txFilter === t ? "is-active" : ""}`}
                    onClick={() => setTxFilter(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {ledger.length === 0 ? (
              <p className="sv-muted">{isID ? "Belum ada mutasi tercatat pada filter ini." : "No ledger events recorded for this filter."}</p>
            ) : (
              <div className="sv-table-wrap">
                <table className="sv-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Type</th>
                      <th>SKU</th>
                      <th>{isID ? "Lokasi" : "Location"}</th>
                      <th className="num">Delta</th>
                      <th className="num">After</th>
                      <th className="num">Unit Cost</th>
                      <th className="num">Total Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((row) => (
                      <tr key={row.id}>
                        <td className="sv-mono"><strong>{row.ref_number}</strong></td>
                        <td><span className="sv-badge sv-badge-accent">{row.tx_type}</span></td>
                        <td className="sv-mono">{row.sku}</td>
                        <td>{row.location_name}</td>
                        <td className="num numeric-cell" style={{ fontWeight: 700, color: Number(row.qty_delta) >= 0 ? "var(--sv-emerald-text)" : "var(--sv-crimson-text)" }}>
                          {Number(row.qty_delta) > 0 ? `+${Number(row.qty_delta)}` : Number(row.qty_delta)}
                        </td>
                        <td className="num numeric-cell"><strong>{Number(row.qty_after)}</strong></td>
                        <td className="num numeric-cell">Rp{Number(row.unit_cost).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                        <td className="num numeric-cell">Rp{Number(row.total_cost_delta).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
