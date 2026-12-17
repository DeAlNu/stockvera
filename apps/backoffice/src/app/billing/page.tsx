"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import {
  changeBillingPlan,
  fetchMe,
  getBillingOverview,
  type BillingOverview,
} from "@/lib/api";

function fmtPlanPrice(raw: string, curr: "USD" | "IDR"): string {
  const val = Number.parseFloat(raw || "0");
  if (val === 0) return curr === "IDR" ? "Rp0" : "$0";
  if (curr === "IDR") return `Rp${val.toLocaleString("en-US")}/mo`;
  return `$${val.toLocaleString("en-US")}/mo`;
}

export default function BillingPage() {
  const { dict, locale, session, hydrated, setAuthenticatedSession } = useAppearance();
  const token = session?.access_token;

  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [cycle, setCycle] = useState<"MONTHLY" | "ANNUAL">("MONTHLY");
  const [currency, setCurrency] = useState<"USD" | "IDR">("IDR");
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadBilling = useCallback(async () => {
    if (!token) return;
    setErrorMsg(null);
    try {
      const ov = await getBillingOverview(token, locale);
      setOverview(ov);
      if (ov.subscription.billing_cycle === "ANNUAL" || ov.subscription.billing_cycle === "MONTHLY") {
        setCycle(ov.subscription.billing_cycle);
      }
      if (ov.subscription.currency === "USD" || ov.subscription.currency === "IDR") {
        setCurrency(ov.subscription.currency);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load billing overview");
    }
  }, [token, locale]);

  useEffect(() => {
    if (token) {
      void loadBilling();
    }
  }, [token, loadBilling]);

  async function handleSelectPlan(planCode: string) {
    if (!token) return;
    setBusyPlan(planCode);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await changeBillingPlan(
        token,
        {
          plan_code: planCode,
          billing_cycle: cycle,
          currency,
          provider: currency === "IDR" ? "XENDIT" : "STRIPE",
        },
        locale
      );
      setOverview(updated);
      setStatusMsg(`Updated subscription to ${planCode} (${cycle}, ${currency}).`);
      const freshSess = await fetchMe(token, locale);
      setAuthenticatedSession({ ...freshSess, access_token: freshSess.access_token || token });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update subscription plan");
    } finally {
      setBusyPlan(null);
    }
  }

  return (
    <AppShell>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section className="sv-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>{dict.billingPortal.title}</h1>
              <p className="sv-muted" style={{ marginTop: 6, marginBottom: 0 }}>{dict.billingPortal.subtitle}</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                id="btn-cycle-monthly"
                className={`sv-chip ${cycle === "MONTHLY" ? "is-active" : ""}`}
                onClick={() => setCycle("MONTHLY")}
              >
                {dict.billingPortal.cycleMonthly}
              </button>
              <button
                type="button"
                id="btn-cycle-annual"
                className={`sv-chip ${cycle === "ANNUAL" ? "is-active" : ""}`}
                onClick={() => setCycle("ANNUAL")}
              >
                {dict.billingPortal.cycleAnnual}
              </button>
              <button
                type="button"
                id="btn-curr-idr"
                className={`sv-chip ${currency === "IDR" ? "is-active" : ""}`}
                onClick={() => setCurrency("IDR")}
              >
                IDR (Xendit / Midtrans)
              </button>
              <button
                type="button"
                id="btn-curr-usd"
                className={`sv-chip ${currency === "USD" ? "is-active" : ""}`}
                onClick={() => setCurrency("USD")}
              >
                USD (Stripe)
              </button>
            </div>
          </div>
          {statusMsg && <div className="sv-badge sv-badge-emerald" style={{ marginTop: 12 }}>{statusMsg}</div>}
          {errorMsg && <div className="sv-error-box" style={{ marginTop: 12 }}>{errorMsg}</div>}
        </section>

        {hydrated && !session ? (
          <section className="sv-panel">
            <p className="sv-muted">{dict.auth.signInTitle}</p>
            <Link href="/login" className="sv-btn sv-btn-primary" style={{ marginTop: 10 }}>
              {dict.auth.signInBtn}
            </Link>
          </section>
        ) : overview && (
          <>
            <section className="sv-grid-2">
              <article className="sv-panel">
                <div className="sv-muted">{dict.billingPortal.currentPlan}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 22 }}>{overview.subscription.plan_code}</strong>
                  <span className="sv-badge sv-badge-emerald">{overview.subscription.status}</span>
                </div>
                <div className="sv-muted" style={{ marginTop: 8 }}>
                  {overview.subscription.billing_cycle} | {overview.subscription.currency} ({overview.subscription.provider})
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                  <span className={`sv-badge ${overview.entitlements.wms_enabled ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                    WMS: {overview.entitlements.wms_enabled ? "ON" : "OFF"}
                  </span>
                  <span className={`sv-badge ${overview.entitlements.pos_enabled ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                    POS: {overview.entitlements.pos_enabled ? "ON" : "OFF"}
                  </span>
                  <span className={`sv-badge ${overview.entitlements.public_api_enabled ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                    API: {overview.entitlements.public_api_enabled ? "ON" : "OFF"}
                  </span>
                </div>
              </article>

              <article className="sv-panel">
                <div className="sv-muted">{dict.billingPortal.quotaMeters}</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, marginTop: 10 }}>
                  <div>
                    <div className="sv-muted">SKUs</div>
                    <strong className="numeric-cell">{overview.usage.active_skus} / {overview.entitlements.max_skus.toLocaleString("en-US")}</strong>
                  </div>
                  <div>
                    <div className="sv-muted">Locations</div>
                    <strong className="numeric-cell">{overview.usage.locations} / {overview.entitlements.max_locations}</strong>
                  </div>
                  <div>
                    <div className="sv-muted">Registers</div>
                    <strong className="numeric-cell">{overview.usage.registers} / {overview.entitlements.max_registers}</strong>
                  </div>
                  <div>
                    <div className="sv-muted">Monthly Orders / API Calls</div>
                    <strong className="numeric-cell">{overview.usage.monthly_orders} tx | {overview.usage.api_calls_month} calls</strong>
                  </div>
                </div>
              </article>
            </section>

            <section className="sv-grid-3">
              {overview.plans.map((plan) => {
                const isCurrent = overview.subscription.plan_code === plan.code;
                const priceRaw =
                  currency === "IDR"
                    ? cycle === "ANNUAL"
                      ? plan.annual_monthly_idr
                      : plan.monthly_idr
                    : cycle === "ANNUAL"
                    ? plan.annual_monthly_usd
                    : plan.monthly_usd;
                return (
                  <article key={plan.code} className="sv-panel" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <strong style={{ fontSize: 16 }}>{plan.name}</strong>
                        {isCurrent && <span className="sv-badge sv-badge-accent">{dict.billingPortal.activePlanBadge}</span>}
                      </div>
                      <div className="numeric-cell" style={{ fontSize: 24, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 8 }}>
                        {fmtPlanPrice(priceRaw, currency)}
                      </div>
                      <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 13, color: "var(--sv-text-muted)", lineHeight: 1.6 }}>
                        <li>WMS: {plan.wms_enabled ? "Included" : "No"} | POS: {plan.pos_enabled ? "Included" : "No"}</li>
                        <li>Public REST API: {plan.public_api_enabled ? "Included" : "Add-on"}</li>
                        <li>Locations: {plan.max_locations} | Registers: {plan.max_registers}</li>
                        <li>SKUs: {plan.max_skus.toLocaleString("en-US")} | History: {plan.history_retention_days}d</li>
                      </ul>
                    </div>
                    <button
                      type="button"
                      id={`btn-change-plan-${plan.code}`}
                      className={`sv-btn ${isCurrent ? "sv-btn-outline" : "sv-btn-primary"}`}
                      disabled={busyPlan !== null}
                      onClick={() => void handleSelectPlan(plan.code)}
                    >
                      {busyPlan === plan.code ? "..." : dict.billingPortal.selectPlanBtn}
                    </button>
                  </article>
                );
              })}
            </section>

            <section className="sv-panel">
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>{dict.billingPortal.invoicesTitle}</h2>
              {!overview.invoices || overview.invoices.length === 0 ? (
                <p className="sv-muted">{dict.billingPortal.emptyInvoices}</p>
              ) : (
                <div className="sv-table-wrap">
                  <table className="sv-table">
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Plan</th>
                        <th>Cycle</th>
                        <th>Provider</th>
                        <th>Status</th>
                        <th className="num">Amount</th>
                        <th>Issued</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="sv-mono">{inv.invoice_number}</td>
                          <td style={{ fontWeight: 600 }}>{inv.plan_code}</td>
                          <td>{inv.billing_cycle}</td>
                          <td>{inv.provider}</td>
                          <td><span className="sv-badge sv-badge-emerald">{inv.status}</span></td>
                          <td className="num numeric-cell" style={{ fontWeight: 700 }}>
                            {inv.currency === "IDR" ? `Rp${Number.parseFloat(inv.amount).toLocaleString("en-US")}` : `${inv.currency} ${inv.amount}`}
                          </td>
                          <td className="sv-mono">{inv.issued_at.slice(0, 19).replace("T", " ")}</td>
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
