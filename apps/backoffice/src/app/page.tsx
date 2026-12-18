"use client";

import Link from "next/link";
import React, { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { seedDemoSimulation, type DemoSeedResult } from "@/lib/api";

export default function DashboardPage() {
  const { dict, locale, session, hydrated, appearance } = useAppearance();
  const isID = locale === "id";
  const [seeding, setSeeding] = useState(false);
  const [seedResult, setSeedResult] = useState<DemoSeedResult | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);

  async function handleSeedDemo() {
    if (!session?.access_token) return;
    setSeeding(true);
    setSeedError(null);
    try {
      const res = await seedDemoSimulation(session.access_token, locale);
      setSeedResult(res);
    } catch (err) {
      setSeedError(err instanceof Error ? err.message : "Failed to load demo simulation");
    } finally {
      setSeeding(false);
    }
  }

  return (
    <AppShell>
      {!hydrated ? (
        <div className="sv-panel">
          <p className="sv-muted">{isID ? "Memuat sesi workspace..." : "Loading workspace session..."}</p>
        </div>
      ) : !session ? (
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
          <span className="sv-badge sv-badge-accent">Spatial Glass + PostgreSQL RLS</span>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>
            {isID ? "Masuk untuk Mengelola Workspace Stockvera" : "Sign In to Manage Your Stockvera Workspace"}
          </h1>
          <p className="sv-muted" style={{ margin: 0, maxWidth: 640 }}>
            {isID
              ? "Daftar workspace baru (otomatis mendapat Trial 14 Hari Unified Business WMS + POS) atau masuk dengan akun tenant yang sudah terdaftar."
              : "Register a new workspace (automatic 14-day Unified Business WMS + POS trial) or sign in with an existing tenant account."}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/login" className="sv-btn sv-btn-primary" id="cta-go-login">
              {dict.auth.signInBtn} / {dict.auth.createWorkspaceBtn}
            </Link>
            <Link href="/settings/appearance" className="sv-btn sv-btn-outline">
              {dict.nav.appearance}
            </Link>
          </div>
        </section>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h1 style={{ fontSize: 24, fontWeight: 800 }}>{session.tenant.name}</h1>
                <span className="sv-badge sv-badge-emerald" id="badge-plan-code">{session.entitlements.plan_code}</span>
                <span className="sv-badge sv-badge-accent">{session.user.role_code}</span>
              </div>
              <p className="sv-muted" style={{ margin: "6px 0 0" }}>
                {session.user.full_name} ({session.user.email}) | Workspace <span className="sv-mono">{session.tenant.code}</span>
              </p>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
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
                  className="sv-btn sv-btn-outline"
                  id="btn-open-pos-terminal"
                >
                  {dict.nav.pos}
                </a>
              )}
              <Link href="/settings/appearance" className="sv-btn sv-btn-primary" id="btn-open-appearance">
                {dict.nav.appearance}
              </Link>
            </div>
          </section>

          {seedError ? <div className="sv-error-box" role="alert">{seedError}</div> : null}
          {seedResult ? (
            <section
              id="demo-seed-result"
              className="sv-panel"
              style={{ borderColor: "var(--sv-emerald)", display: "flex", flexDirection: "column", gap: 10 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <strong>{seedResult.already_seeded ? dict.demoSeed.alreadySeeded : dict.demoSeed.success}</strong>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Link href="/wms" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>WMS & FEFO</Link>
                  <Link href="/team" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>Team</Link>
                  <Link href="/reports" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>Reports</Link>
                  <Link href="/settings/integrations" className="sv-btn sv-btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>Marketplaces</Link>
                </div>
              </div>
              <div className="sv-muted numeric-cell">
                SKUs: {seedResult.products_created} | Staff: {seedResult.staff_created} | FEFO Batches: {seedResult.batches_created} | POS Orders: {seedResult.orders_seeded} | Marketplaces Synced: {seedResult.channels_synced}
              </div>
            </section>
          ) : null}

          <div className="sv-grid-3">
            <article className="sv-panel">
              <div className="sv-muted">{isID ? "Modul Aktif (Entitlements)" : "Active Modules (Entitlements)"}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                <span className={`sv-badge ${session.entitlements.wms_enabled ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                  WMS: {session.entitlements.wms_enabled ? "ENABLED" : "LOCKED"}
                </span>
                <span className={`sv-badge ${session.entitlements.pos_enabled ? "sv-badge-emerald" : "sv-badge-crimson"}`}>
                  POS: {session.entitlements.pos_enabled ? "ENABLED" : "LOCKED"}
                </span>
                <span className={`sv-badge ${session.entitlements.public_api_enabled ? "sv-badge-accent" : "sv-badge-crimson"}`}>
                  API: {session.entitlements.public_api_enabled ? "ENABLED" : "LOCKED"}
                </span>
              </div>
            </article>

            <article className="sv-panel">
              <div className="sv-muted">{isID ? "Kuota Kapasitas Tenant" : "Workspace Quota Caps"}</div>
              <div className="numeric-cell" style={{ fontSize: 22, fontWeight: 800, marginTop: 8 }}>
                {session.entitlements.max_skus.toLocaleString("en-US")} SKUs
              </div>
              <div className="sv-muted" style={{ marginTop: 4 }}>
                {session.entitlements.max_locations} {isID ? "Lokasi" : "Locations"} | {session.entitlements.max_registers} {isID ? "Kasir" : "Registers"} |{" "}
                {session.entitlements.history_retention_days}d {isID ? "Riwayat" : "History"}
              </div>
            </article>

            <article className="sv-panel">
              <div className="sv-muted">{isID ? "Konfigurasi Spatial Glass Aktif" : "Active Spatial Glass Profile"}</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 8, textTransform: "capitalize" }}>
                {appearance.theme_preset} | {appearance.font_family}
              </div>
              <div className="sv-muted" style={{ marginTop: 4 }}>
                Shell: {appearance.nav_shell} | Glass: {appearance.glass_intensity} | POS: {appearance.pos_view_mode}
              </div>
            </article>
          </div>
        </div>
      )}
    </AppShell>
  );
}
