"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvDatePicker } from "@/components/ui/SvDatePicker";
import { SvHoverTooltip } from "@/components/ui/SvHoverTooltip";
import { SvSkeletonCards, SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSelect } from "@/components/ui/SvSelect";
import {
  getAnalyticsPulse,
  getDeepAnalytics,
  listLocations,
  type DeepAnalyticsReport,
  type LocationItem,
} from "@/lib/api";
import { exportToCSV, exportToXLSX } from "@/lib/export";
import { localizeCategory, localizeMovementType, localizePaymentMethod } from "@/lib/localize";

function fmtMoney(raw: string | number, currency: string): string {
  const n = typeof raw === "number" ? raw : Number.parseFloat(raw || "0");
  if (!Number.isFinite(n)) return String(raw);
  const f = n.toLocaleString("en-US", { minimumFractionDigits: currency === "IDR" ? 0 : 2, maximumFractionDigits: 2 });
  return currency === "IDR" ? `Rp${f}` : `${currency} ${f}`;
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const DONUT_COLORS = ["#1D4ED8", "#047857", "#D97706", "#7C3AED", "#0E7490", "#B91C1C"];

export default function LiveAnalyticsPage() {
  const { locale, session, hydrated } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;
  const currency = session?.tenant.currency_code || "IDR";

  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [fromDate, setFromDate] = useState<string>(() => isoDaysAgo(30));
  const [toDate, setToDate] = useState<string>(() => isoDaysAgo(0));
  const [locationId, setLocationId] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [payMethod, setPayMethod] = useState<string>("");
  const [granularity, setGranularity] = useState<"day" | "week">("day");
  const [chartMode, setChartMode] = useState<"bar" | "line" | "area">("bar");

  const [showRevenue, setShowRevenue] = useState(true);
  const [showProfit, setShowProfit] = useState(true);
  const [showCOGS, setShowCOGS] = useState(false);

  const [liveEnabled, setLiveEnabled] = useState(true);
  const [pollSeconds, setPollSeconds] = useState<number>(10);
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [syncPulseNote, setSyncPulseNote] = useState<string>("");

  const [report, setReport] = useState<DeepAnalyticsReport | null>(null);
  const [fetching, setFetching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [tooltip, setTooltip] = useState<{ x: number; y: number; content: React.ReactNode } | null>(null);

  const reqSeqRef = useRef(0);
  const lastHashRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!token) return;
    listLocations(token, locale)
      .then((res) => setLocations(res.items || []))
      .catch(() => {});
  }, [token, locale]);

  const fetchDeep = useCallback(
    async (silent = false) => {
      if (!token) return;
      const mySeq = ++reqSeqRef.current;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      if (!silent) setFetching(true);
      setErrorMsg(null);
      try {
        const res = await getDeepAnalytics(
          token,
          {
            from: fromDate,
            to: toDate,
            location_id: locationId || undefined,
            category: category || undefined,
            payment_method: payMethod || undefined,
            granularity,
          },
          locale,
          ctrl.signal
        );
        if (ctrl.signal.aborted || mySeq !== reqSeqRef.current) return;
        setReport(res);
        lastHashRef.current = res.snapshot_hash;
        setLastUpdated(new Date().toLocaleTimeString(isID ? "id-ID" : "en-US", { hour12: false }));
      } catch (err) {
        if (ctrl.signal.aborted || mySeq !== reqSeqRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : "Failed to load analytics");
      } finally {
        if (!ctrl.signal.aborted && mySeq === reqSeqRef.current) {
          setFetching(false);
        }
      }
    },
    [token, fromDate, toDate, locationId, category, payMethod, granularity, locale, isID]
  );

  useEffect(() => {
    if (token) void fetchDeep(false);
    return () => abortRef.current?.abort();
  }, [token, fetchDeep]);

  // Conflict-free real-time pulse polling (pauses automatically when tab is hidden).
  useEffect(() => {
    if (!token || !liveEnabled || pollSeconds <= 0) return;

    let stopped = false;
    const runPulse = async () => {
      if (stopped || document.hidden) return;
      try {
        const pulse = await getAnalyticsPulse(token, locale);
        if (stopped) return;
        if (pulse.snapshot_hash !== lastHashRef.current) {
          setSyncPulseNote(isID ? "Data baru terdeteksi, memperbarui otomatis..." : "Fresh data detected, syncing...");
          await fetchDeep(true);
          window.setTimeout(() => setSyncPulseNote(""), 2200);
        } else {
          setLastUpdated(new Date().toLocaleTimeString(isID ? "id-ID" : "en-US", { hour12: false }));
        }
      } catch {
        // Silent retry next cycle
      }
    };

    const timer = window.setInterval(() => void runPulse(), pollSeconds * 1000);
    const onVisibility = () => {
      if (!document.hidden) void runPulse();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [token, liveEnabled, pollSeconds, locale, fetchDeep, isID]);

  function applyQuickRange(days: number) {
    setFromDate(isoDaysAgo(days));
    setToDate(isoDaysAgo(0));
  }

  function showTip(e: React.MouseEvent, content: React.ReactNode) {
    setTooltip({ x: e.clientX, y: e.clientY, content });
  }

  const maxSeriesVal = useMemo(() => {
    if (!report || report.time_series.length === 0) return 1;
    let m = 1;
    for (const p of report.time_series) {
      if (showRevenue) m = Math.max(m, Number.parseFloat(p.revenue) || 0);
      if (report.financial_visible && showProfit) m = Math.max(m, Number.parseFloat(p.profit) || 0);
      if (report.financial_visible && showCOGS) m = Math.max(m, Number.parseFloat(p.cogs) || 0);
    }
    return m;
  }, [report, showRevenue, showProfit, showCOGS]);

  const maxBranchVal = useMemo(() => {
    if (!report || report.branch_comparison.length === 0) return 1;
    return Math.max(1, ...report.branch_comparison.map((b) => Number.parseFloat(b.revenue) || Number.parseFloat(b.valuation) || 0));
  }, [report]);

  const maxCatVal = useMemo(() => {
    if (!report || report.category_performance.length === 0) return 1;
    return Math.max(1, ...report.category_performance.map((c) => Math.max(Number.parseFloat(c.revenue) || 0, Number.parseFloat(c.valuation) || 0)));
  }, [report]);

  const maxHourOrders = useMemo(() => {
    if (!report) return 1;
    return Math.max(1, ...report.hourly_heatmap.map((h) => h.orders));
  }, [report]);

  const donutArcs = useMemo(() => {
    if (!report || report.payment_breakdown.length === 0) return [];
    const total = report.payment_breakdown.reduce((acc, p) => acc + (Number.parseFloat(p.amount) || 0), 0);
    if (total <= 0) return [];
    const radius = 56;
    const circ = 2 * Math.PI * radius;
    let offset = 0;
    return report.payment_breakdown.map((p, idx) => {
      const val = Number.parseFloat(p.amount) || 0;
      const frac = val / total;
      const dash = frac * circ;
      const item = { ...p, dash, gap: circ - dash, offset, color: DONUT_COLORS[idx % DONUT_COLORS.length] };
      offset += dash;
      return item;
    });
  }, [report]);

  function handleExportExcel() {
    if (!report) return;
    const fname = `stockvera-analytics-${report.from_date}_${report.to_date}.xlsx`;
    exportToXLSX(fname, [
      {
        name: "Ringkasan",
        headers: ["Metrik", "Nilai"],
        rows: [
          ["Periode", `${report.from_date} - ${report.to_date}`],
          ["Omzet Kotor", report.summary.gross_revenue],
          ["Penjualan Bersih", report.summary.net_revenue],
          ["Laba Kotor", report.financial_visible ? report.summary.gross_profit : "Restricted"],
          ["Margin %", report.financial_visible ? report.summary.gross_margin_pct : "Restricted"],
          ["Rata-Rata Struk (AOV)", report.summary.avg_order_value],
          ["Total Transaksi", report.summary.orders_count],
          ["Total Unit Terjual", report.summary.units_sold],
          ["Valuasi Stok (WAC)", report.summary.total_valuation],
          ["SKU Aktif", report.summary.active_skus],
        ],
      },
      {
        name: "Tren",
        headers: ["Periode", "Omzet", "HPP", "Laba Kotor", "Order", "Unit"],
        rows: report.time_series.map((t) => [t.period, Number(t.revenue), Number(t.cogs), Number(t.profit), t.orders, Number(t.units)]),
      },
      {
        name: "Gerai",
        headers: ["Kode", "Lokasi", "Omzet", "Laba", "Order", "AOV", "Valuasi"],
        rows: report.branch_comparison.map((b) => [b.location_code, b.location_name, Number(b.revenue), Number(b.profit), b.orders, Number(b.avg_order_value), Number(b.valuation)]),
      },
      {
        name: "Pembayaran",
        headers: ["Metode", "Nominal", "Order", "Porsi %"],
        rows: report.payment_breakdown.map((p) => [localizePaymentMethod(p.method, locale), Number(p.amount), p.orders, Number(p.share_pct)]),
      },
      {
        name: "Kategori",
        headers: ["Kategori", "Valuasi", "Omzet", "Laba", "Unit Terjual", "SKU"],
        rows: report.category_performance.map((c) => [localizeCategory(c.category, locale), Number(c.valuation), Number(c.revenue), Number(c.profit), Number(c.units_sold), c.sku_count]),
      },
      {
        name: "Top SKU",
        headers: ["SKU", "Produk", "Kategori", "Terjual", "Omzet", "Laba", "Margin %", "Stok"],
        rows: report.top_skus.map((s) => [s.sku, s.name, localizeCategory(s.category, locale), Number(s.units_sold), Number(s.revenue), Number(s.profit), Number(s.margin_pct), Number(s.stock_on_hand)]),
      },
    ]);
  }

  function handleExportCSV() {
    if (!report) return;
    exportToCSV(
      `stockvera-analytics-series-${report.from_date}_${report.to_date}.csv`,
      ["Period", "Revenue", "COGS", "Profit", "Orders", "Units"],
      report.time_series.map((t) => [t.period, t.revenue, t.cogs, t.profit, t.orders, t.units])
    );
  }

  return (
    <AppShell>
      {!hydrated ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SvSkeletonCards count={4} />
          <SvSkeletonTable rows={5} cols={5} />
        </div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>{isID ? "Analitik & Monitoring Live" : "Live Deep Analytics"}</h1>
          <p className="sv-muted">{isID ? "Silakan masuk untuk memantau telemetri real-time workspace Anda." : "Sign in to monitor your workspace telemetry in real time."}</p>
          <Link href="/login?demo=owner" className="sv-btn sv-btn-primary">{isID ? "Masuk ke Workspace" : "Sign In"}</Link>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Header & Live Sync Controls */}
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h1 style={{ fontSize: 24, fontWeight: 800 }}>{isID ? "Pusat Analitik & Monitoring Live" : "Live Deep Analytics Command Center"}</h1>
                <span className={`sv-badge ${liveEnabled ? "sv-badge-emerald" : "sv-badge-amber"}`} id="analytics-live-badge">
                  <span className={`sv-live-dot ${liveEnabled ? "is-on" : ""}`} />
                  {liveEnabled ? "LIVE" : (isID ? "JEDA" : "PAUSED")}
                </span>
              </div>
              <p className="sv-muted" style={{ margin: "4px 0 0" }}>
                {syncPulseNote || (isID ? `Sinkronisasi anti-bentrok (pulse check). Terakhir diperbarui: ${lastUpdated || "-"}` : `Conflict-free pulse sync. Last updated: ${lastUpdated || "-"}`)}
              </p>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                id="btn-analytics-live-toggle"
                className={`sv-btn ${liveEnabled ? "sv-btn-primary" : "sv-btn-outline"}`}
                style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }}
                onClick={() => setLiveEnabled((p) => !p)}
              >
                {liveEnabled ? (isID ? "Jeda Live" : "Pause Live") : (isID ? "Aktifkan Live" : "Resume Live")}
              </button>
              <div style={{ width: 132 }}>
                <SvSelect
                  id="analytics-poll-select"
                  value={String(pollSeconds)}
                  onChange={(v) => setPollSeconds(Number(v))}
                  options={[
                    { value: "5", label: isID ? "Cek tiap 5d" : "Every 5s" },
                    { value: "10", label: isID ? "Cek tiap 10d" : "Every 10s" },
                    { value: "30", label: isID ? "Cek tiap 30d" : "Every 30s" },
                    { value: "60", label: isID ? "Cek tiap 60d" : "Every 60s" },
                  ]}
                />
              </div>
              <button type="button" className="sv-btn sv-btn-outline" style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={() => void fetchDeep(false)} disabled={fetching}>
                {isID ? "Segarkan" : "Refresh"}
              </button>
              <button type="button" className="sv-btn sv-btn-outline" style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={handleExportCSV} disabled={!report}>
                CSV
              </button>
              <button type="button" id="btn-export-analytics-xlsx" className="sv-btn sv-btn-primary" style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={handleExportExcel} disabled={!report}>
                {isID ? "Ekspor Excel (.xlsx)" : "Export Excel (.xlsx)"}
              </button>
            </div>
          </section>

          {/* Advanced Filter Bar */}
          <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
              <div className="sv-field" style={{ width: 168 }}>
                <label>{isID ? "Dari Tanggal" : "From Date"}</label>
                <SvDatePicker id="an-from-date" locale={locale} value={fromDate} onChange={setFromDate} />
              </div>
              <div className="sv-field" style={{ width: 168 }}>
                <label>{isID ? "Sampai Tanggal" : "To Date"}</label>
                <SvDatePicker id="an-to-date" locale={locale} value={toDate} onChange={setToDate} />
              </div>
              <div className="sv-field" style={{ minWidth: 185, flex: "1 1 185px" }}>
                <label>{isID ? "Lokasi / Gerai" : "Location / Branch"}</label>
                <SvSelect
                  id="an-location-filter"
                  value={locationId}
                  onChange={setLocationId}
                  options={[
                    { value: "", label: isID ? "Semua Lokasi" : "All Locations" },
                    ...locations.map((l) => ({ value: l.id, label: `${l.code} - ${l.name}` })),
                  ]}
                />
              </div>
              <div className="sv-field" style={{ minWidth: 165, flex: "1 1 165px" }}>
                <label>{isID ? "Kategori" : "Category"}</label>
                <SvSelect
                  id="an-category-filter"
                  value={category}
                  onChange={setCategory}
                  options={[
                    { value: "", label: isID ? "Semua Kategori" : "All Categories" },
                    ...["Staples", "Groceries", "Beverages", "Dairy", "Snacks", "Household", "Personal Care", "Fresh & Bakery"].map((c) => ({
                      value: c,
                      label: localizeCategory(c, locale),
                    })),
                  ]}
                />
              </div>
              <div className="sv-field" style={{ minWidth: 160 }}>
                <label>{isID ? "Metode Bayar" : "Payment"}</label>
                <SvSelect
                  id="an-payment-filter"
                  value={payMethod}
                  onChange={setPayMethod}
                  options={[
                    { value: "", label: isID ? "Semua Metode" : "All Methods" },
                    { value: "CASH", label: localizePaymentMethod("CASH", locale) },
                    { value: "QRIS_DYNAMIC", label: localizePaymentMethod("QRIS_DYNAMIC", locale) },
                    { value: "QRIS_STATIC", label: localizePaymentMethod("QRIS_STATIC", locale) },
                    { value: "CARD_EDC", label: localizePaymentMethod("CARD_EDC", locale) },
                  ]}
                />
              </div>
              <div className="sv-field" style={{ width: 135 }}>
                <label>{isID ? "Granularitas" : "Granularity"}</label>
                <SvSelect
                  id="an-granularity"
                  value={granularity}
                  onChange={(v) => setGranularity(v as "day" | "week")}
                  options={[
                    { value: "day", label: isID ? "Harian" : "Daily" },
                    { value: "week", label: isID ? "Mingguan" : "Weekly" },
                  ]}
                />
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span className="sv-muted" style={{ fontSize: 12 }}>{isID ? "Rentang Cepat:" : "Quick Range:"}</span>
              {[7, 14, 30, 90, 180].map((d) => (
                <button key={d} type="button" className="sv-chip" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => applyQuickRange(d)}>
                  {d}{isID ? "H" : "D"}
                </button>
              ))}
            </div>
          </section>

          {errorMsg ? <div className="sv-error-box" role="alert">{errorMsg}</div> : null}
          <SvTopProgress active={fetching} label={isID ? "Memuat analitik..." : "Syncing analytics..."} />

          {report && !report.financial_visible ? (
            <div className="sv-signal-card is-info">
              <strong>{isID ? "Mode Operasional (Peran Gudang / Warehouse)" : "Operational View (Warehouse Role)"}</strong>
              <span style={{ fontSize: 13 }}>
                {isID
                  ? "Sesuai otoritas RBAC Anda, metrik laba kotor, HPP, dan margin disembunyikan. Seluruh data pergerakan stok, volume unit, dan kesehatan FEFO tampil lengkap secara real-time."
                  : "Per your RBAC permissions, financial profit/COGS/margin metrics are redacted. All stock volume, movement, and FEFO health telemetry remain live."}
              </span>
            </div>
          ) : null}

          {!report ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <SvSkeletonCards count={4} />
              <SvSkeletonTable rows={6} cols={5} />
            </div>
          ) : (
            <div className={fetching ? "sv-refetching" : undefined} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* KPI Strip */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(215px, 1fr))", gap: 14 }}>
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? "Omzet Kotor" : "Gross Revenue"}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 4, overflowWrap: "anywhere" }}>
                    {fmtMoney(report.summary.gross_revenue, currency)}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>{report.summary.orders_count} {isID ? "order" : "orders"} | {Number(report.summary.units_sold).toLocaleString("en-US")} {isID ? "unit" : "units"}</div>
                </article>
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? "Rata-Rata Struk (AOV)" : "Average Order Value"}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, marginTop: 4, overflowWrap: "anywhere" }}>
                    {fmtMoney(report.summary.avg_order_value, currency)}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>{isID ? "PO Terbuka:" : "Open POs:"} {report.summary.open_pos_count} | {report.summary.in_transit_count} IN_TRANSIT</div>
                </article>
                {report.financial_visible ? (
                  <article className="sv-panel sv-pop-card">
                    <div className="sv-muted">{isID ? "Laba Kotor & Margin" : "Gross Profit & Margin"}</div>
                    <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, color: "var(--sv-emerald-text)", marginTop: 4, overflowWrap: "anywhere" }}>
                      {fmtMoney(report.summary.gross_profit, currency)}
                    </div>
                    <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>Margin: {report.summary.gross_margin_pct}% | HPP: {fmtMoney(report.summary.total_cogs, currency)}</div>
                  </article>
                ) : null}
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? "Valuasi Persediaan (WAC)" : "Stock Valuation (WAC)"}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, marginTop: 4, overflowWrap: "anywhere" }}>
                    {fmtMoney(report.summary.total_valuation, currency)}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>{report.summary.active_skus} SKU | {report.summary.critical_expiry_count} FEFO Kritis</div>
                </article>
              </div>

              {/* 1. Multi-Series Time Series Chart */}
              <section className="sv-panel">
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12 }}>
                  <h2 style={{ fontSize: 17, fontWeight: 800 }}>{isID ? "Tren Multi-Seri Penjualan & Profitabilitas" : "Multi-Series Revenue & Profitability Trend"}</h2>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button type="button" className={`sv-chip ${showRevenue ? "is-active" : ""}`} onClick={() => setShowRevenue((s) => !s)}>{isID ? "Omzet" : "Revenue"}</button>
                    {report.financial_visible ? (
                      <>
                        <button type="button" className={`sv-chip ${showProfit ? "is-active" : ""}`} onClick={() => setShowProfit((s) => !s)}>{isID ? "Laba" : "Profit"}</button>
                        <button type="button" className={`sv-chip ${showCOGS ? "is-active" : ""}`} onClick={() => setShowCOGS((s) => !s)}>HPP</button>
                      </>
                    ) : null}
                    {(["bar", "line", "area"] as const).map((m) => (
                      <button key={m} type="button" className={`sv-chip ${chartMode === m ? "is-active" : ""}`} onClick={() => setChartMode(m)}>
                        {m.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                {report.time_series.length === 0 ? (
                  <p className="sv-muted">{isID ? "Belum ada transaksi pada rentang filter ini." : "No completed sales in this date filter."}</p>
                ) : (
                  <div style={{ width: "100%", overflowX: "auto" }}>
                    <svg viewBox={`0 0 ${Math.max(620, report.time_series.length * 54)} 240`} style={{ width: "100%", minWidth: 460, height: 240, display: "block" }} onMouseLeave={() => setTooltip(null)}>
                      <line x1="24" y1="200" x2={Math.max(600, report.time_series.length * 54 - 16)} y2="200" stroke="var(--sv-border-strong)" strokeWidth="1" />
                      {chartMode === "bar" ? (
                        report.time_series.map((pt, idx) => {
                          const slotW = (Math.max(580, report.time_series.length * 54 - 48)) / report.time_series.length;
                          const x0 = 28 + idx * slotW + slotW * 0.1;
                          const activeCount = (showRevenue ? 1 : 0) + (report.financial_visible && showProfit ? 1 : 0) + (report.financial_visible && showCOGS ? 1 : 0);
                          const bw = Math.min(24, (slotW * 0.78) / Math.max(1, activeCount));
                          const tip = (
                            <>
                              <div className="sv-mono" style={{ fontWeight: 800, marginBottom: 3 }}>{pt.period}</div>
                              <div className="numeric-cell">{isID ? "Omzet" : "Revenue"}: <strong>{fmtMoney(pt.revenue, currency)}</strong></div>
                              {report.financial_visible ? (
                                <>
                                  <div className="numeric-cell" style={{ color: "var(--sv-emerald-text)" }}>{isID ? "Laba" : "Profit"}: <strong>{fmtMoney(pt.profit, currency)}</strong></div>
                                  <div className="numeric-cell sv-muted">HPP: {fmtMoney(pt.cogs, currency)}</div>
                                </>
                              ) : null}
                              <div className="sv-muted numeric-cell">{pt.orders} order | {Number(pt.units).toLocaleString("en-US")} unit</div>
                            </>
                          );
                          let cursorX = x0;
                          const bars: React.ReactNode[] = [];
                          if (showRevenue) {
                            const h = Math.max(4, ((Number.parseFloat(pt.revenue) || 0) / maxSeriesVal) * 160);
                            bars.push(<rect key="rev" className="sv-svg-bar" x={cursorX} y={200 - h} width={bw} height={h} rx="4" fill="var(--sv-accent)" />);
                            cursorX += bw + 2;
                          }
                          if (report.financial_visible && showProfit) {
                            const h = Math.max(4, (Math.max(0, Number.parseFloat(pt.profit) || 0) / maxSeriesVal) * 160);
                            bars.push(<rect key="prof" className="sv-svg-bar" x={cursorX} y={200 - h} width={bw} height={h} rx="4" fill="var(--sv-emerald)" />);
                            cursorX += bw + 2;
                          }
                          if (report.financial_visible && showCOGS) {
                            const h = Math.max(4, ((Number.parseFloat(pt.cogs) || 0) / maxSeriesVal) * 160);
                            bars.push(<rect key="cogs" className="sv-svg-bar" x={cursorX} y={200 - h} width={bw} height={h} rx="4" fill="var(--sv-amber)" />);
                          }
                          return (
                            <g key={pt.period} className="sv-svg-bar-group" style={{ cursor: "pointer" }} onMouseEnter={(e) => showTip(e, tip)} onMouseMove={(e) => showTip(e, tip)} onMouseLeave={() => setTooltip(null)}>
                              <rect x={x0 - 3} y={16} width={Math.max(20, slotW * 0.84)} height={184} fill="transparent" />
                              {bars}
                              <text x={x0 + (bw * Math.max(1, activeCount)) / 2} y="220" textAnchor="middle" fontSize="10" fill="var(--sv-text-muted)">{pt.period.slice(5)}</text>
                            </g>
                          );
                        })
                      ) : (
                        (() => {
                          const totalW = Math.max(580, report.time_series.length * 54 - 48);
                          const toPt = (val: string, idx: number) => ({
                            x: report.time_series.length === 1 ? totalW / 2 : 34 + (idx * (totalW - 24)) / (report.time_series.length - 1),
                            y: 196 - (Math.max(0, Number.parseFloat(val) || 0) / maxSeriesVal) * 160,
                          });
                          const revPts = report.time_series.map((p, i) => toPt(p.revenue, i));
                          const profPts = report.time_series.map((p, i) => toPt(p.profit, i));
                          const revLine = revPts.map((c) => `${c.x},${c.y}`).join(" ");
                          const profLine = profPts.map((c) => `${c.x},${c.y}`).join(" ");
                          const areaPath = revPts.length > 0 ? `M ${revPts[0].x} 200 L ${revPts.map((c) => `${c.x} ${c.y}`).join(" L ")} L ${revPts[revPts.length - 1].x} 200 Z` : "";
                          return (
                            <>
                              {chartMode === "area" && showRevenue ? <path d={areaPath} fill="var(--sv-accent-tint)" opacity="0.7" /> : null}
                              {showRevenue ? <polyline fill="none" stroke="var(--sv-accent)" strokeWidth="2.8" strokeLinejoin="round" points={revLine} /> : null}
                              {report.financial_visible && showProfit ? <polyline fill="none" stroke="var(--sv-emerald)" strokeWidth="2.4" strokeLinejoin="round" points={profLine} /> : null}
                              {report.time_series.map((pt, idx) => {
                                const c = revPts[idx];
                                const tip = (
                                  <>
                                    <div className="sv-mono" style={{ fontWeight: 800 }}>{pt.period}</div>
                                    <div className="numeric-cell">{isID ? "Omzet" : "Revenue"}: <strong>{fmtMoney(pt.revenue, currency)}</strong></div>
                                    {report.financial_visible ? <div className="numeric-cell" style={{ color: "var(--sv-emerald-text)" }}>{isID ? "Laba" : "Profit"}: <strong>{fmtMoney(pt.profit, currency)}</strong></div> : null}
                                  </>
                                );
                                return (
                                  <g key={pt.period} onMouseEnter={(e) => showTip(e, tip)} onMouseMove={(e) => showTip(e, tip)} onMouseLeave={() => setTooltip(null)} style={{ cursor: "pointer" }}>
                                    <circle cx={c.x} cy={c.y} r="14" fill="transparent" />
                                    <circle cx={c.x} cy={c.y} r="5" fill="var(--sv-accent)" stroke="var(--sv-surface)" strokeWidth="2" />
                                    <text x={c.x} y="220" textAnchor="middle" fontSize="10" fill="var(--sv-text-muted)">{pt.period.slice(5)}</text>
                                  </g>
                                );
                              })}
                            </>
                          );
                        })()
                      )}
                    </svg>
                  </div>
                )}
              </section>

              {/* 2. Branch Comparison + 3. Payment Donut */}
              <div className="sv-grid-2">
                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? "Perbandingan Performa Cabang & Gudang" : "Branch & Warehouse Performance"}</h2>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {report.branch_comparison.map((b) => {
                      const revNum = Number.parseFloat(b.revenue) || 0;
                      const pct = Math.max(4, Math.round(((revNum > 0 ? revNum : Number.parseFloat(b.valuation) || 0) / maxBranchVal) * 100));
                      const tip = (
                        <>
                          <strong>{b.location_code} | {b.location_name}</strong>
                          <div className="numeric-cell">{isID ? "Omzet" : "Revenue"}: <strong>{fmtMoney(b.revenue, currency)}</strong></div>
                          <div className="numeric-cell">{isID ? "Valuasi Stok" : "Valuation"}: {fmtMoney(b.valuation, currency)}</div>
                          <div className="sv-muted numeric-cell">{b.orders} order | AOV {fmtMoney(b.avg_order_value, currency)}</div>
                        </>
                      );
                      return (
                        <div key={b.location_id} className="sv-pop-bar-row" onMouseEnter={(e) => showTip(e, tip)} onMouseMove={(e) => showTip(e, tip)} onMouseLeave={() => setTooltip(null)}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 8, marginBottom: 4 }}>
                            <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.location_code} - {b.location_name}</strong>
                            <span className="numeric-cell" style={{ whiteSpace: "nowrap" }}>{revNum > 0 ? fmtMoney(b.revenue, currency) : fmtMoney(b.valuation, currency)}</span>
                          </div>
                          <div style={{ height: 10, borderRadius: 999, background: "var(--sv-subtle)", overflow: "hidden" }}>
                            <div style={{ width: `${pct}%`, height: "100%", borderRadius: 999, background: revNum > 0 ? "var(--sv-accent)" : "var(--sv-emerald)" }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? "Distribusi Metode Pembayaran" : "Payment Method Breakdown"}</h2>
                  {donutArcs.length === 0 ? (
                    <p className="sv-muted">{isID ? "Belum ada data pembayaran." : "No payment data."}</p>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 20 }}>
                      <svg width="150" height="150" viewBox="0 0 150 150" onMouseLeave={() => setTooltip(null)}>
                        <circle cx="75" cy="75" r="56" fill="none" stroke="var(--sv-subtle)" strokeWidth="20" />
                        {donutArcs.map((arc) => {
                          const tip = (
                            <>
                              <strong>{localizePaymentMethod(arc.method, locale)}</strong>
                              <div className="numeric-cell">{fmtMoney(arc.amount, currency)} ({arc.share_pct}%)</div>
                              <div className="sv-muted numeric-cell">{arc.orders} {isID ? "order" : "orders"}</div>
                            </>
                          );
                          return (
                            <circle
                              key={arc.method}
                              cx="75"
                              cy="75"
                              r="56"
                              fill="none"
                              stroke={arc.color}
                              strokeWidth="20"
                              strokeDasharray={`${arc.dash} ${arc.gap}`}
                              strokeDashoffset={-arc.offset}
                              transform="rotate(-90 75 75)"
                              style={{ cursor: "pointer", transition: "stroke-width 150ms ease" }}
                              onMouseEnter={(e) => showTip(e, tip)}
                              onMouseMove={(e) => showTip(e, tip)}
                            />
                          );
                        })}
                      </svg>
                      <div style={{ flex: "1 1 180px", display: "flex", flexDirection: "column", gap: 8 }}>
                        {donutArcs.map((arc) => (
                          <div key={arc.method} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 13 }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                              <span style={{ width: 10, height: 10, borderRadius: 3, background: arc.color }} />
                              <strong>{localizePaymentMethod(arc.method, locale)}</strong>
                            </span>
                            <span className="numeric-cell">{arc.share_pct}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* 4. Category Performance + 5. Stock Health Funnel */}
              <div className="sv-grid-2">
                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{isID ? "Valuasi vs Omzet per Kategori" : "Category Valuation vs Revenue"}</h2>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {report.category_performance.map((c) => {
                      const valPct = Math.max(3, Math.round(((Number.parseFloat(c.valuation) || 0) / maxCatVal) * 100));
                      const revPct = Math.max(3, Math.round(((Number.parseFloat(c.revenue) || 0) / maxCatVal) * 100));
                      const tip = (
                        <>
                          <strong>{localizeCategory(c.category, locale)}</strong>
                          <div className="numeric-cell">{isID ? "Valuasi" : "Valuation"}: {fmtMoney(c.valuation, currency)}</div>
                          <div className="numeric-cell">{isID ? "Omzet" : "Revenue"}: <strong>{fmtMoney(c.revenue, currency)}</strong></div>
                          {report.financial_visible ? <div className="numeric-cell" style={{ color: "var(--sv-emerald-text)" }}>{isID ? "Laba" : "Profit"}: {fmtMoney(c.profit, currency)}</div> : null}
                        </>
                      );
                      return (
                        <div key={c.category} className="sv-pop-bar-row" onMouseEnter={(e) => showTip(e, tip)} onMouseMove={(e) => showTip(e, tip)} onMouseLeave={() => setTooltip(null)}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                            <strong>{localizeCategory(c.category, locale)}</strong>
                            <span className="sv-muted numeric-cell">{c.sku_count} SKU</span>
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <div style={{ height: 6, borderRadius: 999, background: "var(--sv-subtle)", overflow: "hidden" }}>
                              <div style={{ width: `${valPct}%`, height: "100%", background: "var(--sv-accent)", borderRadius: 999 }} />
                            </div>
                            <div style={{ height: 6, borderRadius: 999, background: "var(--sv-subtle)", overflow: "hidden" }}>
                              <div style={{ width: `${revPct}%`, height: "100%", background: "var(--sv-emerald)", borderRadius: 999 }} />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <h2 style={{ fontSize: 17, fontWeight: 800 }}>{isID ? "Status Kesehatan Stok & FEFO" : "Stock Health & FEFO Funnel"}</h2>
                  <div className="sv-signal-grid">
                    {[
                      { label: isID ? "Posisi Sehat" : "Healthy Positions", val: report.stock_health_funnel.healthy, cls: "is-healthy" },
                      { label: isID ? "Stok Menipis" : "Low Stock", val: report.stock_health_funnel.low_stock, cls: "is-warning" },
                      { label: isID ? "Stok Habis" : "Out of Stock", val: report.stock_health_funnel.out_of_stock, cls: "is-critical" },
                      { label: isID ? "FEFO Kritis" : "Critical FEFO", val: report.stock_health_funnel.critical_fefo, cls: "is-critical" },
                      { label: isID ? "FEFO Peringatan" : "Near FEFO", val: report.stock_health_funnel.near_fefo, cls: "is-warning" },
                      { label: isID ? "Dalam Perjalanan" : "In Transit", val: report.stock_health_funnel.in_transit, cls: "is-info" },
                    ].map((it) => (
                      <div key={it.label} className={`sv-signal-card sv-pop-card ${it.cls}`} style={{ padding: "12px 14px" }}>
                        <span style={{ fontSize: 12 }}>{it.label}</span>
                        <strong className="numeric-cell" style={{ fontSize: 22 }}>{it.val}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* 6. Hourly Heatmap */}
              <section className="sv-panel">
                <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{isID ? "Pola Jam Ramai Transaksi (WIB)" : "Hourly Transaction Traffic (WIB)"}</h2>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gap: 6 }}>
                  {report.hourly_heatmap.map((h) => {
                    const intensity = h.orders > 0 ? Math.max(0.22, h.orders / maxHourOrders) : 0;
                    const tip = (
                      <>
                        <strong className="sv-mono">{String(h.hour).padStart(2, "0")}:00 - {String(h.hour).padStart(2, "0")}:59 WIB</strong>
                        <div className="numeric-cell">{h.orders} {isID ? "order" : "orders"} | {fmtMoney(h.revenue, currency)}</div>
                      </>
                    );
                    return (
                      <div
                        key={h.hour}
                        className="sv-pop-card"
                        onMouseEnter={(e) => showTip(e, tip)}
                        onMouseMove={(e) => showTip(e, tip)}
                        onMouseLeave={() => setTooltip(null)}
                        style={{
                          padding: "8px 4px",
                          borderRadius: 10,
                          border: "1px solid var(--sv-border)",
                          background: h.orders > 0 ? `rgba(29, 78, 216, ${intensity})` : "var(--sv-subtle)",
                          color: intensity > 0.55 ? "#FFFFFF" : "var(--sv-text-primary)",
                          textAlign: "center",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        <div className="sv-mono">{String(h.hour).padStart(2, "0")}</div>
                        <div className="numeric-cell" style={{ fontSize: 10, opacity: 0.85 }}>{h.orders}</div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Top SKUs Table + Live Activity Feed */}
              <div className="sv-grid-2">
                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{isID ? "15 SKU Terlaris" : "Top 15 Moving SKUs"}</h2>
                  <div className="sv-table-wrap">
                    <table className="sv-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>{isID ? "Produk" : "Product"}</th>
                          <th className="num">{isID ? "Terjual" : "Sold"}</th>
                          <th className="num">{isID ? "Omzet" : "Revenue"}</th>
                          {report.financial_visible ? <th className="num">Margin</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {report.top_skus.map((s) => (
                          <tr key={s.sku}>
                            <td className="sv-mono">{s.sku}</td>
                            <td>
                              <strong>{s.name}</strong>
                              <div className="sv-muted" style={{ fontSize: 11 }}>{localizeCategory(s.category, locale)}</div>
                            </td>
                            <td className="num numeric-cell">{Number(s.units_sold).toLocaleString("en-US")}</td>
                            <td className="num numeric-cell">{fmtMoney(s.revenue, currency)}</td>
                            {report.financial_visible ? <td className="num numeric-cell">{s.margin_pct}%</td> : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{isID ? "Aliran Aktivitas Kartu Stok Live" : "Live Ledger Event Stream"}</h2>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 420, overflowY: "auto" }}>
                    {report.recent_events.map((ev, i) => (
                      <div key={i} className="sv-pop-bar-row" style={{ border: "1px solid var(--sv-border)", padding: "8px 10px", margin: 0, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span className="sv-badge sv-badge-accent" style={{ fontSize: 10 }}>{localizeMovementType(ev.tx_type, locale)}</span>
                            <strong className="sv-mono" style={{ fontSize: 11.5 }}>{ev.sku}</strong>
                            <span className="sv-muted sv-mono" style={{ fontSize: 11 }}>{ev.location_code}</span>
                          </div>
                          <div className="sv-muted" style={{ fontSize: 11.5, marginTop: 2 }}>{ev.product_name} | {ev.ref_number}</div>
                        </div>
                        <strong className="numeric-cell" style={{ color: Number(ev.qty_delta) >= 0 ? "var(--sv-emerald-text)" : "var(--sv-crimson-text)", whiteSpace: "nowrap" }}>
                          {Number(ev.qty_delta) >= 0 ? `+${ev.qty_delta}` : ev.qty_delta}
                        </strong>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          <SvHoverTooltip visible={tooltip !== null} x={tooltip?.x || 0} y={tooltip?.y || 0}>
            {tooltip?.content}
          </SvHoverTooltip>
        </div>
      )}
    </AppShell>
  );
}
