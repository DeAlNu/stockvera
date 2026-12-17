"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  downloadCoretaxCSV,
  getCoretaxPPNRecap,
  getMarginABCReport,
  type CoretaxRecapReport,
  type MarginABCReport,
} from "@/lib/api";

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
  const token = session?.access_token;
  const currency = session?.tenant.currency_code || "IDR";
  const initial = defaultDates();

  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [marginReport, setMarginReport] = useState<MarginABCReport | null>(null);
  const [coretaxReport, setCoretaxReport] = useState<CoretaxRecapReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [mRes, cRes] = await Promise.all([
        getMarginABCReport(token, fromDate, toDate, locale),
        getCoretaxPPNRecap(token, fromDate, toDate, locale),
      ]);
      setMarginReport(mRes);
      setCoretaxReport(cRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load financial reports");
    } finally {
      setLoading(false);
    }
  }, [token, fromDate, toDate, locale]);

  useEffect(() => {
    if (token) {
      void loadReports();
    }
  }, [token, loadReports]);

  async function handleExportCSV() {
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
              <input
                type="date"
                className="sv-input"
                style={{ width: 155 }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
              <input
                type="date"
                className="sv-input"
                style={{ width: 155 }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
              <button type="button" className="sv-btn sv-btn-outline" id="btn-apply-report-dates" onClick={() => void loadReports()} disabled={loading}>
                {dict.reports.applyFilter}
              </button>
              <button type="button" className="sv-btn sv-btn-primary" id="btn-export-coretax" onClick={() => void handleExportCSV()} disabled={!session}>
                {dict.reports.downloadCsv}
              </button>
            </div>
          </div>
          {errorMsg && <div className="sv-error-box" style={{ marginTop: 12 }}>{errorMsg}</div>}
        </section>

        {hydrated && !session ? (
          <section className="sv-panel">
            <p className="sv-muted">{dict.auth.signInTitle}</p>
            <Link href="/login" className="sv-btn sv-btn-primary" style={{ marginTop: 10 }}>
              {dict.auth.signInBtn}
            </Link>
          </section>
        ) : (
          <>
            <section className="sv-grid-3">
              <article className="sv-panel">
                <div className="sv-muted">{dict.reports.grossRevenue}</div>
                <div className="numeric-cell" style={{ fontSize: 24, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 6 }}>
                  {fmtMoney(marginReport?.summary.gross_revenue || "0", currency)}
                </div>
                <div className="sv-muted" style={{ marginTop: 4 }}>
                  Orders: {marginReport?.summary.order_count ?? 0} | {dict.reports.taxCollected}: {fmtMoney(marginReport?.summary.total_tax_collected || "0", currency)}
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

            <section className="sv-panel">
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>{dict.reports.abcTitle}</h2>
              {!marginReport?.items || marginReport.items.length === 0 ? (
                <p className="sv-muted">{dict.reports.emptyRows}</p>
              ) : (
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Product</th>
                        <th>Category</th>
                        <th className="num">Qty Sold</th>
                        <th className="num">Net Revenue</th>
                        <th className="num">COGS (WAC)</th>
                        <th className="num">Gross Profit</th>
                        <th className="num">Share %</th>
                        <th className="num">Cumul %</th>
                        <th>ABC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {marginReport.items.map((item) => (
                        <tr key={item.product_id}>
                          <td className="sv-mono">{item.sku}</td>
                          <td style={{ fontWeight: 600 }}>{item.name}</td>
                          <td>{item.category_name}</td>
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
                        <th>Code</th>
                        <th>Tax Profile</th>
                        <th className="num">Effective Rate</th>
                        <th className="num">Invoices</th>
                        <th className="num">DPP (100%)</th>
                        <th className="num">DPP Nilai Lain (11/12)</th>
                        <th className="num">PPN Tax</th>
                        <th className="num">Gross Total</th>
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
          </>
        )}
      </div>
    </AppShell>
  );
}
