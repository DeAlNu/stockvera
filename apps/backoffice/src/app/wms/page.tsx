"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  approveOpname,
  consumeBatchFEFO,
  createPO,
  createSupplier,
  dispatchTransfer,
  listBalances,
  listBatches,
  listLocations,
  listOpnames,
  listPOs,
  listProducts,
  listReorderAlerts,
  listSuppliers,
  listTransfers,
  postGRN,
  receiveBatch,
  receiveTransfer,
  setReorderPoint,
  startOpname,
  submitOpnameCounts,
  type BalanceItem,
  type BatchItem,
  type LocationItem,
  type OpnameView,
  type POView,
  type ProductItem,
  type ReorderAlertItem,
  type SupplierItem,
  type TransferView,
} from "@/lib/api";

type WmsTab = "procurement" | "transfers" | "opname" | "alerts" | "batches";

export default function WmsPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [tab, setTab] = useState<WmsTab>("procurement");
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [pos, setPos] = useState<POView[]>([]);
  const [transfers, setTransfers] = useState<TransferView[]>([]);
  const [opnames, setOpnames] = useState<OpnameView[]>([]);
  const [alerts, setAlerts] = useState<ReorderAlertItem[]>([]);
  const [balances, setBalances] = useState<BalanceItem[]>([]);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Supplier & PO forms
  const [supCode, setSupCode] = useState("SUP-01");
  const [supName, setSupName] = useState("PT Sembako Nusantara");
  const [poNumber, setPoNumber] = useState("");
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poDestId, setPoDestId] = useState("");
  const [poProdId, setPoProdId] = useState("");
  const [poUomId, setPoUomId] = useState("");
  const [poQty, setPoQty] = useState("10");
  const [poCost, setPoCost] = useState("120000");

  // Partial GRN inline inputs keyed by po.id
  const [grnQtyByPo, setGrnQtyByPo] = useState<Record<string, string>>({});
  const [grnLandedByPo, setGrnLandedByPo] = useState<Record<string, string>>({});

  // Transfer form
  const [trfSrcId, setTrfSrcId] = useState("");
  const [trfDstId, setTrfDstId] = useState("");
  const [trfProdId, setTrfProdId] = useState("");
  const [trfUomId, setTrfUomId] = useState("");
  const [trfQty, setTrfQty] = useState("24");
  const [recvQtyByTr, setRecvQtyByTr] = useState<Record<string, string>>({});
  const [recvReasonByTr, setRecvReasonByTr] = useState<Record<string, string>>({});

  // Opname form & counts keyed by item.id
  const [opnLocId, setOpnLocId] = useState("");
  const [opnBlind, setOpnBlind] = useState(true);
  const [opnCountByItem, setOpnCountByItem] = useState<Record<string, string>>({});

  // Reorder alert form
  const [rpLocId, setRpLocId] = useState("");
  const [rpProdId, setRpProdId] = useState("");
  const [rpQty, setRpQty] = useState("25");

  // FEFO batch forms
  const [batLocId, setBatLocId] = useState("");
  const [batProdId, setBatProdId] = useState("");
  const [batNumber, setBatNumber] = useState("LOT-NEW-01");
  const [batExpiry, setBatExpiry] = useState("2027-06-30");
  const [batQty, setBatQty] = useState("12");
  const [batCost, setBatCost] = useState("18000");
  const [conLocId, setConLocId] = useState("");
  const [conProdId, setConProdId] = useState("");
  const [conQty, setConQty] = useState("3");
  const [conReason, setConReason] = useState("Manual FEFO picking dispatch");

  const loadAll = useCallback(async () => {
    if (!token) return;
    setErrorMsg(null);
    try {
      const [locR, prodR, supR, poR, trR, opR, alR, balR, batR] = await Promise.all([
        listLocations(token, locale),
        listProducts(token, "", locale),
        listSuppliers(token, locale),
        listPOs(token, locale),
        listTransfers(token, locale),
        listOpnames(token, locale),
        listReorderAlerts(token, locale),
        listBalances(token, locale),
        listBatches(token, locale),
      ]);
      setLocations(locR.items);
      setProducts(prodR.items);
      setSuppliers(supR.items);
      setPos(poR.items);
      setTransfers(trR.items);
      setOpnames(opR.items);
      setAlerts(alR.items);
      setBalances(balR.items);
      setBatches(batR.items || []);

      if (!poSupplierId && supR.items.length > 0) setPoSupplierId(supR.items[0].id);
      if (!poDestId && locR.items.length > 0) {
        const wh = locR.items.find((l) => l.location_type === "WAREHOUSE") || locR.items[0];
        const st = locR.items.find((l) => l.location_type === "STORE") || locR.items[locR.items.length - 1];
        setPoDestId(wh.id);
        setTrfSrcId(wh.id);
        setTrfDstId(st.id);
        setOpnLocId(st.id);
        setRpLocId(st.id);
        setBatLocId(wh.id);
        setConLocId(wh.id);
      }
      if (!poProdId && prodR.items.length > 0) {
        const p = prodR.items[0];
        setPoProdId(p.id);
        setTrfProdId(p.id);
        setRpProdId(p.id);
        setBatProdId(p.id);
        setConProdId(p.id);
        const prefUom = p.uoms.find((u) => !u.is_base_uom) || p.uoms[0];
        if (prefUom) setPoUomId(prefUom.id);
        if (p.uoms[0]) setTrfUomId(p.uoms[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load WMS data");
    }
  }, [token, locale, poSupplierId, poDestId, poProdId]);

  useEffect(() => {
    if (token) {
      void loadAll();
    }
  }, [token, loadAll]);

  const selectedPoProd = products.find((p) => p.id === poProdId);
  const selectedTrfProd = products.find((p) => p.id === trfProdId);

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const sup = await createSupplier(token, { code: supCode, name: supName, payment_term_days: 14 }, locale);
      setSuppliers((prev) => [...prev, sup]);
      setPoSupplierId(sup.id);
      setStatusMsg(isID ? `Pemasok ${sup.code} ditambahkan.` : `Supplier ${sup.code} created.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create supplier");
    }
  }

  async function handleCreatePO(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !poSupplierId || !poDestId || !poProdId || !poUomId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await createPO(
        token,
        {
          po_number: poNumber || `PO-${Date.now().toString().slice(-6)}`,
          supplier_id: poSupplierId,
          dest_location_id: poDestId,
          items: [{ product_id: poProdId, product_uom_id: poUomId, qty_ordered: poQty, unit_cost: poCost }],
        },
        locale
      );
      setPoNumber("");
      setStatusMsg(isID ? `PO ${created.po_number} dibuat.` : `Purchase Order ${created.po_number} created.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create PO");
    }
  }

  async function handlePostGRN(po: POView) {
    if (!token || po.items.length === 0) return;
    const item = po.items[0];
    const remaining = Math.max(0, Number(item.qty_ordered) - Number(item.qty_received));
    const qtyDoc = grnQtyByPo[po.id] ?? String(remaining);
    const landed = grnLandedByPo[po.id] ?? "0";
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await postGRN(
        token,
        po.id,
        {
          grn_number: `GRN-${Date.now().toString().slice(-6)}`,
          landed_cost: landed || "0",
          lines: [{ po_item_id: item.id, qty_received_doc: qtyDoc }],
        },
        locale
      );
      setStatusMsg(
        isID
          ? `${res.grn_number} diposting ke stock_ledger. Status PO: ${res.po_status}.`
          : `${res.grn_number} posted to stock_ledger. PO status: ${res.po_status}.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to post GRN");
    }
  }

  async function handleDispatchTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !trfSrcId || !trfDstId || !trfProdId || !trfUomId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const tr = await dispatchTransfer(
        token,
        {
          transfer_number: `TRF-${Date.now().toString().slice(-6)}`,
          source_location_id: trfSrcId,
          dest_location_id: trfDstId,
          lines: [{ product_id: trfProdId, product_uom_id: trfUomId, qty_doc: trfQty }],
        },
        locale
      );
      setStatusMsg(isID ? `Mutasi ${tr.transfer_number} dikirim (IN_TRANSIT).` : `Transfer ${tr.transfer_number} dispatched (IN_TRANSIT).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Transfer dispatch failed");
    }
  }

  async function handleReceiveTransfer(tr: TransferView) {
    if (!token || tr.items.length === 0) return;
    const item = tr.items[0];
    const recvQty = recvQtyByTr[tr.id] ?? item.qty_shipped_base;
    const reason = recvReasonByTr[tr.id] ?? "";
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await receiveTransfer(
        token,
        tr.id,
        [{ transfer_item_id: item.id, qty_received_base: recvQty, discrepancy_reason: reason }],
        locale
      );
      setStatusMsg(isID ? `Mutasi ${updated.transfer_number} berstatus ${updated.status}.` : `Transfer ${updated.transfer_number} marked ${updated.status}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Transfer receive failed");
    }
  }

  async function handleStartOpname(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !opnLocId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const op = await startOpname(
        token,
        { opname_number: `OPN-${Date.now().toString().slice(-6)}`, location_id: opnLocId, is_blind: opnBlind },
        locale
      );
      setStatusMsg(isID ? `Sesi ${op.opname_number} dimulai (${op.status}).` : `Opname ${op.opname_number} started (${op.status}).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start opname");
    }
  }

  async function handleSubmitCounts(op: OpnameView) {
    if (!token || op.items.length === 0) return;
    const counts = op.items.map((it) => ({
      opname_item_id: it.id,
      counted_qty_base: opnCountByItem[it.id] ?? String(it.counted_qty_base ?? "0"),
    }));
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await submitOpnameCounts(token, op.id, counts, locale);
      setStatusMsg(isID ? `Hitungan fisik tersimpan (${updated.status}).` : `Physical counts submitted (${updated.status}).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to submit counts");
    }
  }

  async function handleApproveOpname(op: OpnameView) {
    if (!token) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await approveOpname(token, op.id, locale);
      setStatusMsg(isID ? `${updated.opname_number} disetujui dan selisih dicatat ke stock_ledger.` : `${updated.opname_number} approved and variance posted to stock_ledger.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to approve opname");
    }
  }

  async function handleSetReorder(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !rpLocId || !rpProdId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await setReorderPoint(token, { location_id: rpLocId, product_id: rpProdId, reorder_point: rpQty }, locale);
      setStatusMsg(isID ? "Batas reorder minimum diperbarui." : "Reorder point updated.");
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to set reorder point");
    }
  }

  async function handleReceiveBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !batLocId || !batProdId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await receiveBatch(
        token,
        {
          location_id: batLocId,
          product_id: batProdId,
          batch_number: batNumber.trim(),
          expiry_date: batExpiry,
          qty_base: batQty,
          unit_cost: batCost,
        },
        locale
      );
      setStatusMsg(isID ? `Batch ${created.batch_number} dicatat (${created.alert_level}).` : `Batch ${created.batch_number} received (${created.alert_level}).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to receive batch");
    }
  }

  async function handleConsumeBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !conLocId || !conProdId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await consumeBatchFEFO(
        token,
        { location_id: conLocId, product_id: conProdId, qty_base: conQty, reason: conReason.trim() || undefined },
        locale
      );
      setStatusMsg(
        isID
          ? `Stok FEFO dipotong dari batch: ${(res.consumed_batches || []).join(", ")}`
          : `Consumed FEFO lots: ${(res.consumed_batches || []).join(", ")}`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to consume FEFO batch");
    }
  }

  return (
    <AppShell>
      {!hydrated ? (
        <div className="sv-panel"><p className="sv-muted">Loading...</p></div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.wmsPortal.title}</h1>
          <p className="sv-muted">{isID ? "Masuk ke workspace terlebih dahulu untuk menggunakan modul WMS." : "Sign in to access WMS procurement, transfers, and stock opname."}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.wmsPortal.title}</h1>
              <p className="sv-muted" style={{ margin: "4px 0 0", maxWidth: 760 }}>{dict.wmsPortal.subtitle}</p>
            </div>
            <Link href="/wms/pda" className="sv-btn sv-btn-primary" id="btn-open-pda">
              {dict.wmsPortal.openPda}
            </Link>
          </section>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" id="tab-wms-procurement" className={`sv-chip ${tab === "procurement" ? "is-active" : ""}`} onClick={() => setTab("procurement")}>
              {dict.wmsPortal.tabProcurement}
            </button>
            <button type="button" id="tab-wms-transfers" className={`sv-chip ${tab === "transfers" ? "is-active" : ""}`} onClick={() => setTab("transfers")}>
              {dict.wmsPortal.tabTransfers}
            </button>
            <button type="button" id="tab-wms-opname" className={`sv-chip ${tab === "opname" ? "is-active" : ""}`} onClick={() => setTab("opname")}>
              {dict.wmsPortal.tabOpname}
            </button>
            <button type="button" id="tab-wms-alerts" className={`sv-chip ${tab === "alerts" ? "is-active" : ""}`} onClick={() => setTab("alerts")}>
              {dict.wmsPortal.tabAlerts} ({alerts.length})
            </button>
            <button type="button" id="tab-wms-batches" className={`sv-chip ${tab === "batches" ? "is-active" : ""}`} onClick={() => setTab("batches")}>
              {dict.wmsPortal.tabBatches} ({batches.length})
            </button>
          </div>

          {errorMsg ? <div className="sv-error-box" role="alert" id="wms-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="wms-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          {tab === "procurement" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div className="sv-grid-2">
                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{isID ? "1. Pemasok (Suppliers)" : "1. Suppliers"}</h2>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                    {suppliers.map((s) => (
                      <span key={s.id} className="sv-badge sv-badge-accent"><span className="sv-mono">{s.code}</span> {s.name}</span>
                    ))}
                  </div>
                  <form onSubmit={handleCreateSupplier} style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr auto", gap: 8, alignItems: "end" }}>
                    <div className="sv-field">
                      <label htmlFor="sup-code">Code</label>
                      <input id="sup-code" className="sv-input sv-mono" value={supCode} onChange={(e) => setSupCode(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="sup-name">{isID ? "Nama Pemasok" : "Supplier Name"}</label>
                      <input id="sup-name" className="sv-input" value={supName} onChange={(e) => setSupName(e.target.value)} required />
                    </div>
                    <button type="submit" className="sv-btn sv-btn-outline" id="btn-create-supplier">Add</button>
                  </form>
                </section>

                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{isID ? "2. Buat Purchase Order (PO)" : "2. Create Purchase Order (PO)"}</h2>
                  <form onSubmit={handleCreatePO} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div className="sv-field">
                      <label htmlFor="po-supplier">Supplier</label>
                      <select id="po-supplier" className="sv-input" value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)} required>
                        {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} | {s.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="po-dest">{isID ? "Lokasi Tujuan" : "Destination"}</label>
                      <select id="po-dest" className="sv-input" value={poDestId} onChange={(e) => setPoDestId(e.target.value)} required>
                        {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="po-prod">Product</label>
                      <select
                        id="po-prod"
                        className="sv-input"
                        value={poProdId}
                        onChange={(e) => {
                          const p = products.find((x) => x.id === e.target.value);
                          setPoProdId(e.target.value);
                          if (p && p.uoms[0]) {
                            const pref = p.uoms.find((u) => !u.is_base_uom) || p.uoms[0];
                            setPoUomId(pref.id);
                          }
                        }}
                        required
                      >
                        {products.map((p) => <option key={p.id} value={p.id}>{p.sku} | {p.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="po-uom">Unit (UoM)</label>
                      <select id="po-uom" className="sv-input" value={poUomId} onChange={(e) => setPoUomId(e.target.value)} required>
                        {(selectedPoProd?.uoms || []).map((u) => (
                          <option key={u.id} value={u.id}>{u.uom_code} ({u.conversion_to_base} {selectedPoProd?.base_uom_code})</option>
                        ))}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="po-qty">Qty Ordered</label>
                      <input id="po-qty" className="sv-input numeric-cell" value={poQty} onChange={(e) => setPoQty(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="po-cost">Unit Cost (IDR)</label>
                      <input id="po-cost" className="sv-input numeric-cell" value={poCost} onChange={(e) => setPoCost(e.target.value)} required />
                    </div>
                    <div style={{ gridColumn: "1 / -1" }}>
                      <button type="submit" className="sv-btn sv-btn-primary" id="btn-create-po" style={{ width: "100%" }} disabled={suppliers.length === 0 || products.length === 0}>
                        {isID ? "+ Buat & Setujui PO" : "+ Create & Approve PO"}
                      </button>
                    </div>
                  </form>
                </section>
              </div>

              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                  {isID ? `Daftar Purchase Order & Penerimaan Parsial (${pos.length})` : `Purchase Orders & Partial GRN (${pos.length})`}
                </h2>
                {pos.length === 0 ? (
                  <p className="sv-muted">{isID ? "Belum ada Purchase Order." : "No purchase orders yet."}</p>
                ) : (
                  <div className="sv-table-wrap">
                    <table className="sv-table">
                      <thead>
                        <tr>
                          <th>PO Number</th>
                          <th>Supplier / Dest</th>
                          <th>Line Item</th>
                          <th>Status</th>
                          <th>{isID ? "Terima Barang (GRN)" : "Post Partial/Full GRN"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pos.map((po) => {
                          const item = po.items[0];
                          const canReceive = po.status === "APPROVED" || po.status === "PARTIALLY_RECEIVED";
                          const rem = item ? Math.max(0, Number(item.qty_ordered) - Number(item.qty_received)) : 0;
                          return (
                            <tr key={po.id} data-po-number={po.po_number}>
                              <td className="sv-mono"><strong>{po.po_number}</strong></td>
                              <td>{po.supplier_name}<div className="sv-muted">{po.dest_location_name}</div></td>
                              <td className="numeric-cell">
                                {item ? `${item.sku}: ${Number(item.qty_received)} / ${Number(item.qty_ordered)} ${item.uom_code}` : "-"}
                              </td>
                              <td>
                                <span className={`sv-badge ${po.status === "COMPLETED" ? "sv-badge-emerald" : "sv-badge-accent"}`}>
                                  {po.status}
                                </span>
                              </td>
                              <td>
                                {canReceive && item ? (
                                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                    <input
                                      aria-label={`Receive qty for ${po.po_number}`}
                                      data-grn-qty={po.id}
                                      className="sv-input numeric-cell"
                                      style={{ width: 82, padding: "6px 8px" }}
                                      value={grnQtyByPo[po.id] ?? String(rem)}
                                      onChange={(e) => setGrnQtyByPo((prev) => ({ ...prev, [po.id]: e.target.value }))}
                                    />
                                    <input
                                      aria-label={`Landed cost for ${po.po_number}`}
                                      data-grn-landed={po.id}
                                      className="sv-input numeric-cell"
                                      style={{ width: 100, padding: "6px 8px" }}
                                      value={grnLandedByPo[po.id] ?? "0"}
                                      onChange={(e) => setGrnLandedByPo((prev) => ({ ...prev, [po.id]: e.target.value }))}
                                      placeholder="Landed"
                                    />
                                    <button type="button" className="sv-btn sv-btn-primary" data-post-grn={po.id} onClick={() => void handlePostGRN(po)}>
                                      Post GRN
                                    </button>
                                  </div>
                                ) : (
                                  <span className="sv-muted">Fulfilled</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {tab === "transfers" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? "Kirim Mutasi Stok Antar Lokasi" : "Dispatch Multi-Location Stock Transfer"}</h2>
                <form onSubmit={handleDispatchTransfer} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, alignItems: "end" }}>
                  <div className="sv-field">
                    <label htmlFor="trf-src">{isID ? "Dari Lokasi" : "From Location"}</label>
                    <select id="trf-src" className="sv-input" value={trfSrcId} onChange={(e) => setTrfSrcId(e.target.value)}>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                    </select>
                  </div>
                  <div className="sv-field">
                    <label htmlFor="trf-dst">{isID ? "Ke Lokasi" : "To Location"}</label>
                    <select id="trf-dst" className="sv-input" value={trfDstId} onChange={(e) => setTrfDstId(e.target.value)}>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                    </select>
                  </div>
                  <div className="sv-field">
                    <label htmlFor="trf-prod">SKU</label>
                    <select
                      id="trf-prod"
                      className="sv-input"
                      value={trfProdId}
                      onChange={(e) => {
                        const p = products.find((x) => x.id === e.target.value);
                        setTrfProdId(e.target.value);
                        if (p && p.uoms[0]) setTrfUomId(p.uoms[0].id);
                      }}
                    >
                      {products.map((p) => <option key={p.id} value={p.id}>{p.sku} | {p.name}</option>)}
                    </select>
                  </div>
                  <div className="sv-field">
                    <label htmlFor="trf-uom">Unit</label>
                    <select id="trf-uom" className="sv-input" value={trfUomId} onChange={(e) => setTrfUomId(e.target.value)}>
                      {(selectedTrfProd?.uoms || []).map((u) => <option key={u.id} value={u.id}>{u.uom_code}</option>)}
                    </select>
                  </div>
                  <div className="sv-field">
                    <label htmlFor="trf-qty">Qty</label>
                    <input id="trf-qty" className="sv-input numeric-cell" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} required />
                  </div>
                  <button type="submit" className="sv-btn sv-btn-primary" id="btn-dispatch-transfer">Dispatch</button>
                </form>
              </section>

              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? `Daftar Mutasi (${transfers.length})` : `Stock Transfers (${transfers.length})`}</h2>
                {transfers.length === 0 ? (
                  <p className="sv-muted">{isID ? "Belum ada mutasi stok." : "No stock transfers yet."}</p>
                ) : (
                  <div className="sv-table-wrap">
                    <table className="sv-table">
                      <thead>
                        <tr>
                          <th>Transfer #</th>
                          <th>Route</th>
                          <th>SKU / Shipped</th>
                          <th>Status</th>
                          <th>Receive Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {transfers.map((tr) => {
                          const item = tr.items[0];
                          return (
                            <tr key={tr.id}>
                              <td className="sv-mono"><strong>{tr.transfer_number}</strong></td>
                              <td>{tr.source_location_name} -&gt; {tr.dest_location_name}</td>
                              <td className="numeric-cell">{item ? `${item.sku}: ${Number(item.qty_shipped_base)} base` : "-"}</td>
                              <td>
                                <span className={`sv-badge ${tr.status === "RECEIVED" ? "sv-badge-emerald" : tr.status === "DISPUTED" ? "sv-badge-crimson" : "sv-badge-accent"}`}>
                                  {tr.status}
                                </span>
                              </td>
                              <td>
                                {tr.status === "IN_TRANSIT" && item ? (
                                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                    <input
                                      aria-label={`Received qty for ${tr.transfer_number}`}
                                      className="sv-input numeric-cell"
                                      style={{ width: 82, padding: "6px 8px" }}
                                      value={recvQtyByTr[tr.id] ?? item.qty_shipped_base}
                                      onChange={(e) => setRecvQtyByTr((prev) => ({ ...prev, [tr.id]: e.target.value }))}
                                    />
                                    <input
                                      aria-label={`Discrepancy reason for ${tr.transfer_number}`}
                                      className="sv-input"
                                      style={{ width: 130, padding: "6px 8px" }}
                                      value={recvReasonByTr[tr.id] ?? ""}
                                      onChange={(e) => setRecvReasonByTr((prev) => ({ ...prev, [tr.id]: e.target.value }))}
                                      placeholder="Shortage reason"
                                    />
                                    <button type="button" className="sv-btn sv-btn-primary" data-receive-transfer={tr.id} onClick={() => void handleReceiveTransfer(tr)}>
                                      Receive
                                    </button>
                                  </div>
                                ) : (
                                  <span className="sv-muted">{item ? `Received ${Number(item.qty_received_base)}` : "-"}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {tab === "opname" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? "Mulai Sesi Blind Stock Opname" : "Start Blind Cycle Count / Stock Opname"}</h2>
                <form onSubmit={handleStartOpname} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
                  <div className="sv-field" style={{ minWidth: 240 }}>
                    <label htmlFor="opn-loc">{isID ? "Lokasi Opname" : "Location"}</label>
                    <select id="opn-loc" className="sv-input" value={opnLocId} onChange={(e) => setOpnLocId(e.target.value)}>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                    </select>
                  </div>
                  <label style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 42, fontWeight: 600 }}>
                    <input type="checkbox" checked={opnBlind} onChange={(e) => setOpnBlind(e.target.checked)} />
                    <span>{isID ? "Blind Mode (Sembunyikan saldo sistem saat hitung)" : "Blind Mode (Hide system qty while counting)"}</span>
                  </label>
                  <button type="submit" className="sv-btn sv-btn-primary" id="btn-start-opname">
                    {isID ? "+ Mulai Opname" : "+ Start Opname"}
                  </button>
                </form>
              </section>

              {opnames.map((op) => (
                <section key={op.id} className="sv-panel">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                    <div>
                      <strong className="sv-mono" style={{ fontSize: 16 }}>{op.opname_number}</strong> | {op.location_name}{" "}
                      <span className="sv-badge sv-badge-accent">{op.is_blind ? "BLIND" : "STANDARD"}</span>{" "}
                      <span className={`sv-badge ${op.status === "APPROVED" ? "sv-badge-emerald" : "sv-badge-accent"}`}>{op.status}</span>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      {(op.status === "COUNTING" || op.status === "REVIEW_VARIANCE") ? (
                        <button type="button" className="sv-btn sv-btn-outline" data-submit-opname={op.id} onClick={() => void handleSubmitCounts(op)}>
                          Submit Counts
                        </button>
                      ) : null}
                      {op.status === "REVIEW_VARIANCE" ? (
                        <button type="button" className="sv-btn sv-btn-primary" data-approve-opname={op.id} onClick={() => void handleApproveOpname(op)}>
                          Approve &amp; Post Adjustment
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="sv-table-wrap">
                    <table className="sv-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>Product</th>
                          <th className="num">System Qty</th>
                          <th className="num">Physical Count</th>
                          <th className="num">Variance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {op.items.map((it) => (
                          <tr key={it.id}>
                            <td className="sv-mono"><strong>{it.sku}</strong></td>
                            <td>{it.product_name}</td>
                            <td className="num numeric-cell">
                              {it.system_qty_base === undefined || it.system_qty_base === null ? "HIDDEN (BLIND)" : Number(it.system_qty_base)}
                            </td>
                            <td className="num">
                              {op.status === "APPROVED" ? (
                                <strong className="numeric-cell">{it.counted_qty_base ?? "-"}</strong>
                              ) : (
                                <input
                                  aria-label={`Counted qty for ${it.sku}`}
                                  data-opname-item-input={it.id}
                                  className="sv-input numeric-cell"
                                  style={{ width: 96, padding: "6px 8px", textAlign: "right" }}
                                  value={opnCountByItem[it.id] ?? (it.counted_qty_base ?? "")}
                                  onChange={(e) => setOpnCountByItem((prev) => ({ ...prev, [it.id]: e.target.value }))}
                                  placeholder="0"
                                />
                              )}
                            </td>
                            <td className="num numeric-cell">
                              {it.variance_qty_base === undefined || it.variance_qty_base === null ? "HIDDEN" : Number(it.variance_qty_base)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          ) : null}

          {tab === "alerts" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? "Atur Batas Stok Minimum (Reorder Point)" : "Configure Reorder Point"}</h2>
                <form onSubmit={handleSetReorder} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
                  <div className="sv-field" style={{ minWidth: 200 }}>
                    <label htmlFor="rp-loc">Location</label>
                    <select id="rp-loc" className="sv-input" value={rpLocId} onChange={(e) => setRpLocId(e.target.value)}>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                    </select>
                  </div>
                  <div className="sv-field" style={{ minWidth: 200 }}>
                    <label htmlFor="rp-prod">Product</label>
                    <select id="rp-prod" className="sv-input" value={rpProdId} onChange={(e) => setRpProdId(e.target.value)}>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.sku} | {p.name}</option>)}
                    </select>
                  </div>
                  <div className="sv-field" style={{ width: 140 }}>
                    <label htmlFor="rp-qty">Reorder Min Qty</label>
                    <input id="rp-qty" className="sv-input numeric-cell" value={rpQty} onChange={(e) => setRpQty(e.target.value)} required />
                  </div>
                  <button type="submit" className="sv-btn sv-btn-primary" id="btn-save-reorder">Save</button>
                </form>
              </section>

              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                  {isID ? `Peringatan Stok Minimum (${alerts.length})` : `Active Low-Stock Alerts (${alerts.length})`}
                </h2>
                {alerts.length === 0 ? (
                  <p className="sv-muted">{balances.length === 0 ? "No stock positions yet." : "All monitored SKUs are above their reorder point."}</p>
                ) : (
                  <div className="sv-table-wrap">
                    <table className="sv-table">
                      <thead>
                        <tr>
                          <th>Location</th>
                          <th>SKU</th>
                          <th>Product</th>
                          <th className="num">On Hand</th>
                          <th className="num">Reorder Min</th>
                        </tr>
                      </thead>
                      <tbody>
                        {alerts.map((a) => (
                          <tr key={`${a.location_id}-${a.product_id}`}>
                            <td><strong>{a.location_code}</strong></td>
                            <td className="sv-mono">{a.sku}</td>
                            <td>{a.product_name}</td>
                            <td className="num numeric-cell" style={{ color: "var(--sv-crimson-text)", fontWeight: 700 }}>{Number(a.qty_on_hand)} {a.base_uom_code}</td>
                            <td className="num numeric-cell">{Number(a.reorder_point)} {a.base_uom_code}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {tab === "batches" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div className="sv-grid-2">
                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.batches.receiveTitle}</h2>
                  <form id="form-receive-batch" onSubmit={handleReceiveBatch} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
                    <div className="sv-field">
                      <label htmlFor="bat-loc">Location</label>
                      <select id="bat-loc" className="sv-input" value={batLocId} onChange={(e) => setBatLocId(e.target.value)}>
                        {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="bat-prod">Product</label>
                      <select id="bat-prod" className="sv-input" value={batProdId} onChange={(e) => setBatProdId(e.target.value)}>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.sku} | {p.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="bat-num">{dict.batches.batchNumber}</label>
                      <input id="bat-num" className="sv-input sv-mono" value={batNumber} onChange={(e) => setBatNumber(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="bat-exp">{dict.batches.expiryDate}</label>
                      <input id="bat-exp" type="date" className="sv-input sv-mono" value={batExpiry} onChange={(e) => setBatExpiry(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="bat-qty">{dict.batches.qtyBase}</label>
                      <input id="bat-qty" className="sv-input numeric-cell" value={batQty} onChange={(e) => setBatQty(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="bat-cost">{dict.batches.unitCost}</label>
                      <input id="bat-cost" className="sv-input numeric-cell" value={batCost} onChange={(e) => setBatCost(e.target.value)} required />
                    </div>
                    <button type="submit" id="btn-receive-batch" className="sv-btn sv-btn-primary" style={{ gridColumn: "1 / -1" }}>
                      {dict.batches.receiveBtn}
                    </button>
                  </form>
                </section>

                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.batches.consumeTitle}</h2>
                  <form id="form-consume-batch" onSubmit={handleConsumeBatch} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
                    <div className="sv-field">
                      <label htmlFor="con-loc">Location</label>
                      <select id="con-loc" className="sv-input" value={conLocId} onChange={(e) => setConLocId(e.target.value)}>
                        {locations.map((l) => <option key={l.id} value={l.id}>{l.code} | {l.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="con-prod">Product</label>
                      <select id="con-prod" className="sv-input" value={conProdId} onChange={(e) => setConProdId(e.target.value)}>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.sku} | {p.name}</option>)}
                      </select>
                    </div>
                    <div className="sv-field">
                      <label htmlFor="con-qty">{dict.batches.qtyBase}</label>
                      <input id="con-qty" className="sv-input numeric-cell" value={conQty} onChange={(e) => setConQty(e.target.value)} required />
                    </div>
                    <div className="sv-field">
                      <label htmlFor="con-reason">{dict.batches.consumeReason}</label>
                      <input id="con-reason" className="sv-input" value={conReason} onChange={(e) => setConReason(e.target.value)} required />
                    </div>
                    <button type="submit" id="btn-consume-batch" className="sv-btn sv-btn-outline" style={{ gridColumn: "1 / -1" }}>
                      {dict.batches.consumeBtn}
                    </button>
                  </form>
                </section>
              </div>

              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                  {isID ? `Antrian Batch FEFO (${batches.length})` : `FEFO Expiry Priority Queue (${batches.length})`}
                </h2>
                {batches.length === 0 ? (
                  <p className="sv-muted">{dict.batches.emptyBatches}</p>
                ) : (
                  <div className="sv-table-wrap">
                    <table className="sv-table">
                      <thead>
                        <tr>
                          <th>Batch</th>
                          <th>Location</th>
                          <th>SKU</th>
                          <th>Product</th>
                          <th>Expiry</th>
                          <th className="num">Days</th>
                          <th>Alert</th>
                          <th className="num">Remaining</th>
                          <th className="num">Unit Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {batches.map((b) => {
                          const badgeClass =
                            b.alert_level === "CRITICAL_7D" || b.alert_level === "EXPIRED"
                              ? "sv-badge-crimson"
                              : b.alert_level === "OK"
                              ? "sv-badge-emerald"
                              : "sv-badge-accent";
                          return (
                            <tr key={b.id}>
                              <td className="sv-mono"><strong>{b.batch_number}</strong></td>
                              <td>{b.location_code}</td>
                              <td className="sv-mono">{b.sku}</td>
                              <td>{b.product_name}</td>
                              <td className="sv-mono">{b.expiry_date}</td>
                              <td className="num numeric-cell">{b.days_to_expiry}d</td>
                              <td><span className={`sv-badge ${badgeClass}`}>{b.alert_level}</span></td>
                              <td className="num numeric-cell"><strong>{Number(b.qty_remaining)}</strong> {b.base_uom_code}</td>
                              <td className="num numeric-cell">{Number(b.unit_cost).toLocaleString("en-US")}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : null}
        </div>
      )}
    </AppShell>
  );
}
