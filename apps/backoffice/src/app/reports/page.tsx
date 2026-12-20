"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvDatePicker } from "@/components/ui/SvDatePicker";
import { SvSkeletonCards, SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSearchBar } from "@/components/ui/SvSearchBar";
import { SvSelect } from "@/components/ui/SvSelect";
import { groupByKey, SortableTh, SvExportMenu, type SortDir } from "@/components/ui/SvTableControls";
import {
  downloadCoretaxCSV,
  getCoretaxPPNRecap,
  getMarginABCReport,
  type CoretaxRecapReport,
  type MarginABCReport,
} from "@/lib/api";
import { exportToCSV, exportToXLSX } from "@/lib/export";
import { localizeCategory } from "@/lib/localize";

function defaultDates(): { from: string; to: string } {
  const now = new Date();
  const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  return {
    from: past.toISOString().slice(0, 10),
    to: now.toISOString().slice(0, 10),
  };
}

function fmtMoney(raw: string, currencyCode: string): string {
  const num = Number.parseFloat(raw || "0");
  if (!Number.isFinite(num)) return raw;
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: currencyCode === "IDR" ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currencyCode === "IDR" ? `Rp${formatted}` : `${currencyCode} ${formatted}`;
}

export default function ReportsPage() {
  const { dict, locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;
  const currency = session?.tenant.currency_code || "IDR";
  const initial = defaultDates();

  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [marginReport, setMarginReport] = useState<MarginABCReport | null>(null);
  const [coretaxReport, setCoretaxReport] = useState<CoretaxRecapReport | null>(null);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("net_revenue");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [groupBy, setGroupBy] = useState<"none" | "abc" | "category">("none");

  const loadReports = useCallback(async () => {
    if (!token) return;
    setFetching(true);
    setErrorMsg(null);
    try {
      const [mRes, cRes] = await Promise.all([
        getMarginABCReport(token, fromDate, toDate, locale),
        getCoretaxPPNRecap(token, fromDate, toDate, locale),
      ]);
      setMarginReport(mRes);
      setCoretaxReport(cRes);
      setInitialLoaded(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load financial reports");
    } finally {
      setFetching(false);
    }
  }, [token, fromDate, toDate, locale]);

  useEffect(() => {
    if (token) {
      void loadReports();
    }
  }, [token, loadReports]);

  function handleSort(col: string) {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "sku" || col === "name" || col === "category_name" ? "asc" : "desc");
    }
  }

  const processedABC = useMemo(() => {
    const items = [...(marginReport?.items || [])];
    const q = search.trim().toLowerCase();
    const filtered = q
      ? items.filter(
          (it) =>
            it.sku.toLowerCase().includes(q) ||
            it.name.toLowerCase().includes(q) ||
            (it.category_name || "").toLowerCase().includes(q)
        )
      : items;

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "sku") cmp = a.sku.localeCompare(b.sku);
      else if (sortBy === "name") cmp = a.name.localeCompare(b.name);
      else if (sortBy === "category_name") cmp = (a.category_name || "").localeCompare(b.category_name || "");
      else if (sortBy === "qty_sold_base") cmp = Number(a.qty_sold_base) - Number(b.qty_sold_base);
      else if (sortBy === "total_cogs") cmp = Number(a.total_cogs) - Number(b.total_cogs);
      else if (sortBy === "gross_profit") cmp = Number(a.gross_profit) - Number(b.gross_profit);
      else if (sortBy === "revenue_share_pct") cmp = Number(a.revenue_share_pct) - Number(b.revenue_share_pct);
      else cmp = Number(a.net_revenue) - Number(b.net_revenue);
      return sortDir === "asc" ? cmp : -cmp;
    });

    return filtered;
  }, [marginReport?.items, search, sortBy, sortDir]);

  const groupedABC =
    groupBy === "abc"
      ? groupByKey(processedABC, (i) => `Class ${i.abc_class}`)
      : groupBy === "category"
      ? groupByKey(processedABC, (i) => localizeCategory(i.category_name || "Other", locale))
      : [{ group: "", items: processedABC }];

  async function handleExportCoretaxCSV() {
    if (!token) return;
    try {
      const csvText = await downloadCoretaxCSV(token, fromDate, toDate);
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stockvera-coretax-ppn-${fromDate}-${toDate}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to download Coretax CSV");
    }
  }

  function handleExportSummary(kind: "csv" | "xlsx") {
    const abcHeaders = ["SKU", "Product", "Category", "Qty Sold", "UoM", "Net Revenue", "COGS (WAC)", "Gross Profit", "Share %", "Cumulative %", "ABC Class"];
    const abcRows = processedABC.map((i) => [
      i.sku,
      i.name,
      i.category_name,
      Number(i.qty_sold_base),
      i.base_uom_code,
      Number(i.net_revenue),
      Number(i.total_cogs),
      Number(i.gross_profit),
      Number(i.revenue_share_pct),
      Number(i.cumulative_pct),
      i.abc_class,
    ]);

    if (kind === "csv") {
      exportToCSV(`stockvera-abc-margin-${fromDate}-${toDate}.csv`, abcHeaders, abcRows);
      return;
    }

    const kpiHeaders = ["Metric", "Value"];
    const s = marginReport?.summary;
    const kpiRows = s
      ? [
          ["Date Window", `${fromDate} to ${toDate}`],
          ["Completed Orders", s.order_count],
          ["Gross Revenue", Number(s.gross_revenue)],
          ["Net Revenue", Number(s.net_revenue)],
          ["Tax Collected", Number(s.total_tax_collected)],
          ["Total COGS (WAC)", Number(s.total_cogs)],
          ["Gross Profit", Number(s.gross_profit)],
          ["Gross Margin %", Number(s.gross_margin_pct)],
        ]
      : [];

    const taxHeaders = ["Tax Code", "Profile", "Effective Rate %", "Invoices", "DPP (100%)", "DPP Nilai Lain (11/12)", "PPN Tax", "Gross Total"];
    const taxRows = (coretaxReport?.profiles || []).map((row) => [
      row.tax_code,
      row.tax_name,
      Number((Number.parseFloat(row.effective_rate) * 100).toFixed(2)),
      row.invoice_count,
      Number(row.dpp_amount),
      Number(row.dpp_other_val_amount),
      Number(row.tax_amount),
      Number(row.gross_total),
    ]);

    exportToXLSX(`stockvera-reports-${fromDate}-${toDate}.xlsx`, [
      { name: "KPI Summary", headers: kpiHeaders, rows: kpiRows },
      { name: "Margin & ABC", headers: abcHeaders, rows: abcRows },
      { name: "Coretax PPN", headers: taxHeaders, rows: taxRows },
    ]);
  }

  return (
    <AppShell>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section className="sv-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.reports.title}</h1>
              <p className="sv-muted" style={{ marginTop: 6, marginBottom: 0 }}>{dict.reports.subtitle}</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <SvDatePicker
                id="report-from-date"
                ariaLabel={isID ? "Dari tanggal" : "From date"}
                locale={locale}
                value={fromDate}
                onChange={setFromDate}
                style={{ width: 168 }}
              />
              <SvDatePicker
                id="report-to-date"
                ariaLabel={isID ? "Sampai tanggal" : "To date"}
                locale={locale}
                value={toDate}
                onChange={setToDate}
                style={{ width: 168 }}
              />
              <button type="button" className="sv-btn sv-btn-outline" id="btn-apply-report-dates" onClick={() => void loadReports()} disabled={fetching}>
                {dict.reports.applyFilter}
              </button>
              <button type="button" className="sv-btn sv-btn-outline" id="btn-export-coretax" onClick={() => void handleExportCoretaxCSV()} disabled={!session}>
                {dict.reports.downloadCsv}
              </button>
              <SvExportMenu
                disabled={!session || !marginReport}
                onCSV={() => handleExportSummary("csv")}
                onXLSX={() => handleExportSummary("xlsx")}
              />
            </div>
          </div>
          {errorMsg && <div className="sv-error-box" style={{ marginTop: 12 }}>{errorMsg}</div>}
        </section>

        {!hydrated ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <SvSkeletonCards count={3} />
            <SvSkeletonTable rows={5} cols={6} />
          </div>
        ) : !session ? (
          <section className="sv-panel">
            <p className="sv-muted">{dict.auth.signInTitle}</p>
            <Link href="/login" className="sv-btn sv-btn-primary" style={{ marginTop: 10 }}>
              {dict.auth.signInBtn}
            </Link>
          </section>
        ) : (
          <>
            <SvTopProgress active={fetching} label={dict.common.refreshing} />

            {!initialLoaded ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <SvSkeletonCards count={3} />
                <SvSkeletonTable rows={5} cols={6} />
              </div>
            ) : (
              <div className={fetching ? "sv-refetching" : undefined} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <section className="sv-grid-3">
                  <article className="sv-panel">
                    <div className="sv-muted">{dict.reports.grossRevenue}</div>
                    <div className="numeric-cell" style={{ fontSize: 24, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 6 }}>
                      {fmtMoney(marginReport?.summary.gross_revenue || "0", currency)}
                    </div>
                    <div className="sv-muted" style={{ marginTop: 4 }}>
                      {isID ? "Order:" : "Orders:"} {marginReport?.summary.order_count ?? 0} | {dict.reports.taxCollected}: {fmtMoney(marginReport?.summary.total_tax_collected || "0", currency)}
                    </div>
                  </article>
                  <article className="sv-panel">
                    <div className="sv-muted">{dict.reports.netRevenue} / {dict.reports.totalCogs}</div>
                    <div className="numeric-cell" style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>
                      {fmtMoney(marginReport?.summary.net_revenue || "0", currency)}
                    </div>
                    <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>
                      {dict.reports.totalCogs}: {fmtMoney(marginReport?.summary.total_cogs || "0", currency)}
                    </div>
                  </article>
                  <article className="sv-panel">
                    <div className="sv-muted">{dict.reports.grossProfit}</div>
                    <div className="numeric-cell" style={{ fontSize: 24, fontWeight: 800, color: "var(--sv-emerald)", marginTop: 6 }}>
                      {fmtMoney(marginReport?.summary.gross_profit || "0", currency)}
                    </div>
                    <div className="sv-badge sv-badge-emerald numeric-cell" style={{ marginTop: 6 }}>
                      {dict.reports.grossMarginPct}: {marginReport?.summary.gross_margin_pct || "0.00"}%
                    </div>
                  </article>
                </section>

                <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                    <h2 style={{ fontSize: 17, fontWeight: 700 }}>{dict.reports.abcTitle}</h2>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <SvSearchBar id="reports-abc-search" value={search} onSearch={setSearch} />
                      <div style={{ width: 175 }}>
                        <SvSelect
                          ariaLabel={dict.common.groupBy}
                          value={groupBy}
                          onChange={(v) => setGroupBy(v as "none" | "abc" | "category")}
                          options={[
                            { value: "none", label: dict.common.noGroup },
                            { value: "abc", label: isID ? "Kelompok: Kelas ABC" : "Group: ABC Class" },
                            { value: "category", label: isID ? "Kelompok: Kategori" : "Group: Category" },
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                  {processedABC.length === 0 ? (
                    <p className="sv-muted">{dict.reports.emptyRows}</p>
                  ) : (
                    <div className="sv-table-wrap">
                      <table className="sv-table">
                        <thead>
                          <tr>
                            <SortableTh label="SKU" sortKey="sku" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                            <SortableTh label={isID ? "Produk" : "Product"} sortKey="name" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                            <SortableTh label={isID ? "Kategori" : "Category"} sortKey="category_name" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} />
                            <SortableTh label={isID ? "Terjual" : "Qty Sold"} sortKey="qty_sold_base" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                            <SortableTh label={isID ? "Penjualan Bersih" : "Net Revenue"} sortKey="net_revenue" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                            <SortableTh label={isID ? "HPP (WAC)" : "COGS (WAC)"} sortKey="total_cogs" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                            <SortableTh label={isID ? "Laba Kotor" : "Gross Profit"} sortKey="gross_profit" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                            <SortableTh label="Share %" sortKey="revenue_share_pct" activeSort={sortBy} sortDir={sortDir} onSort={handleSort} numeric />
                            <th className="num">Cumul %</th>
                            <th>ABC</th>
                          </tr>
                        </thead>
                        <tbody>
                          {groupedABC.map((grp) => (
                            <React.Fragment key={grp.group || "all"}>
                              {grp.group ? (
                                <tr>
                                  <td colSpan={10} style={{ background: "var(--sv-subtle)", fontWeight: 800 }}>
                                    {grp.group} ({grp.items.length})
                                  </td>
                                </tr>
                              ) : null}
                              {grp.items.map((item) => (
                                <tr key={item.product_id}>
                                  <td className="sv-mono">{item.sku}</td>
                                  <td style={{ fontWeight: 600 }}>{item.name}</td>
                                  <td>{localizeCategory(item.category_name, locale)}</td>
                                  <td className="num numeric-cell">{item.qty_sold_base} {item.base_uom_code}</td>
                                  <td className="num numeric-cell">{fmtMoney(item.net_revenue, currency)}</td>
                                  <td className="num numeric-cell">{fmtMoney(item.total_cogs, currency)}</td>
                                  <td className="num numeric-cell" style={{ fontWeight: 700, color: "var(--sv-emerald)" }}>
                                    {fmtMoney(item.gross_profit, currency)}
                                  </td>
                                  <td className="num numeric-cell">{item.revenue_share_pct}%</td>
                                  <td className="num numeric-cell">{item.cumulative_pct}%</td>
                                  <td>
                                    <span className={`sv-badge ${item.abc_class === "A" ? "sv-badge-emerald" : item.abc_class === "B" ? "sv-badge-accent" : "sv-badge-crimson"}`}>
                                      Class {item.abc_class}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </React.Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>{dict.reports.coretaxTitle}</h2>
                  {!coretaxReport?.profiles || coretaxReport.profiles.length === 0 ? (
                    <p className="sv-muted">{dict.reports.emptyRows}</p>
                  ) : (
                    <div className="sv-table-wrap">
                      <table className="sv-table">
                        <thead>
                          <tr>
                            <th>{isID ? "Kode" : "Code"}</th>
                            <th>{isID ? "Profil Pajak" : "Tax Profile"}</th>
                            <th className="num">{isID ? "Tarif Efektif" : "Effective Rate"}</th>
                            <th className="num">{isID ? "Faktur" : "Invoices"}</th>
                            <th className="num">DPP (100%)</th>
                            <th className="num">DPP Nilai Lain (11/12)</th>
                            <th className="num">{isID ? "Pajak PPN" : "PPN Tax"}</th>
                            <th className="num">{isID ? "Total Bruto" : "Gross Total"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {coretaxReport.profiles.map((row) => (
                            <tr key={row.tax_code}>
                              <td className="sv-mono">{row.tax_code}</td>
                              <td style={{ fontWeight: 600 }}>{row.tax_name}</td>
                              <td className="num numeric-cell">{(Number.parseFloat(row.effective_rate) * 100).toFixed(2)}%</td>
                              <td className="num numeric-cell">{row.invoice_count}</td>
                              <td className="num numeric-cell">{fmtMoney(row.dpp_amount, currency)}</td>
                              <td className="num numeric-cell">{fmtMoney(row.dpp_other_val_amount, currency)}</td>
                              <td className="num numeric-cell" style={{ fontWeight: 700 }}>{fmtMoney(row.tax_amount, currency)}</td>
                              <td className="num numeric-cell" style={{ fontWeight: 700, color: "var(--sv-price-accent)" }}>
                                {fmtMoney(row.gross_total, currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
