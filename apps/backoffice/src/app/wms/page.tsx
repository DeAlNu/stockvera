"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvCollapsibleForm } from "@/components/ui/SvCollapsibleForm";
import { SvDatePicker } from "@/components/ui/SvDatePicker";
import { SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSearchBar } from "@/components/ui/SvSearchBar";
import { SvSelect } from "@/components/ui/SvSelect";
import { groupByKey, SortableTh, SvExportMenu, type SortDir } from "@/components/ui/SvTableControls";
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
import { exportToCSV, exportToXLSX } from "@/lib/export";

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

  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState<"none" | "status" | "location">("none");
  const [sortBy, setSortBy] = useState("default");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const [initialLoaded, setInitialLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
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

  // Opname form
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
    setFetching(true);
    setErrorMsg(null);
    try {
      const [locR, prodR, supR, poR, trR, opR, alR, balR, batR] = await Promise.all([
        listLocations(token, locale),
        listProducts(token, { page: 1, page_size: 200 }, locale),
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
      setInitialLoaded(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load WMS data");
    } finally {
      setFetching(false);
    }
  }, [token, locale, poSupplierId, poDestId, poProdId]);

  useEffect(() => {
    if (token) {
      void loadAll();
    }
  }, [token, loadAll]);

  const selectedPoProd = products.find((p) => p.id === poProdId);
  const selectedTrfProd = products.find((p) => p.id === trfProdId);

  function handleSort(col: string) {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  }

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
    const num = poNumber.trim() || `PO-${Date.now().toString().slice(-6)}`;
    try {
      const created = await createPO(
        token,
        {
          po_number: num,
          supplier_id: poSupplierId,
          dest_location_id: poDestId,
          items: [{ product_id: poProdId, product_uom_id: poUomId, qty_ordered: poQty, unit_cost: poCost }],
        },
        locale
      );
      setPoNumber("");
      setStatusMsg(isID ? `PO ${created.po_number} dibuat & disetujui.` : `PO ${created.po_number} approved.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create PO");
    }
  }

  async function handlePostGRN(po: POView) {
    if (!token || po.items.length === 0) return;
    const item = po.items[0];
    const rem = Math.max(0, Number(item.qty_ordered) - Number(item.qty_received));
    const qtyVal = grnQtyByPo[po.id] ?? String(rem);
    const landedVal = grnLandedByPo[po.id] ?? "0";
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await postGRN(
        token,
        po.id,
        {
          grn_number: `GRN-${Date.now().toString().slice(-6)}`,
          landed_cost: landedVal,
          lines: [{ po_item_id: item.id, qty_received_doc: qtyVal }],
        },
        locale
      );
      setStatusMsg(isID ? `GRN ${res.grn_number} tercatat (${res.po_status}).` : `GRN ${res.grn_number} posted (${res.po_status}).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "GRN failed");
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
    const recvVal = recvQtyByTr[tr.id] ?? item.qty_shipped_base;
    const reasonVal = recvReasonByTr[tr.id] ?? "";
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await receiveTransfer(
        token,
        tr.id,
        [{ transfer_item_id: item.id, qty_received_base: recvVal, discrepancy_reason: reasonVal }],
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

  const q = search.trim().toLowerCase();

  const filteredPOs = useMemo(() => {
    const base = q
      ? pos.filter(
          (po) =>
            po.po_number.toLowerCase().includes(q) ||
            po.supplier_name.toLowerCase().includes(q) ||
            po.status.toLowerCase().includes(q)
        )
      : [...pos];
    if (sortBy === "po_number") base.sort((a, b) => (sortDir === "asc" ? a.po_number.localeCompare(b.po_number) : b.po_number.localeCompare(a.po_number)));
    else if (sortBy === "status") base.sort((a, b) => (sortDir === "asc" ? a.status.localeCompare(b.status) : b.status.localeCompare(a.status)));
    return base;
  }, [pos, q, sortBy, sortDir]);

  const filteredTransfers = useMemo(() => {
    const base = q
      ? transfers.filter(
          (tr) =>
            tr.transfer_number.toLowerCase().includes(q) ||
            tr.source_location_name.toLowerCase().includes(q) ||
            tr.dest_location_name.toLowerCase().includes(q) ||
            tr.status.toLowerCase().includes(q)
        )
      : [...transfers];
    if (sortBy === "transfer_number") base.sort((a, b) => (sortDir === "asc" ? a.transfer_number.localeCompare(b.transfer_number) : b.transfer_number.localeCompare(a.transfer_number)));
    else if (sortBy === "status") base.sort((a, b) => (sortDir === "asc" ? a.status.localeCompare(b.status) : b.status.localeCompare(a.status)));
    return base;
  }, [transfers, q, sortBy, sortDir]);

  const filteredAlerts = useMemo(() => {
    const base = q
      ? alerts.filter(
          (a) =>
            a.sku.toLowerCase().includes(q) ||
            a.product_name.toLowerCase().includes(q) ||
            a.location_code.toLowerCase().includes(q)
        )
      : [...alerts];
    if (sortBy === "qty_on_hand") base.sort((a, b) => (sortDir === "asc" ? Number(a.qty_on_hand) - Number(b.qty_on_hand) : Number(b.qty_on_hand) - Number(a.qty_on_hand)));
    return base;
  }, [alerts, q, sortBy, sortDir]);

  const filteredBatches = useMemo(() => {
    const base = q
      ? batches.filter(
          (b) =>
            b.batch_number.toLowerCase().includes(q) ||
            b.sku.toLowerCase().includes(q) ||
            b.product_name.toLowerCase().includes(q) ||
            b.location_code.toLowerCase().includes(q) ||
            b.alert_level.toLowerCase().includes(q)
        )
      : [...batches];
    if (sortBy === "days_to_expiry") base.sort((a, b) => (sortDir === "asc" ? a.days_to_expiry - b.days_to_expiry : b.days_to_expiry - a.days_to_expiry));
    else if (sortBy === "qty_remaining") base.sort((a, b) => (sortDir === "asc" ? Number(a.qty_remaining) - Number(b.qty_remaining) : Number(b.qty_remaining) - Number(a.qty_remaining)));
    else if (sortBy === "sku") base.sort((a, b) => (sortDir === "asc" ? a.sku.localeCompare(b.sku) : b.sku.localeCompare(a.sku)));
    return base;
  }, [batches, q, sortBy, sortDir]);

  function handleExportActiveTab(kind: "csv" | "xlsx") {
    if (tab === "batches") {
      const headers = ["Batch #", "Location", "SKU", "Product", "Expiry Date", "Days Left", "Alert", "Remaining Qty", "UoM", "Unit Cost"];
      const rows = filteredBatches.map((b) => [
        b.batch_number,
        b.location_code,
        b.sku,
        b.product_name,
        b.expiry_date,
        b.days_to_expiry,
        b.alert_level,
        Number(b.qty_remaining),
        b.base_uom_code,
        Number(b.unit_cost),
      ]);
      if (kind === "csv") exportToCSV("stockvera-fefo-batches.csv", headers, rows);
      else exportToXLSX("stockvera-fefo-batches.xlsx", [{ name: "FEFO Batches", headers, rows }]);
      return;
    }
    if (tab === "transfers") {
      const headers = ["Transfer #", "From", "To", "SKU", "Shipped Base", "Status"];
      const rows = filteredTransfers.map((tr) => [
        tr.transfer_number,
        tr.source_location_name,
        tr.dest_location_name,
        tr.items[0]?.sku || "-",
        Number(tr.items[0]?.qty_shipped_base || 0),
        tr.status,
      ]);
      if (kind === "csv") exportToCSV("stockvera-transfers.csv", headers, rows);
      else exportToXLSX("stockvera-transfers.xlsx", [{ name: "Stock Transfers", headers, rows }]);
      return;
    }
    if (tab === "alerts") {
      const headers = ["Location", "SKU", "Product", "On Hand", "Reorder Min", "UoM"];
      const rows = filteredAlerts.map((a) => [a.location_code, a.sku, a.product_name, Number(a.qty_on_hand), Number(a.reorder_point), a.base_uom_code]);
      if (kind === "csv") exportToCSV("stockvera-reorder-alerts.csv", headers, rows);
      else exportToXLSX("stockvera-reorder-alerts.xlsx", [{ name: "Reorder Alerts", headers, rows }]);
      return;
    }
    const headers = ["PO Number", "Supplier", "Destination", "SKU", "Ordered", "Received", "Status"];
    const rows = filteredPOs.map((po) => [
      po.po_number,
      po.supplier_name,
      po.dest_location_name,
      po.items[0]?.sku || "-",
      Number(po.items[0]?.qty_ordered || 0),
      Number(po.items[0]?.qty_received || 0),
      po.status,
    ]);
    if (kind === "csv") exportToCSV("stockvera-purchase-orders.csv", headers, rows);
    else exportToXLSX("stockvera-purchase-orders.xlsx", [{ name: "Purchase Orders", headers, rows }]);
  }

  return (
    <AppShell>
      {!hydrated ? (
        <SvSkeletonTable rows={6} cols={5} />
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.wmsPortal.title}</h1>
          <p className="sv-muted">{isID ? "Masuk ke workspace terlebih dahulu untuk menggunakan modul WMS." : "Sign in to access WMS procurement, transfers, and stock opname."}</p>
          <Link href="/login" className="sv-btn sv-btn-primary">{dict.auth.signInBtn}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.wmsPortal.title}</h1>
              <p className="sv-muted" style={{ margin: "4px 0 0", maxWidth: 760 }}>{dict.wmsPortal.subtitle}</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <SvExportMenu
                onCSV={() => handleExportActiveTab("csv")}
                onXLSX={() => handleExportActiveTab("xlsx")}
              />
              <Link href="/wms/pda" className="sv-btn sv-btn-primary" id="btn-open-pda">
                {dict.wmsPortal.openPda}
              </Link>
            </div>
          </section>

          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 16px" }}>
            <div className="sv-tabs">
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

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <SvSearchBar id="wms-search" value={search} onSearch={setSearch} style={{ maxWidth: 320 }} />
              <div style={{ width: 175 }}>
                <SvSelect
                  ariaLabel={dict.common.groupBy}
                  value={groupBy}
                  onChange={(v) => setGroupBy(v as "none" | "status" | "location")}
                  options={[
                    { value: "none", label: dict.common.noGroup },
                    { value: "status", label: isID ? "Kelompok: Status / Alert" : "Group: Status / Alert" },
                    { value: "location", label: isID ? "Kelompok: Lokasi" : "Group: Location" },
                  ]}
                />
              </div>
            </div>
          </section>

          <SvTopProgress active={fetching} label={dict.common.refreshing} />

          {errorMsg ? <div className="sv-error-box" role="alert" id="wms-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="wms-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          {!initialLoaded ? (
            <SvSkeletonTable rows={6} cols={5} />
          ) : (
            <div className={fetching ? "sv-refetching" : undefined}>
              {tab === "procurement" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="sv-grid-2">
                    <SvCollapsibleForm
                      id="wms-supplier-form"
                      title={isID ? `1. Pemasok (${suppliers.length})` : `1. Suppliers (${suppliers.length})`}
                      subtitle={suppliers.map((s) => `${s.code}: ${s.name}`).join(" | ")}
                      buttonLabel={isID ? "+ Tambah Pemasok" : "+ Add Supplier"}
                    >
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
                    </SvCollapsibleForm>

                    <SvCollapsibleForm
                      id="wms-create-po-form"
                      title={isID ? "2. Buat Purchase Order (PO)" : "2. Create Purchase Order (PO)"}
                      buttonLabel={isID ? "+ Buat PO Baru" : "+ New PO"}
                    >
                      <form onSubmit={handleCreatePO} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
                        <div className="sv-field">
                          <label htmlFor="po-supplier">{isID ? "Pemasok" : "Supplier"}</label>
                          <SvSelect
                            id="po-supplier"
                            ariaLabel="Supplier"
                            searchable
                            value={poSupplierId}
                            onChange={setPoSupplierId}
                            options={suppliers.map((s) => ({ value: s.id, label: `${s.code} | ${s.name}` }))}
                          />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="po-dest">{isID ? "Lokasi Tujuan" : "Destination"}</label>
                          <SvSelect
                            id="po-dest"
                            ariaLabel="Destination"
                            value={poDestId}
                            onChange={setPoDestId}
                            options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                          />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="po-prod">{isID ? "Produk" : "Product"}</label>
                          <SvSelect
                            id="po-prod"
                            ariaLabel="Product"
                            searchable
                            value={poProdId}
                            onChange={(val) => {
                              const p = products.find((x) => x.id === val);
                              setPoProdId(val);
                              if (p && p.uoms[0]) {
                                const pref = p.uoms.find((u) => !u.is_base_uom) || p.uoms[0];
                                setPoUomId(pref.id);
                              }
                            }}
                            options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                          />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="po-uom">Unit (UoM)</label>
                          <SvSelect
                            id="po-uom"
                            ariaLabel="Unit"
                            value={poUomId}
                            onChange={setPoUomId}
                            options={(selectedPoProd?.uoms || []).map((u) => ({
                              value: u.id,
                              label: `${u.uom_code} (${u.conversion_to_base} ${selectedPoProd?.base_uom_code})`,
                            }))}
                          />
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
                    </SvCollapsibleForm>
                  </div>

                  <section className="sv-panel">
                    <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                      {isID ? `Daftar Purchase Order & Penerimaan Parsial (${filteredPOs.length})` : `Purchase Orders & Partial GRN (${filteredPOs.length})`}
                    </h2>
                    {filteredPOs.length === 0 ? (
                      <p className="sv-muted">{isID ? "Belum ada Purchase Order." : "No purchase orders yet."}</p>
                    ) : (
                      <div className="sv-table-wrap">
                        <table className="sv-table">
                          <thead>
                            <tr>
                              <SortableTh label="PO Number" sortKey="po_number" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                              <th>Supplier / Dest</th>
                              <th>Line Item</th>
                              <SortableTh label="Status" sortKey="status" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                              <th>{isID ? "Terima Barang (GRN)" : "Post Partial/Full GRN"}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(groupBy === "status"
                              ? groupByKey(filteredPOs, (p) => p.status)
                              : groupBy === "location"
                              ? groupByKey(filteredPOs, (p) => p.dest_location_name)
                              : [{ group: "", items: filteredPOs }]
                            ).map((grp) => (
                              <React.Fragment key={grp.group || "all"}>
                                {grp.group ? (
                                  <tr>
                                    <td colSpan={5} style={{ background: "var(--sv-subtle)", fontWeight: 800 }}>
                                      {grp.group} ({grp.items.length})
                                    </td>
                                  </tr>
                                ) : null}
                                {grp.items.map((po) => {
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
                              </React.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>
              ) : null}

              {tab === "transfers" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <SvCollapsibleForm
                    id="wms-transfer-form"
                    title={isID ? "Kirim Mutasi Stok Antar Lokasi" : "Dispatch Multi-Location Stock Transfer"}
                    buttonLabel={isID ? "+ Kirim Mutasi Baru" : "+ Dispatch Transfer"}
                  >
                    <form onSubmit={handleDispatchTransfer} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, alignItems: "end" }}>
                      <div className="sv-field">
                        <label htmlFor="trf-src">{isID ? "Dari Lokasi" : "From Location"}</label>
                        <SvSelect
                          id="trf-src"
                          ariaLabel="From Location"
                          value={trfSrcId}
                          onChange={setTrfSrcId}
                          options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                        />
                      </div>
                      <div className="sv-field">
                        <label htmlFor="trf-dst">{isID ? "Ke Lokasi" : "To Location"}</label>
                        <SvSelect
                          id="trf-dst"
                          ariaLabel="To Location"
                          value={trfDstId}
                          onChange={setTrfDstId}
                          options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                        />
                      </div>
                      <div className="sv-field">
                        <label htmlFor="trf-prod">SKU</label>
                        <SvSelect
                          id="trf-prod"
                          ariaLabel="Transfer SKU"
                          searchable
                          value={trfProdId}
                          onChange={(val) => {
                            const p = products.find((x) => x.id === val);
                            setTrfProdId(val);
                            if (p && p.uoms[0]) setTrfUomId(p.uoms[0].id);
                          }}
                          options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                        />
                      </div>
                      <div className="sv-field">
                        <label htmlFor="trf-uom">Unit</label>
                        <SvSelect
                          id="trf-uom"
                          ariaLabel="Transfer Unit"
                          value={trfUomId}
                          onChange={setTrfUomId}
                          options={(selectedTrfProd?.uoms || []).map((u) => ({ value: u.id, label: u.uom_code }))}
                        />
                      </div>
                      <div className="sv-field">
                        <label htmlFor="trf-qty">Qty</label>
                        <input id="trf-qty" className="sv-input numeric-cell" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} required />
                      </div>
                      <button type="submit" className="sv-btn sv-btn-primary" id="btn-dispatch-transfer">Dispatch</button>
                    </form>
                  </SvCollapsibleForm>

                  <section className="sv-panel">
                    <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? `Daftar Mutasi (${filteredTransfers.length})` : `Stock Transfers (${filteredTransfers.length})`}</h2>
                    {filteredTransfers.length === 0 ? (
                      <p className="sv-muted">{isID ? "Belum ada mutasi stok." : "No stock transfers yet."}</p>
                    ) : (
                      <div className="sv-table-wrap">
                        <table className="sv-table">
                          <thead>
                            <tr>
                              <SortableTh label="Transfer #" sortKey="transfer_number" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                              <th>Route</th>
                              <th>SKU / Shipped</th>
                              <SortableTh label="Status" sortKey="status" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                              <th>Receive Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredTransfers.map((tr) => {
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
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <SvCollapsibleForm
                    id="wms-opname-form"
                    title={isID ? "Mulai Sesi Blind Stock Opname" : "Start Blind Cycle Count / Stock Opname"}
                    buttonLabel={isID ? "+ Mulai Opname Baru" : "+ Start Opname"}
                  >
                    <form onSubmit={handleStartOpname} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
                      <div className="sv-field" style={{ minWidth: 240 }}>
                        <label htmlFor="opn-loc">{isID ? "Lokasi Opname" : "Location"}</label>
                        <SvSelect
                          id="opn-loc"
                          ariaLabel="Opname Location"
                          value={opnLocId}
                          onChange={setOpnLocId}
                          options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                        />
                      </div>
                      <label style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 42, fontWeight: 600 }}>
                        <input type="checkbox" checked={opnBlind} onChange={(e) => setOpnBlind(e.target.checked)} />
                        <span>{isID ? "Blind Mode (Sembunyikan saldo sistem saat hitung)" : "Blind Mode (Hide system qty while counting)"}</span>
                      </label>
                      <button type="submit" className="sv-btn sv-btn-primary" id="btn-start-opname">
                        {isID ? "+ Mulai Opname" : "+ Start Opname"}
                      </button>
                    </form>
                  </SvCollapsibleForm>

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
                                    <span className="numeric-cell">{Number(it.counted_qty_base ?? 0)}</span>
                                  ) : (
                                    <input
                                      aria-label={`Physical count for ${it.sku}`}
                                      data-opname-count={it.id}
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
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <SvCollapsibleForm
                    id="wms-reorder-form"
                    title={isID ? "Atur Batas Stok Minimum (Reorder Point)" : "Configure Reorder Point"}
                    buttonLabel={isID ? "Atur Batas Reorder" : "Configure Reorder"}
                  >
                    <form onSubmit={handleSetReorder} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
                      <div className="sv-field" style={{ minWidth: 200 }}>
                        <label htmlFor="rp-loc">Location</label>
                        <SvSelect
                          id="rp-loc"
                          ariaLabel="Reorder Location"
                          value={rpLocId}
                          onChange={setRpLocId}
                          options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                        />
                      </div>
                      <div className="sv-field" style={{ minWidth: 220 }}>
                        <label htmlFor="rp-prod">Product</label>
                        <SvSelect
                          id="rp-prod"
                          ariaLabel="Reorder Product"
                          searchable
                          value={rpProdId}
                          onChange={setRpProdId}
                          options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                        />
                      </div>
                      <div className="sv-field" style={{ width: 140 }}>
                        <label htmlFor="rp-qty">Reorder Min Qty</label>
                        <input id="rp-qty" className="sv-input numeric-cell" value={rpQty} onChange={(e) => setRpQty(e.target.value)} required />
                      </div>
                      <button type="submit" className="sv-btn sv-btn-primary" id="btn-save-reorder">Save</button>
                    </form>
                  </SvCollapsibleForm>

                  <section className="sv-panel">
                    <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                      {isID ? `Peringatan Stok Minimum (${filteredAlerts.length})` : `Active Low-Stock Alerts (${filteredAlerts.length})`}
                    </h2>
                    {filteredAlerts.length === 0 ? (
                      <p className="sv-muted">{balances.length === 0 ? "No stock positions yet." : "All monitored SKUs are above their reorder point."}</p>
                    ) : (
                      <div className="sv-table-wrap">
                        <table className="sv-table">
                          <thead>
                            <tr>
                              <th>Location</th>
                              <th>SKU</th>
                              <th>Product</th>
                              <SortableTh label="On Hand" sortKey="qty_on_hand" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                              <th className="num">Reorder Min</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredAlerts.map((a) => (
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
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="sv-grid-2">
                    <SvCollapsibleForm
                      id="wms-receive-batch"
                      title={dict.batches.receiveTitle}
                      buttonLabel={dict.batches.receiveBtn}
                    >
                      <form id="form-receive-batch" onSubmit={handleReceiveBatch} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
                        <div className="sv-field">
                          <label htmlFor="bat-loc">Location</label>
                          <SvSelect
                            id="bat-loc"
                            ariaLabel="Batch Location"
                            value={batLocId}
                            onChange={setBatLocId}
                            options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                          />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="bat-prod">Product</label>
                          <SvSelect
                            id="bat-prod"
                            ariaLabel="Batch Product"
                            searchable
                            value={batProdId}
                            onChange={setBatProdId}
                            options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                          />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="bat-num">{dict.batches.batchNumber}</label>
                          <input id="bat-num" className="sv-input sv-mono" value={batNumber} onChange={(e) => setBatNumber(e.target.value)} required />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="bat-exp">{dict.batches.expiryDate}</label>
                          <SvDatePicker id="bat-exp" locale={locale} value={batExpiry} onChange={setBatExpiry} />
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
                    </SvCollapsibleForm>

                    <SvCollapsibleForm
                      id="wms-consume-batch"
                      title={dict.batches.consumeTitle}
                      buttonLabel={dict.batches.consumeBtn}
                    >
                      <form id="form-consume-batch" onSubmit={handleConsumeBatch} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
                        <div className="sv-field">
                          <label htmlFor="con-loc">Location</label>
                          <SvSelect
                            id="con-loc"
                            ariaLabel="Consume Location"
                            value={conLocId}
                            onChange={setConLocId}
                            options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                          />
                        </div>
                        <div className="sv-field">
                          <label htmlFor="con-prod">Product</label>
                          <SvSelect
                            id="con-prod"
                            ariaLabel="Consume Product"
                            searchable
                            value={conProdId}
                            onChange={setConProdId}
                            options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                          />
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
                    </SvCollapsibleForm>
                  </div>

                  <section className="sv-panel">
                    <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
                      {isID ? `Antrian Batch FEFO (${filteredBatches.length})` : `FEFO Expiry Priority Queue (${filteredBatches.length})`}
                    </h2>
                    {filteredBatches.length === 0 ? (
                      <p className="sv-muted">{dict.batches.emptyBatches}</p>
                    ) : (
                      <div className="sv-table-wrap">
                        <table className="sv-table">
                          <thead>
                            <tr>
                              <th>Batch</th>
                              <th>Location</th>
                              <SortableTh label="SKU" sortKey="sku" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                              <th>Product</th>
                              <th>Expiry</th>
                              <SortableTh label="Days" sortKey="days_to_expiry" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                              <th>Alert</th>
                              <SortableTh label="Remaining" sortKey="qty_remaining" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                              <th className="num">Unit Cost</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(groupBy === "status"
                              ? groupByKey(filteredBatches, (b) => b.alert_level)
                              : groupBy === "location"
                              ? groupByKey(filteredBatches, (b) => b.location_code)
                              : [{ group: "", items: filteredBatches }]
                            ).map((grp) => (
                              <React.Fragment key={grp.group || "all"}>
                                {grp.group ? (
                                  <tr>
                                    <td colSpan={9} style={{ background: "var(--sv-subtle)", fontWeight: 800 }}>
                                      {grp.group} ({grp.items.length})
                                    </td>
                                  </tr>
                                ) : null}
                                {grp.items.map((b) => {
                                  const badgeClass =
                                    b.alert_level === "CRITICAL_7D" || b.alert_level === "EXPIRED"
                                      ? "sv-badge-crimson"
                                      : b.alert_level === "OK"
                                      ? "sv-badge-emerald"
                                      : "sv-badge-amber";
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
                              </React.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
