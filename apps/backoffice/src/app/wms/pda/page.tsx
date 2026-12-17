"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  listOpnames,
  listPOs,
  postGRN,
  submitOpnameCounts,
  type OpnameView,
  type POView,
} from "@/lib/api";

export default function MobilePdaPage() {
  const { dict, locale, toggleLocale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [pos, setPos] = useState<POView[]>([]);
  const [opnames, setOpnames] = useState<OpnameView[]>([]);
  const [scanQty, setScanQty] = useState(1);
  const [countQty, setCountQty] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPda = useCallback(async () => {
    if (!token) return;
    try {
      const [poR, opR] = await Promise.all([listPOs(token, locale), listOpnames(token, locale)]);
      setPos(poR.items);
      setOpnames(opR.items);
      const firstOp = opR.items.find((o) => o.status === "COUNTING" || o.status === "REVIEW_VARIANCE");
      if (firstOp?.items[0]?.counted_qty_base) {
        setCountQty(Number(firstOp.items[0].counted_qty_base));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load PDA jobs");
    }
  }, [token, locale]);

  useEffect(() => {
    if (token) {
      void loadPda();
    }
  }, [token, loadPda]);

  const activePO = pos.find((p) => p.status === "APPROVED" || p.status === "PARTIALLY_RECEIVED");
  const activeOp = opnames.find((o) => o.status === "COUNTING" || o.status === "REVIEW_VARIANCE");

  async function handlePdaReceive() {
    if (!token || !activePO || !activePO.items[0]) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await postGRN(
        token,
        activePO.id,
        {
          grn_number: `PDA-GRN-${Date.now().toString().slice(-6)}`,
          landed_cost: "0",
          lines: [{ po_item_id: activePO.items[0].id, qty_received_doc: String(scanQty) }],
        },
        locale
      );
      setStatusMsg(`${res.grn_number} posted (${res.po_status}).`);
      setScanQty(1);
      await loadPda();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "GRN scan failed");
    }
  }

  async function handlePdaSubmitCount() {
    if (!token || !activeOp || !activeOp.items[0]) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await submitOpnameCounts(
        token,
        activeOp.id,
        [{ opname_item_id: activeOp.items[0].id, counted_qty_base: String(countQty) }],
        locale
      );
      setStatusMsg(`Saved ${countQty} for ${activeOp.items[0].sku} (${res.status}).`);
      await loadPda();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Count save failed");
    }
  }

  return (
    <div style={{ maxWidth: 420, margin: "0 auto", padding: "12px 12px 32px", display: "flex", flexDirection: "column", gap: 12 }}>
      <header className="sv-top-capsule" style={{ position: "static", padding: "10px 12px" }}>
        <div>
          <strong style={{ fontSize: 16 }}>Stockvera PDA</strong>
          <div className="sv-brand-sub">{session ? session.tenant.code : "Warehouse Floor"}</div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="sv-btn sv-btn-subtle" style={{ minHeight: 44 }} onClick={toggleLocale}>
            {locale.toUpperCase()}
          </button>
          <Link href="/wms" className="sv-btn sv-btn-outline" style={{ minHeight: 44 }} id="pda-back-link">
            WMS
          </Link>
        </div>
      </header>

      {errorMsg ? <div className="sv-error-box" role="alert">{errorMsg}</div> : null}
      {statusMsg ? (
        <div className="sv-panel" role="status" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700, padding: 12 }}>
          {statusMsg}
        </div>
      ) : null}

      {!hydrated ? (
        <div className="sv-panel"><p className="sv-muted">Loading...</p></div>
      ) : !session ? (
        <div className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ fontSize: 18, fontWeight: 800 }}>{dict.pda.title}</h1>
          <Link href="/login" className="sv-btn sv-btn-primary" style={{ minHeight: 48 }}>{dict.auth.signInBtn}</Link>
        </div>
      ) : (
        <>
          <section className="sv-panel" style={{ padding: 14 }}>
            <h1 style={{ fontSize: 18, fontWeight: 800 }}>{dict.pda.title}</h1>
            <p className="sv-muted" style={{ margin: "4px 0 0" }}>{dict.pda.subtitle}</p>
          </section>

          {/* Card 1: Mobile GRN Receiving */}
          <section className="sv-panel" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 15 }}>{isID ? "Terima Barang (PO Scan)" : "Receiving Scan (PO)"}</strong>
              <span className="sv-badge sv-badge-accent">{activePO ? activePO.po_number : "NONE"}</span>
            </div>
            {activePO && activePO.items[0] ? (
              <>
                <div>
                  <div className="sv-mono" style={{ fontSize: 13 }}>{activePO.items[0].sku}</div>
                  <strong>{activePO.items[0].product_name}</strong>
                  <div className="sv-muted numeric-cell">
                    {Number(activePO.items[0].qty_received)} / {Number(activePO.items[0].qty_ordered)} {activePO.items[0].uom_code}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <button type="button" className="sv-btn sv-btn-outline" style={{ minWidth: 56, minHeight: 52, fontSize: 20 }} onClick={() => setScanQty((q) => Math.max(1, q - 1))}>-</button>
                  <strong className="numeric-cell" style={{ fontSize: 28 }}>{scanQty}</strong>
                  <button type="button" id="btn-pda-scan-plus" className="sv-btn sv-btn-primary" style={{ minWidth: 56, minHeight: 52, fontSize: 20 }} onClick={() => setScanQty((q) => q + 1)}>+</button>
                </div>
                <button type="button" id="btn-pda-post-grn" className="sv-btn sv-btn-primary" style={{ minHeight: 48, width: "100%" }} onClick={() => void handlePdaReceive()}>
                  {isID ? "Posting GRN Sekarang" : "Post Scanned GRN"}
                </button>
              </>
            ) : (
              <p className="sv-muted">{isID ? "Tidak ada PO terbuka." : "No open purchase orders to receive."}</p>
            )}
          </section>

          {/* Card 2: Mobile Blind Stocktake */}
          <section className="sv-panel" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 15 }}>{isID ? "Hitung Fisik Buta" : "Blind Cycle Count"}</strong>
              <span className="sv-badge sv-badge-emerald">{activeOp ? activeOp.opname_number : "NONE"}</span>
            </div>
            {activeOp && activeOp.items[0] ? (
              <>
                <div style={{ padding: "8px 10px", borderRadius: 10, background: "var(--sv-amber-bg)", color: "var(--sv-amber-text)", fontSize: 12, fontWeight: 700 }}>
                  BLIND MODE: System balance hidden
                </div>
                <div>
                  <div className="sv-mono" style={{ fontSize: 13 }}>{activeOp.items[0].sku}</div>
                  <strong>{activeOp.items[0].product_name}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <button type="button" className="sv-btn sv-btn-outline" style={{ minWidth: 56, minHeight: 52, fontSize: 20 }} onClick={() => setCountQty((q) => Math.max(0, q - 1))}>-</button>
                  <strong className="numeric-cell" style={{ fontSize: 28 }}>{countQty}</strong>
                  <button type="button" id="btn-pda-count-plus" className="sv-btn sv-btn-primary" style={{ minWidth: 56, minHeight: 52, fontSize: 20 }} onClick={() => setCountQty((q) => q + 1)}>+</button>
                </div>
                <button type="button" id="btn-pda-save-count" className="sv-btn sv-btn-primary" style={{ minHeight: 48, width: "100%" }} onClick={() => void handlePdaSubmitCount()}>
                  {isID ? "Simpan Hitungan Fisik" : "Save Physical Count"}
                </button>
              </>
            ) : (
              <p className="sv-muted">{isID ? "Tidak ada sesi opname aktif." : "No active stock opname session."}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
