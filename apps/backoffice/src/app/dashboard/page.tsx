"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvHoverTooltip } from "@/components/ui/SvHoverTooltip";
import { SvSkeletonCards, SvSkeletonTable, SvTopProgress } from "@/components/ui/SvLoading";
import { SvSelect } from "@/components/ui/SvSelect";
import {
  getDashboardSummary,
  seedDemoSimulation,
  type DashboardSummary,
  type DemoSeedResult,
} from "@/lib/api";
import { localizeCategory, localizeMovementType } from "@/lib/localize";

function fmtMoney(raw: string | number, currencyCode: string): string {
  const num = typeof raw === "number" ? raw : Number.parseFloat(raw || "0");
  if (!Number.isFinite(num)) return String(raw);
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: currencyCode === "IDR" ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currencyCode === "IDR" ? `Rp${formatted}` : `${currencyCode} ${formatted}`;
}

type TooltipContent =
  | { kind: "day"; idx: number }
  | { kind: "cat"; idx: number }
  | { kind: "loc"; idx: number }
  | { kind: "mov"; idx: number };

export default function DashboardPage() {
  const { dict, locale, session, hydrated, uxPrefs, saveUXPrefs, setTourOpen } = useAppearance();
  const isID = locale === "id";
  const token = session?.access_token;
  const currency = session?.tenant.currency_code || "IDR";

  const chartDays = uxPrefs.dashboard_config?.chart_days || 30;
  const chartType = uxPrefs.dashboard_config?.chart_type || "bar";
  const visibleWidgets = useMemo(
    () =>
      uxPrefs.dashboard_config?.visible_widgets || [
        "signals",
        "sales_trend",
        "category_valuation",
        "location_valuation",
        "movement_summary",
      ],
    [uxPrefs.dashboard_config?.visible_widgets]
  );

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [fetching, setFetching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const [hoverInfo, setHoverInfo] = useState<TooltipContent | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [seeding, setSeeding] = useState(false);
  const [seedResult, setSeedResult] = useState<DemoSeedResult | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setFetching(true);
    setErrorMsg(null);
    try {
      const res = await getDashboardSummary(token, chartDays, locale, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setSummary(res);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to load dashboard summary");
    } finally {
      if (!ctrl.signal.aborted) {
        setFetching(false);
      }
    }
  }, [token, chartDays, locale]);

  useEffect(() => {
    if (token) {
      void loadDashboard();
    }
    return () => abortRef.current?.abort();
  }, [token, loadDashboard]);

  async function handleSeedDemo() {
    if (!token) return;
    setSeeding(true);
    setSeedError(null);
    try {
      const res = await seedDemoSimulation(token, locale);
      setSeedResult(res);
      await loadDashboard();
    } catch (err) {
      setSeedError(err instanceof Error ? err.message : "Failed to load demo simulation");
    } finally {
      setSeeding(false);
    }
  }

  function updateDashConfig(patch: Partial<typeof uxPrefs.dashboard_config>) {
    void saveUXPrefs({
      ...uxPrefs,
      dashboard_config: {
        ...uxPrefs.dashboard_config,
        ...patch,
      },
    });
  }

  function toggleWidget(key: string) {
    const exists = visibleWidgets.includes(key);
    const next = exists ? visibleWidgets.filter((w) => w !== key) : [...visibleWidgets, key];
    updateDashConfig({ visible_widgets: next });
  }

  function trackCursor(e: React.MouseEvent) {
    setCursor({ x: e.clientX, y: e.clientY });
  }

  const maxSalesVal = useMemo(() => {
    if (!summary || summary.daily_sales.length === 0) return 1;
    return Math.max(1, ...summary.daily_sales.map((d) => Number.parseFloat(d.revenue) || 0));
  }, [summary]);

  const maxCatVal = useMemo(() => {
    if (!summary || summary.valuation_by_category.length === 0) return 1;
    return Math.max(1, ...summary.valuation_by_category.map((c) => Number.parseFloat(c.valuation) || 0));
  }, [summary]);

  const tooltipBody = useMemo(() => {
    if (!summary || !hoverInfo) return null;
    if (hoverInfo.kind === "day") {
      const pt = summary.daily_sales[hoverInfo.idx];
      if (!pt) return null;
      return (
        <>
          <div className="sv-mono" style={{ fontWeight: 800, marginBottom: 4 }}>{pt.date}</div>
          <div className="numeric-cell">{isID ? "Omzet:" : "Revenue:"} <strong>{fmtMoney(pt.revenue, currency)}</strong></div>
          <div className="numeric-cell" style={{ color: "var(--sv-emerald-text)" }}>
            {isID ? "Laba Kotor:" : "Gross Profit:"} <strong>{fmtMoney(pt.profit, currency)}</strong>
          </div>
          <div className="sv-muted numeric-cell" style={{ marginTop: 3 }}>
            {pt.orders} {isID ? "order POS pada tanggal ini" : "POS orders on this day"}
          </div>
        </>
      );
    }
    if (hoverInfo.kind === "cat") {
      const c = summary.valuation_by_category[hoverInfo.idx];
      if (!c) return null;
      return (
        <>
          <strong>{localizeCategory(c.category, locale)}</strong>
          <div className="numeric-cell" style={{ fontWeight: 700, marginTop: 2 }}>{fmtMoney(c.valuation, currency)}</div>
          <div className="sv-muted numeric-cell">
            {c.sku_count} SKU | {Number(c.total_qty).toLocaleString("en-US")} {isID ? "unit tersimpan" : "units stored"}
          </div>
        </>
      );
    }
    if (hoverInfo.kind === "loc") {
      const l = summary.valuation_by_location[hoverInfo.idx];
      if (!l) return null;
      return (
        <>
          <strong className="sv-mono">{l.location_code}</strong> | {l.location_name}
          <div className="numeric-cell" style={{ fontWeight: 700, marginTop: 2 }}>{fmtMoney(l.valuation, currency)}</div>
          <div className="sv-muted numeric-cell">
            {l.sku_count} {isID ? "SKU aktif di lokasi ini" : "SKUs active here"}
          </div>
        </>
      );
    }
    const m = summary.movements_by_type[hoverInfo.idx];
    if (!m) return null;
    return (
      <>
        <strong>{localizeMovementType(m.tx_type, locale)}</strong>
        <div className="sv-mono sv-muted" style={{ fontSize: 11 }}>{m.tx_type}</div>
        <div className="numeric-cell" style={{ marginTop: 3 }}>
          {m.count} {isID ? "transaksi" : "tx"} | {Number(m.total_qty_abs).toLocaleString("en-US")} {isID ? "unit" : "units"}
        </div>
      </>
    );
  }, [summary, hoverInfo, currency, isID, locale]);

  return (
    <AppShell>
      {!hydrated ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SvSkeletonCards count={3} />
          <SvSkeletonTable rows={4} cols={4} />
        </div>
      ) : !session ? (
        <section className="sv-panel sv-pop-card" style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
          <span className="sv-badge sv-badge-accent">Spatial Glass + PostgreSQL RLS</span>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>
            {isID ? "Masuk untuk Mengelola Workspace Stockvera" : "Sign In to Manage Your Stockvera Workspace"}
          </h1>
          <p className="sv-muted" style={{ margin: 0, maxWidth: 640 }}>
            {isID
              ? "Masuk dengan akun workspace atau jelajahi simulasi lengkap 3 gerai minimarket DemoMart Nusantara."
              : "Sign in with your workspace account or explore the live 3-store DemoMart Nusantara simulation."}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/login" className="sv-btn sv-btn-primary" id="cta-go-login">
              {dict.auth.signInBtn} / {dict.auth.createWorkspaceBtn}
            </Link>
            <Link href="/" className="sv-btn sv-btn-outline">
              {isID ? "Halaman Profil & Showcase" : "Product Showcase"}
            </Link>
            <Link href="/help" className="sv-btn sv-btn-outline">
              {dict.nav.help}
            </Link>
          </div>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h1 style={{ fontSize: 24, fontWeight: 800 }}>{session.tenant.name}</h1>
                <span className="sv-badge sv-badge-accent">{session.user.role_code}</span>
              </div>
              <p className="sv-muted" style={{ margin: "6px 0 0" }}>
                {dict.dashboard.title} | {session.user.full_name} (<span className="sv-mono">{session.tenant.code}</span>)
              </p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                id="btn-toggle-customize-dash"
                className={`sv-btn ${customizeOpen ? "sv-btn-primary" : "sv-btn-outline"}`}
                onClick={() => setCustomizeOpen((prev) => !prev)}
              >
                {dict.dashboard.customizeBtn}
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-outline"
                onClick={() => setTourOpen(true)}
              >
                {dict.settingsHub.replayTourBtn}
              </button>
              {session.user.role_code === "OWNER" && (
                <button
                  type="button"
                  id="btn-seed-demo-store"
                  className="sv-btn sv-btn-outline"
                  disabled={seeding}
                  onClick={() => void handleSeedDemo()}
                >
                  {seeding ? dict.demoSeed.seeding : dict.demoSeed.button}
                </button>
              )}
              {session.entitlements.pos_enabled && (
                <a
                  href={process.env.NEXT_PUBLIC_POS_URL ?? "http://127.0.0.1:3001"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sv-btn sv-btn-primary"
                  id="btn-open-pos-terminal"
                  data-tour="pos-button"
                >
                  {dict.nav.pos}
                </a>
              )}
            </div>
          </section>

          {customizeOpen ? (
            <section className="sv-panel" id="dashboard-customizer" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <strong>{isID ? "Kustomisasi Grafik & Widget Beranda" : "Customize Home Widgets & Charts"}</strong>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <div style={{ width: 140 }}>
                    <SvSelect
                      id="dash-days-select"
                      ariaLabel={dict.dashboard.periodLabel}
                      value={String(chartDays)}
                      onChange={(v) => updateDashConfig({ chart_days: Number(v) })}
                      options={[
                        { value: "7", label: isID ? "7 Hari" : "7 Days" },
                        { value: "14", label: isID ? "14 Hari" : "14 Days" },
                        { value: "30", label: isID ? "30 Hari" : "30 Days" },
                        { value: "90", label: isID ? "90 Hari" : "90 Days" },
                      ]}
                    />
                  </div>
                  <div style={{ width: 150 }}>
                    <SvSelect
                      id="dash-chart-type-select"
                      ariaLabel={dict.dashboard.chartTypeLabel}
                      value={chartType}
                      onChange={(v) => updateDashConfig({ chart_type: v as "bar" | "line" | "area" })}
                      options={[
                        { value: "bar", label: isID ? "Grafik Batang (Bar)" : "Bar Chart" },
                        { value: "line", label: isID ? "Grafik Garis (Line)" : "Line Chart" },
                        { value: "area", label: isID ? "Grafik Area" : "Area Chart" },
                      ]}
                    />
                  </div>
                </div>
              </div>
              <div className="sv-tabs">
                {[
                  { key: "signals", label: dict.dashboard.smartSignalsTitle },
                  { key: "sales_trend", label: dict.dashboard.salesTrendTitle },
                  { key: "category_valuation", label: dict.dashboard.categoryValTitle },
                  { key: "location_valuation", label: dict.dashboard.locationValTitle },
                  { key: "movement_summary", label: dict.dashboard.movementsTitle },
                ].map((w) => {
                  const on = visibleWidgets.includes(w.key);
                  return (
                    <button
                      key={w.key}
                      type="button"
                      className={`sv-chip ${on ? "is-active" : ""}`}
                      onClick={() => toggleWidget(w.key)}
                    >
                      {on ? "[ON] " : "[OFF] "}
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {seedError ? <div className="sv-error-box" role="alert">{seedError}</div> : null}
          {errorMsg ? <div className="sv-error-box" role="alert">{errorMsg}</div> : null}
          {seedResult ? (
            <section id="demo-seed-result" className="sv-panel" style={{ borderColor: "var(--sv-emerald)", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <strong>{seedResult.already_seeded ? dict.demoSeed.alreadySeeded : dict.demoSeed.success}</strong>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Link href="/wms" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", minHeight: 32, fontSize: 12 }}>WMS & FEFO</Link>
                  <Link href="/reports" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", minHeight: 32, fontSize: 12 }}>{dict.nav.reports}</Link>
                  <Link href="/settings" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", minHeight: 32, fontSize: 12 }}>{dict.nav.settings}</Link>
                </div>
              </div>
              <div className="sv-muted numeric-cell">
                {isID ? "Lokasi" : "Locations"}: {seedResult.locations_total || 7} | SKUs: {seedResult.products_created} | Staff: {seedResult.staff_created} | FEFO: {seedResult.batches_created} | POS Orders: {seedResult.orders_seeded}
              </div>
            </section>
          ) : null}

          <SvTopProgress active={fetching} label={dict.common.refreshing} />

          {!summary ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <SvSkeletonCards count={4} />
              <SvSkeletonTable rows={4} cols={4} />
            </div>
          ) : (
            <div className={fetching ? "sv-refetching" : undefined} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Smart Color-Coded Signals Strip */}
              {visibleWidgets.includes("signals") ? (
                <section className="sv-panel" data-tour="smart-signals" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <h2 style={{ fontSize: 17, fontWeight: 800 }}>{dict.dashboard.smartSignalsTitle}</h2>
                    <span className="sv-muted">{dict.dashboard.subtitle}</span>
                  </div>
                  <div className="sv-signal-grid">
                    {summary.alerts.map((al) => {
                      const cls =
                        al.severity === "CRITICAL"
                          ? "is-critical"
                          : al.severity === "WARNING"
                          ? "is-warning"
                          : al.severity === "INFO"
                          ? "is-info"
                          : "is-healthy";
                      return (
                        <Link key={al.code} href={al.href} className={`sv-signal-card sv-pop-card ${cls}`}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                            <strong style={{ fontSize: 14 }}>{isID ? al.title_id : al.title_en}</strong>
                            <span className="sv-badge sv-mono">{al.severity}</span>
                          </div>
                          <span style={{ fontSize: 13 }}>{isID ? al.detail_id : al.detail_en}</span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* KPI Summary Strip */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(235px, 1fr))", gap: 14 }}>
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? "Valuasi Persediaan (WAC)" : "Inventory Valuation (WAC)"}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 6, overflowWrap: "anywhere" }}>
                    {fmtMoney(summary.kpis.total_valuation, currency)}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>
                    {summary.kpis.total_skus} SKUs | {summary.kpis.in_transit_count} {isID ? "Dalam Perjalanan" : "In-Transit"}
                  </div>
                </article>
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? `Omzet Kotor (${summary.days}h)` : `Gross Revenue (${summary.days}d)`}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, marginTop: 6, overflowWrap: "anywhere" }}>
                    {fmtMoney(summary.kpis.revenue_period, currency)}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>
                    {summary.kpis.orders_period} {isID ? "transaksi selesai" : "completed orders"}
                  </div>
                </article>
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? `Laba Kotor (${summary.days}h)` : `Gross Profit (${summary.days}d)`}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, color: "var(--sv-emerald-text)", marginTop: 6, overflowWrap: "anywhere" }}>
                    {fmtMoney(summary.kpis.gross_profit_period, currency)}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4 }}>
                    Margin: {summary.kpis.gross_margin_pct}%
                  </div>
                </article>
                <article className="sv-panel sv-pop-card">
                  <div className="sv-muted">{isID ? "Rata-Rata Struk (AOV) & Stok" : "Avg Order Value & Stock Health"}</div>
                  <div className="numeric-cell" style={{ fontSize: "clamp(19px, 1.8vw, 24px)", fontWeight: 800, color: "var(--sv-accent)", marginTop: 6, overflowWrap: "anywhere" }}>
                    {fmtMoney(
                      summary.kpis.orders_period > 0
                        ? Number.parseFloat(summary.kpis.revenue_period || "0") / summary.kpis.orders_period
                        : 0,
                      currency
                    )}
                  </div>
                  <div className="sv-muted numeric-cell" style={{ marginTop: 4, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span>
                      {summary.kpis.critical_expiry_count} FEFO | {summary.kpis.low_stock_count} {isID ? "Menipis" : "Low"}
                    </span>
                    <Link href="/analytics" style={{ textDecoration: "underline", fontWeight: 700, color: "var(--sv-price-accent)" }}>
                      {isID ? "Analitik Live" : "Live Analytics"}
                    </Link>
                  </div>
                </article>
              </div>

              {/* Interactive Sales Trend Chart */}
              {visibleWidgets.includes("sales_trend") ? (
                <section className="sv-panel sv-chart-card" data-tour="sales-chart">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
                    <div>
                      <h2 style={{ fontSize: 17, fontWeight: 800 }}>{dict.dashboard.salesTrendTitle}</h2>
                      <p className="sv-muted" style={{ margin: "2px 0 0" }}>{dict.dashboard.hoverHint}</p>
                    </div>
                    <div className="sv-tabs">
                      {(["bar", "line", "area"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`sv-chip ${chartType === t ? "is-active" : ""}`}
                          onClick={() => updateDashConfig({ chart_type: t })}
                        >
                          {t.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  {summary.daily_sales.length === 0 ? (
                    <p className="sv-muted">{dict.dashboard.noSalesYet}</p>
                  ) : (
                    <div style={{ width: "100%", overflowX: "auto" }}>
                      <svg
                        viewBox={`0 0 ${Math.max(560, summary.daily_sales.length * 52)} 226`}
                        style={{ width: "100%", minWidth: 420, height: 226, display: "block" }}
                        role="img"
                        aria-label={dict.dashboard.salesTrendTitle}
                        onMouseLeave={() => setHoverInfo(null)}
                      >
                        <line x1="24" y1="186" x2={Math.max(540, summary.daily_sales.length * 52 - 16)} y2="186" stroke="var(--sv-border-strong)" strokeWidth="1" />
                        {chartType === "bar" ? (
                          summary.daily_sales.map((pt, idx) => {
                            const rev = Number.parseFloat(pt.revenue) || 0;
                            const prof = Math.max(0, Number.parseFloat(pt.profit) || 0);
                            const barH = Math.max(6, (rev / maxSalesVal) * 145);
                            const profH = Math.max(4, (prof / maxSalesVal) * 145);
                            const slotW = (Math.max(520, summary.daily_sales.length * 52 - 48)) / summary.daily_sales.length;
                            const x = 28 + idx * slotW + slotW * 0.14;
                            const bw = Math.min(28, slotW * 0.36);
                            const isHot = hoverInfo?.kind === "day" && hoverInfo.idx === idx;
                            return (
                              <g
                                key={pt.date}
                                onMouseEnter={(e) => {
                                  trackCursor(e);
                                  setHoverInfo({ kind: "day", idx });
                                }}
                                onMouseMove={trackCursor}
                                onMouseLeave={() => setHoverInfo(null)}
                                className={`sv-svg-bar-group ${isHot ? "is-hot" : ""}`}
                                style={{ cursor: "pointer" }}
                              >
                                <rect x={x - 4} y={14} width={bw * 2 + 11} height={172} fill={isHot ? "var(--sv-accent-tint)" : "transparent"} opacity={isHot ? 0.45 : 0} rx="7" />
                                <rect className="sv-svg-bar" x={x} y={186 - barH} width={bw} height={barH} rx="5" fill="var(--sv-accent)" />
                                <rect className="sv-svg-bar" x={x + bw + 3} y={186 - profH} width={bw} height={profH} rx="5" fill="var(--sv-emerald)" />
                                <text x={x + bw} y="206" textAnchor="middle" fontSize="10" fill="var(--sv-text-muted)">
                                  {pt.date.slice(5)}
                                </text>
                              </g>
                            );
                          })
                        ) : (
                          (() => {
                            const totalW = Math.max(520, summary.daily_sales.length * 52 - 48);
                            const coords = summary.daily_sales.map((pt, idx) => {
                              const rev = Number.parseFloat(pt.revenue) || 0;
                              const x = summary.daily_sales.length === 1 ? totalW / 2 + 24 : 36 + (idx * (totalW - 24)) / (summary.daily_sales.length - 1);
                              const y = 182 - (rev / maxSalesVal) * 145;
                              return { x, y, pt, idx };
                            });
                            const poly = coords.map((c) => `${c.x},${c.y}`).join(" ");
                            const areaPath =
                              coords.length > 0
                                ? `M ${coords[0].x} 186 L ${coords.map((c) => `${c.x} ${c.y}`).join(" L ")} L ${coords[coords.length - 1].x} 186 Z`
                                : "";
                            return (
                              <>
                                {chartType === "area" ? <path d={areaPath} fill="var(--sv-accent-tint)" opacity="0.72" /> : null}
                                <polyline fill="none" stroke="var(--sv-accent)" strokeWidth="2.8" strokeLinejoin="round" points={poly} />
                                {coords.map((c) => {
                                  const isHot = hoverInfo?.kind === "day" && hoverInfo.idx === c.idx;
                                  return (
                                    <g
                                      key={c.pt.date}
                                      onMouseEnter={(e) => {
                                        trackCursor(e);
                                        setHoverInfo({ kind: "day", idx: c.idx });
                                      }}
                                      onMouseMove={trackCursor}
                                      onMouseLeave={() => setHoverInfo(null)}
                                      style={{ cursor: "pointer" }}
                                    >
                                      <circle cx={c.x} cy={c.y} r={14} fill="transparent" />
                                      <circle cx={c.x} cy={c.y} r={isHot ? 8 : 5} fill="var(--sv-accent)" stroke="var(--sv-surface)" strokeWidth="2.5" style={{ transition: "r 140ms ease" }} />
                                      <text x={c.x} y="206" textAnchor="middle" fontSize="10" fill="var(--sv-text-muted)">
                                        {c.pt.date.slice(5)}
                                      </text>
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
              ) : null}

              <div className="sv-grid-2">
                {visibleWidgets.includes("category_valuation") ? (
                  <section className="sv-panel sv-chart-card">
                    <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.dashboard.categoryValTitle}</h2>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {summary.valuation_by_category.map((c, idx) => {
                        const val = Number.parseFloat(c.valuation) || 0;
                        const pct = Math.max(4, Math.round((val / maxCatVal) * 100));
                        return (
                          <div
                            key={c.category}
                            className="sv-pop-bar-row"
                            onMouseEnter={(e) => {
                              trackCursor(e);
                              setHoverInfo({ kind: "cat", idx });
                            }}
                            onMouseMove={trackCursor}
                            onMouseLeave={() => setHoverInfo(null)}
                            style={{ cursor: "pointer" }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                              <strong>{localizeCategory(c.category, locale)}</strong>
                              <span className="numeric-cell">{fmtMoney(c.valuation, currency)}</span>
                            </div>
                            <div style={{ height: 11, borderRadius: 999, background: "var(--sv-subtle)", overflow: "hidden" }}>
                              <div className="sv-bar-fill" style={{ width: `${pct}%`, height: "100%", borderRadius: 999, background: "var(--sv-accent)" }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {visibleWidgets.includes("location_valuation") ? (
                  <section className="sv-panel sv-chart-card">
                    <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.dashboard.locationValTitle}</h2>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {summary.valuation_by_location.map((l, idx) => (
                        <div
                          key={l.location_code}
                          className="sv-panel sv-pop-card"
                          onMouseEnter={(e) => {
                            trackCursor(e);
                            setHoverInfo({ kind: "loc", idx });
                          }}
                          onMouseMove={trackCursor}
                          onMouseLeave={() => setHoverInfo(null)}
                          style={{ padding: "10px 12px", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", gap: 10 }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <strong className="sv-mono">{l.location_code}</strong> | {l.location_name}
                            <div className="sv-muted numeric-cell">{l.sku_count} SKU</div>
                          </div>
                          <strong className="numeric-cell" style={{ color: "var(--sv-price-accent)", whiteSpace: "nowrap" }}>
                            {fmtMoney(l.valuation, currency)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>

              {visibleWidgets.includes("movement_summary") && summary.movements_by_type.length > 0 ? (
                <section className="sv-panel">
                  <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>{dict.dashboard.movementsTitle}</h2>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    {summary.movements_by_type.map((m, idx) => (
                      <Link
                        key={m.tx_type}
                        href="/inventory"
                        className="sv-badge sv-badge-accent sv-pop-card numeric-cell"
                        style={{ padding: "8px 12px" }}
                        onMouseEnter={(e) => {
                          trackCursor(e);
                          setHoverInfo({ kind: "mov", idx });
                        }}
                        onMouseMove={trackCursor}
                        onMouseLeave={() => setHoverInfo(null)}
                      >
                        <strong>{localizeMovementType(m.tx_type, locale)}</strong>: {m.count} tx ({Number(m.total_qty_abs).toLocaleString("en-US")})
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          )}

          <SvHoverTooltip visible={hoverInfo !== null && tooltipBody !== null} x={cursor.x} y={cursor.y}>
            {tooltipBody}
          </SvHoverTooltip>
        </div>
      )}
    </AppShell>
  );
}
