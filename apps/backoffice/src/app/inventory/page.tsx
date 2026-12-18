"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvCollapsibleForm } from "@/components/ui/SvCollapsibleForm";
import { SvSkeletonCards, SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSearchBar } from "@/components/ui/SvSearchBar";
import { SvSelect } from "@/components/ui/SvSelect";
import {
  groupByKey,
  SortableTh,
  SvExportMenu,
  SvPaginationBar,
  type SortDir,
} from "@/components/ui/SvTableControls";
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
import { exportToCSV, exportToXLSX } from "@/lib/export";

export default function InventoryPage() {
  const { dict, locale, session, hydrated, workspaceSettings } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;

  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);

  // Balances state (independent query)
  const [balances, setBalances] = useState<BalanceItem[]>([]);
  const [totalValuation, setTotalValuation] = useState("0.00");
  const [balTotal, setBalTotal] = useState(0);
  const [balTotalPages, setBalTotalPages] = useState(1);
  const [balPage, setBalPage] = useState(1);
  const [balPageSize, setBalPageSize] = useState(workspaceSettings.default_page_size || 25);
  const [balSearch, setBalSearch] = useState("");
  const [balLocFilter, setBalLocFilter] = useState("");
  const [balSortBy, setBalSortBy] = useState("location_code");
  const [balSortDir, setBalSortDir] = useState<SortDir>("asc");
  const [balGroupBy, setBalGroupBy] = useState<"none" | "location">("none");
  const [balLoaded, setBalLoaded] = useState(false);
  const [balFetching, setBalFetching] = useState(false);

  // Ledger state (independent query so txFilter changes never reload balances or blank UI)
  const [ledger, setLedger] = useState<LedgerEntryItem[]>([]);
  const [ledTotal, setLedTotal] = useState(0);
  const [ledTotalPages, setLedTotalPages] = useState(1);
  const [ledPage, setLedPage] = useState(1);
  const [ledPageSize, setLedPageSize] = useState(workspaceSettings.default_page_size || 25);
  const [txFilter, setTxFilter] = useState("ALL");
  const [ledSearch, setLedSearch] = useState("");
  const [ledLocFilter, setLedLocFilter] = useState("");
  const [ledSortBy, setLedSortBy] = useState("occurred_at");
  const [ledSortDir, setLedSortDir] = useState<SortDir>("desc");
  const [ledGroupBy, setLedGroupBy] = useState<"none" | "tx_type" | "location" | "month">("none");
  const [ledLoaded, setLedLoaded] = useState(false);
  const [ledFetching, setLedFetching] = useState(false);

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

  const balAbortRef = useRef<AbortController | null>(null);
  const ledAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const defSize = workspaceSettings.default_page_size || 25;
    setBalPageSize(defSize);
    setLedPageSize(defSize);
  }, [workspaceSettings.default_page_size]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    Promise.all([listLocations(token, locale), listProducts(token, { page: 1, page_size: 200 }, locale)])
      .then(([locRes, prodRes]) => {
        if (!active) return;
        setLocations(locRes.items);
        setProducts(prodRes.items);
        if (!locationId && locRes.items.length > 0) setLocationId(locRes.items[0].id);
        if (!productId && prodRes.items.length > 0) setProductId(prodRes.items[0].id);
      })
      .catch(() => {
        // Handled by main data loaders
      });
    return () => {
      active = false;
    };
  }, [token, locale, locationId, productId]);

  const loadBalances = useCallback(async () => {
    if (!token) return;
    balAbortRef.current?.abort();
    const ctrl = new AbortController();
    balAbortRef.current = ctrl;

    setBalFetching(true);
    setErrorMsg(null);
    try {
      const balRes = await listBalances(token, locale, {
        q: balSearch,
        location_id: balLocFilter,
        sort_by: balSortBy,
        sort_dir: balSortDir,
        page: balPage,
        page_size: balPageSize,
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      setBalances(balRes.items);
      setTotalValuation(balRes.total_valuation);
      setBalTotal(balRes.total ?? balRes.items.length);
      setBalTotalPages(balRes.total_pages ?? 1);
      setBalLoaded(true);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load stock balances");
    } finally {
      if (!ctrl.signal.aborted) setBalFetching(false);
    }
  }, [token, locale, balSearch, balLocFilter, balSortBy, balSortDir, balPage, balPageSize]);

  const loadLedger = useCallback(async () => {
    if (!token) return;
    ledAbortRef.current?.abort();
    const ctrl = new AbortController();
    ledAbortRef.current = ctrl;

    setLedFetching(true);
    setErrorMsg(null);
    try {
      const ledRes = await listLedger(
        token,
        {
          tx_type: txFilter,
          location_id: ledLocFilter,
          q: ledSearch,
          sort_by: ledSortBy,
          sort_dir: ledSortDir,
          page: ledPage,
          page_size: ledPageSize,
          signal: ctrl.signal,
        },
        locale
      );
      if (ctrl.signal.aborted) return;
      setLedger(ledRes.items);
      setLedTotal(ledRes.total ?? ledRes.items.length);
      setLedTotalPages(ledRes.total_pages ?? 1);
      setLedLoaded(true);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load stock ledger");
    } finally {
      if (!ctrl.signal.aborted) setLedFetching(false);
    }
  }, [token, locale, txFilter, ledLocFilter, ledSearch, ledSortBy, ledSortDir, ledPage, ledPageSize]);

  useEffect(() => {
    if (token) void loadBalances();
    return () => balAbortRef.current?.abort();
  }, [token, loadBalances]);

  useEffect(() => {
    if (token) void loadLedger();
    return () => ledAbortRef.current?.abort();
  }, [token, loadLedger]);

  function handleBalSort(col: string) {
    setBalPage(1);
    if (balSortBy === col) {
      setBalSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setBalSortBy(col);
      setBalSortDir("asc");
    }
  }

  function handleLedSort(col: string) {
    setLedPage(1);
    if (ledSortBy === col) {
      setLedSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setLedSortBy(col);
      setLedSortDir(col === "occurred_at" ? "desc" : "asc");
    }
  }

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
      await Promise.all([loadBalances(), loadLedger()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Movement failed");
    }
  }

  function handleExport(kind: "csv" | "xlsx") {
    const balHeaders = ["Location", "SKU", "Product Name", "UoM", "On Hand", "Moving WAC", "Valuation"];
    const balRows = balances.map((b) => [
      b.location_code,
      b.sku,
      b.product_name,
      b.base_uom_code,
      Number(b.qty_on_hand),
      Number(b.avg_cost),
      Number(b.valuation),
    ]);
    const ledHeaders = ["Occurred At", "Ref Number", "Type", "SKU", "Product", "Location", "Delta", "Qty After", "Unit Cost", "Total Cost Delta"];
    const ledRows = ledger.map((r) => [
      r.occurred_at.slice(0, 19).replace("T", " "),
      r.ref_number,
      r.tx_type,
      r.sku,
      r.product_name,
      r.location_name,
      Number(r.qty_delta),
      Number(r.qty_after),
      Number(r.unit_cost),
      Number(r.total_cost_delta),
    ]);

    if (kind === "csv") {
      exportToCSV("stockvera-stock-ledger.csv", ledHeaders, ledRows);
    } else {
      exportToXLSX("stockvera-inventory-ledger.xlsx", [
        { name: "Stock Ledger", headers: ledHeaders, rows: ledRows },
        { name: "Stock Balances", headers: balHeaders, rows: balRows },
      ]);
    }
  }

  const groupedBalances =
    balGroupBy === "location"
      ? groupByKey(balances, (b) => `${b.location_code} | ${b.location_name}`)
      : [{ group: "", items: balances }];

  const groupedLedger =
    ledGroupBy === "tx_type"
      ? groupByKey(ledger, (l) => l.tx_type)
      : ledGroupBy === "location"
      ? groupByKey(ledger, (l) => l.location_name)
      : ledGroupBy === "month"
      ? groupByKey(ledger, (l) => l.occurred_at.slice(0, 7))
      : [{ group: "", items: ledger }];

  return (
    <AppShell>
      {!hydrated ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SvSkeletonCards count={3} />
          <SvSkeletonTable rows={6} cols={6} />
        </div>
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
            <SvExportMenu
              disabled={balances.length === 0 && ledger.length === 0}
              onCSV={() => handleExport("csv")}
              onXLSX={() => handleExport("xlsx")}
            />
          </section>

          {errorMsg ? <div className="sv-error-box" role="alert" id="inventory-error-banner">{errorMsg}</div> : null}
          {statusMsg ? (
            <div className="sv-panel" role="status" id="inventory-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
              {statusMsg}
            </div>
          ) : null}

          <div className="sv-grid-3">
            <article className="sv-panel">
              <div className="sv-muted">{dict.inventory.totalValuation}</div>
              <div className="numeric-cell" id="kpi-total-valuation" style={{ fontSize: 28, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 6 }}>
                Rp{Number(totalValuation).toLocaleString("en-US", { maximumFractionDigits: 2 })}
              </div>
            </article>
            <article className="sv-panel">
              <div className="sv-muted">{dict.inventory.activeBalances}</div>
              <div className="numeric-cell" style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{balTotal}</div>
            </article>
            <article className="sv-panel">
              <div className="sv-muted">{dict.inventory.ledgerEvents}</div>
              <div className="numeric-cell" style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{ledTotal}</div>
            </article>
          </div>

          <SvCollapsibleForm
            id="inv-movement-form"
            title={dict.inventory.recordMovement}
            subtitle={isID ? "Catat penerimaan, pengeluaran, atau penyesuaian ke buku besar append-only." : "Post inbound, outbound, or adjustments cleanly into stock_ledger."}
          >
            <form onSubmit={handleSubmitMovement} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, alignItems: "end" }}>
              <div className="sv-field">
                <label htmlFor="mov-loc">{isID ? "Lokasi" : "Location"}</label>
                <SvSelect
                  id="mov-loc"
                  ariaLabel="Location"
                  value={locationId}
                  onChange={setLocationId}
                  options={locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` }))}
                />
              </div>
              <div className="sv-field">
                <label htmlFor="mov-prod">{isID ? "Produk (SKU)" : "Product (SKU)"}</label>
                <SvSelect
                  id="mov-prod"
                  ariaLabel="Product"
                  searchable
                  value={productId}
                  onChange={setProductId}
                  options={products.map((p) => ({ value: p.id, label: `${p.sku} | ${p.name}` }))}
                />
              </div>
              <div className="sv-field">
                <label htmlFor="mov-type">{isID ? "Jenis Mutasi" : "Event Type"}</label>
                <SvSelect
                  id="mov-type"
                  ariaLabel="Event Type"
                  value={txType}
                  onChange={setTxType}
                  options={[
                    { value: "GRN_IN", label: "GRN_IN (+ Inbound)" },
                    { value: "POS_SALE", label: "POS_SALE (- Outbound)" },
                    { value: "OPNAME_ADJ", label: "OPNAME_ADJ (+/-)" },
                    { value: "MANUAL_ADJ", label: "MANUAL_ADJ (+/-)" },
                  ]}
                />
              </div>
              <div className="sv-field">
                <label htmlFor="mov-ref">{isID ? "Nomor Referensi" : "Reference Number"}</label>
                <input id="mov-ref" className="sv-input sv-mono" value={refNumber} onChange={(e) => setRefNumber(e.target.value)} required />
              </div>
              <div className="sv-field">
                <label htmlFor="mov-qty">{isID ? "Qty Delta (Satuan Dasar)" : "Qty Delta (Base UoM)"}</label>
                <input id="mov-qty" className="sv-input numeric-cell" value={qtyDelta} onChange={(e) => setQtyDelta(e.target.value)} required />
              </div>
              <div className="sv-field">
                <label htmlFor="mov-cost">{isID ? "Harga Pokok Masuk / Unit" : "Unit Cost (Inbound)"}</label>
                <input id="mov-cost" className="sv-input numeric-cell" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
              </div>
              <div className="sv-field" style={{ gridColumn: "1 / -1" }}>
                <label htmlFor="mov-notes">{isID ? "Catatan" : "Notes"}</label>
                <input id="mov-notes" className="sv-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isID ? "Catatan audit opsional" : "Optional audit notes"} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <button type="submit" className="sv-btn sv-btn-primary" id="btn-submit-movement" style={{ width: "100%" }} disabled={products.length === 0}>
                  {dict.inventory.recordMovement}
                </button>
              </div>
            </form>
          </SvCollapsibleForm>

          {/* Stock Balances Table */}
          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? `Saldo & Moving WAC per Lokasi (${balTotal})` : `Stock Balances & Moving WAC (${balTotal})`}
              </h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <SvSearchBar
                  id="bal-search"
                  value={balSearch}
                  onSearch={(v) => {
                    setBalPage(1);
                    setBalSearch(v);
                  }}
                />
                <div style={{ width: 175 }}>
                  <SvSelect
                    ariaLabel="Balance Location Filter"
                    value={balLocFilter}
                    onChange={(v) => {
                      setBalPage(1);
                      setBalLocFilter(v);
                    }}
                    options={[
                      { value: "", label: isID ? "Semua Lokasi" : "All Locations" },
                      ...locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` })),
                    ]}
                  />
                </div>
                <div style={{ width: 165 }}>
                  <SvSelect
                    ariaLabel={dict.common.groupBy}
                    value={balGroupBy}
                    onChange={(v) => setBalGroupBy(v as "none" | "location")}
                    options={[
                      { value: "none", label: dict.common.noGroup },
                      { value: "location", label: isID ? "Kelompok: Lokasi" : "Group: Location" },
                    ]}
                  />
                </div>
              </div>
            </div>

            <SvTopProgress active={balFetching} label={dict.common.refreshing} />

            {!balLoaded ? (
              <SvSkeletonTable rows={4} cols={5} />
            ) : balances.length === 0 ? (
              <p className="sv-muted">{isID ? "Belum ada saldo stok sesuai filter ini." : "No stock balances match this filter."}</p>
            ) : (
              <div className={balFetching ? "sv-refetching" : undefined}>
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <SortableTh label={isID ? "Lokasi" : "Location"} sortKey="location_code" activeSort={balSortBy} sortDir={balSortDir} onSort={handleBalSort} />
                        <SortableTh label="SKU" sortKey="sku" activeSort={balSortBy} sortDir={balSortDir} onSort={handleBalSort} />
                        <SortableTh label={isID ? "Produk" : "Product"} sortKey="product_name" activeSort={balSortBy} sortDir={balSortDir} onSort={handleBalSort} />
                        <SortableTh label={isID ? "Saldo" : "On Hand"} sortKey="qty_on_hand" activeSort={balSortBy} sortDir={balSortDir} onSort={handleBalSort} numeric />
                        <SortableTh label="Moving WAC" sortKey="avg_cost" activeSort={balSortBy} sortDir={balSortDir} onSort={handleBalSort} numeric />
                        <SortableTh label={isID ? "Valuasi" : "Valuation"} sortKey="valuation" activeSort={balSortBy} sortDir={balSortDir} onSort={handleBalSort} numeric />
                      </tr>
                    </thead>
                    <tbody>
                      {groupedBalances.map((grp) => (
                        <React.Fragment key={grp.group || "all"}>
                          {grp.group ? (
                            <tr>
                              <td colSpan={6} style={{ background: "var(--sv-subtle)", fontWeight: 800 }}>
                                {grp.group} ({grp.items.length})
                              </td>
                            </tr>
                          ) : null}
                          {grp.items.map((b) => (
                            <tr key={`${b.location_id}-${b.product_id}`}>
                              <td><strong>{b.location_code}</strong></td>
                              <td className="sv-mono">{b.sku}</td>
                              <td>{b.product_name}</td>
                              <td className="num numeric-cell"><strong>{Number(b.qty_on_hand).toLocaleString("en-US")} {b.base_uom_code}</strong></td>
                              <td className="num numeric-cell">Rp{Number(b.avg_cost).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                              <td className="num numeric-cell">Rp{Number(b.valuation).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <SvPaginationBar
                  page={balPage}
                  totalPages={balTotalPages}
                  total={balTotal}
                  pageSize={balPageSize}
                  onPageChange={setBalPage}
                  onPageSizeChange={(sz) => {
                    setBalPage(1);
                    setBalPageSize(sz);
                  }}
                />
              </div>
            )}
          </section>

          {/* Immutable Stock Ledger Table (Smooth SWR Updates) */}
          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>
                {isID ? `Riwayat Kartu Stok Immutable (${ledTotal})` : `Immutable Stock Ledger Audit Trail (${ledTotal})`}
              </h2>
              <div className="sv-tabs">
                {["ALL", "GRN_IN", "POS_SALE", "TRANSFER_OUT", "TRANSFER_IN", "OPNAME_ADJ"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`sv-chip ${txFilter === t ? "is-active" : ""}`}
                    onClick={() => {
                      setLedPage(1);
                      setTxFilter(t);
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <SvSearchBar
                id="led-search"
                value={ledSearch}
                onSearch={(v) => {
                  setLedPage(1);
                  setLedSearch(v);
                }}
              />
              <div style={{ width: 175 }}>
                <SvSelect
                  ariaLabel="Ledger Location Filter"
                  value={ledLocFilter}
                  onChange={(v) => {
                    setLedPage(1);
                    setLedLocFilter(v);
                  }}
                  options={[
                    { value: "", label: isID ? "Semua Lokasi" : "All Locations" },
                    ...locations.map((l) => ({ value: l.id, label: `${l.code} | ${l.name}` })),
                  ]}
                />
              </div>
              <div style={{ width: 185 }}>
                <SvSelect
                  ariaLabel={dict.common.groupBy}
                  value={ledGroupBy}
                  onChange={(v) => setLedGroupBy(v as "none" | "tx_type" | "location" | "month")}
                  options={[
                    { value: "none", label: dict.common.noGroup },
                    { value: "tx_type", label: isID ? "Kelompok: Jenis Mutasi" : "Group: Type" },
                    { value: "location", label: isID ? "Kelompok: Lokasi" : "Group: Location" },
                    { value: "month", label: isID ? "Kelompok: Bulan" : "Group: Month" },
                  ]}
                />
              </div>
            </div>

            <SvTopProgress active={ledFetching} label={dict.common.refreshing} />

            {!ledLoaded ? (
              <SvSkeletonTable rows={5} cols={7} />
            ) : ledger.length === 0 ? (
              <p className="sv-muted">{isID ? "Belum ada mutasi tercatat pada filter ini." : "No ledger events recorded for this filter."}</p>
            ) : (
              <div className={ledFetching ? "sv-refetching" : undefined}>
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <SortableTh label={isID ? "Waktu" : "Time"} sortKey="occurred_at" activeSort={ledSortBy} sortDir={ledSortDir} onSort={handleLedSort} />
                        <th>{isID ? "Referensi" : "Ref"}</th>
                        <SortableTh label={isID ? "Jenis" : "Type"} sortKey="tx_type" activeSort={ledSortBy} sortDir={ledSortDir} onSort={handleLedSort} />
                        <SortableTh label="SKU" sortKey="sku" activeSort={ledSortBy} sortDir={ledSortDir} onSort={handleLedSort} />
                        <th>{isID ? "Lokasi" : "Location"}</th>
                        <SortableTh label="Delta" sortKey="qty_delta" activeSort={ledSortBy} sortDir={ledSortDir} onSort={handleLedSort} numeric />
                        <th className="num">{isID ? "Sesudah" : "After"}</th>
                        <SortableTh label={isID ? "HPP Unit" : "Unit Cost"} sortKey="unit_cost" activeSort={ledSortBy} sortDir={ledSortDir} onSort={handleLedSort} numeric />
                      </tr>
                    </thead>
                    <tbody>
                      {groupedLedger.map((grp) => (
                        <React.Fragment key={grp.group || "all"}>
                          {grp.group ? (
                            <tr>
                              <td colSpan={8} style={{ background: "var(--sv-subtle)", fontWeight: 800 }}>
                                {grp.group} ({grp.items.length})
                              </td>
                            </tr>
                          ) : null}
                          {grp.items.map((row) => (
                            <tr key={row.id}>
                              <td className="sv-mono">{row.occurred_at.slice(0, 19).replace("T", " ")}</td>
                              <td className="sv-mono"><strong>{row.ref_number}</strong></td>
                              <td><span className="sv-badge sv-badge-accent">{row.tx_type}</span></td>
                              <td className="sv-mono">{row.sku}</td>
                              <td>{row.location_name}</td>
                              <td className="num numeric-cell" style={{ fontWeight: 700, color: Number(row.qty_delta) >= 0 ? "var(--sv-emerald-text)" : "var(--sv-crimson-text)" }}>
                                {Number(row.qty_delta) > 0 ? `+${Number(row.qty_delta)}` : Number(row.qty_delta)}
                              </td>
                              <td className="num numeric-cell"><strong>{Number(row.qty_after)}</strong></td>
                              <td className="num numeric-cell">Rp{Number(row.unit_cost).toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <SvPaginationBar
                  page={ledPage}
                  totalPages={ledTotalPages}
                  total={ledTotal}
                  pageSize={ledPageSize}
                  onPageChange={setLedPage}
                  onPageSizeChange={(sz) => {
                    setLedPage(1);
                    setLedPageSize(sz);
                  }}
                />
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
