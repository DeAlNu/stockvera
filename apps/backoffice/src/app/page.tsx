"use client";

import type { ThemePreset } from "@stockvera/design-tokens/wcag-guardrail";
import Link from "next/link";
import React, { useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";
import { SvScrollHelper } from "@/components/ui/SvScrollHelper";
import { WinterSnowfall } from "@/components/WinterSnowfall";

type StageTab = "flow" | "ledger" | "pos";

const THEME_SWATCHES: Array<{ key: ThemePreset; label: string; color: string }> = [
  { key: "pearl", label: "Pearl", color: "#E6ECF5" },
  { key: "ceramic", label: "Ceramic", color: "#EFEAE0" },
  { key: "arctic", label: "Arctic", color: "#E2EEEF" },
  { key: "smoked", label: "Smoked", color: "#0B101B" },
  { key: "winter", label: "Winter", color: "#DCEBFA" },
];

const STACK_SPECS = [
  {
    name: "Go 1.24 Modular Monolith",
    detailID: "Satu binary API dan worker latar belakang yang memisahkan domain WMS, POS, Inventory Ledger, Audit, dan Analitik tanpa overhead microservice.",
    detailEN: "Single Go API binary plus background worker cleanly isolating WMS, POS, Inventory Ledger, Audit, and Analytics domains.",
  },
  {
    name: "PostgreSQL 17 FORCE RLS",
    detailID: "Isolasi multi-tenant dikunci langsung di level baris database menggunakan role non-superuser stockvera_app dan transaksi WithTenantTx.",
    detailEN: "Row-Level Security enforced directly in PostgreSQL using a non-superuser role inside scoped WithTenantTx transactions.",
  },
  {
    name: "Immutable Stock Ledger & Exact Decimal",
    detailID: "Trigger database menolak UPDATE dan DELETE pada stock_ledger. Seluruh nilai uang dan kuantitas menggunakan shopspring/decimal tanpa float.",
    detailEN: "Database triggers block UPDATE and DELETE on stock_ledger. All money and stock math uses exact shopspring/decimal arithmetic.",
  },
  {
    name: "Redis 7 Rate Limiting & Auth Hardening",
    detailID: "Brute-force lockout 5 gagal (15 menit), token-reuse detection, Argon2id timing-safe hash, serta header HSTS/COOP/CORP/CSP.",
    detailEN: "Redis-backed brute-force lockout (5 attempts / 15m), refresh token reuse detection, Argon2id hashing, and hardened HTTP headers.",
  },
  {
    name: "Next.js 15 PWA & Dexie IndexedDB",
    detailID: "Portal ganda terpisah peran: Backoffice WMS & Analitik Live, serta Kasir POS Offline-First dengan sinkronisasi antrean otomatis UUIDv7.",
    detailEN: "Role-optimized dual portals: Backoffice WMS & Live Analytics alongside an Offline-First POS PWA with idempotent UUIDv7 queue sync.",
  },
  {
    name: "PMK 131/2024 PPN & Spatial Glass UI",
    detailID: "Dukungan PPN Nilai Lain (12% x 11/12 = 11% efektif), ekspor Excel .xlsx asli tanpa dependensi, serta 12 template kaca berpagar WCAG AA/AAA.",
    detailEN: "Indonesian PMK 131/2024 VAT (11% effective), zero-dependency native .xlsx exports, and 12 WCAG-guardrailed Spatial Glass presets.",
  },
];

export default function LandingShowcasePage() {
  const { locale, toggleLocale, appearance, applyAppearanceLocal, session } = useAppearance();
  const isID = locale === "id";
  const [stageTab, setStageTab] = useState<StageTab>("flow");
  const snowActive = appearance.theme_preset === "winter" && appearance.glass_custom_config?.snow_enabled !== false;
  const posUrl = process.env.NEXT_PUBLIC_POS_URL ?? "/pos";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Stockvera",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: "https://stockvera.dealnu.web.id",
    description:
      "Composable Multi-Tenant WMS and Offline-First POS engineering portfolio built with Go 1.24, PostgreSQL 17 FORCE RLS, Redis 7, and Next.js 15.",
    author: { "@type": "Person", url: "https://dealnu.web.id" },
  };

  return (
    <div className="sv-landing-root">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <WinterSnowfall enabled={snowActive} />

      <header className="sv-landing-header">
        <div className="sv-landing-header-inner">
          <Link href="/" className="sv-brand">
            <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="32" height="32" rx="8" fill="var(--sv-accent-tint)" stroke="var(--sv-accent)" strokeWidth="2" />
              <rect x="9" y="8" width="18" height="6" rx="2" fill="var(--sv-accent)" />
              <rect x="9" y="16" width="8" height="11" rx="2" fill="var(--sv-accent-strong)" />
              <rect x="19" y="16" width="8" height="11" rx="2" fill="var(--sv-emerald)" />
            </svg>
            <div>
              <div className="sv-brand-title">Stockvera</div>
              <div className="sv-brand-sub">{isID ? "Portofolio Arsitektur WMS & POS" : "WMS & POS Engineering Portfolio"}</div>
            </div>
          </Link>

          <nav className="sv-landing-nav" aria-label="Showcase navigation">
            <a href="#architecture">{isID ? "Arsitektur" : "Architecture"}</a>
            <a href="#dual-portal">{isID ? "Dual Portal" : "Dual Portals"}</a>
            <a href="#stack">{isID ? "Teknologi" : "Tech Stack"}</a>
            <a href="#demo-sandbox">{isID ? "Simulasi" : "Live Demo"}</a>
          </nav>

          <div className="sv-landing-actions">
            <div className="sv-theme-dot-row" role="group" aria-label={isID ? "Pilih tema pratinjau" : "Preview theme"}>
              {THEME_SWATCHES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  title={t.label}
                  aria-label={`Theme ${t.label}`}
                  className={`sv-theme-dot ${appearance.theme_preset === t.key ? "is-active" : ""}`}
                  style={{ background: t.color }}
                  onClick={() => applyAppearanceLocal({ ...appearance, theme_preset: t.key })}
                />
              ))}
            </div>
            <button type="button" className="sv-btn sv-btn-subtle" style={{ minHeight: 36, padding: "6px 11px", fontSize: 12 }} onClick={toggleLocale}>
              {locale.toUpperCase()} | {locale === "en" ? "ID" : "EN"}
            </button>
            <Link href={session ? "/dashboard" : "/login"} className="sv-btn sv-btn-primary" id="landing-cta-primary" style={{ minHeight: 36, padding: "6px 14px" }}>
              {session ? (isID ? "Buka Workspace" : "Open Workspace") : (isID ? "Masuk / Coba Demo" : "Explore Live Demo")}
            </Link>
          </div>
        </div>
      </header>

      <main className="sv-landing-main">
        {/* Asymmetric Hero Showcase */}
        <section className="sv-landing-hero">
          <div className="sv-landing-hero-copy">
            <h1 className="sv-landing-h1">
              {isID
                ? "Setiap unit dari gudang ke kasir tercatat dalam satu buku besar yang sinkron."
                : "Every unit from warehouse to checkout, accounted for on one synced ledger."}
            </h1>
            <p className="sv-landing-lead">
              {isID
                ? "Stockvera adalah proyek portofolio rekayasa sistem yang menggabungkan Manajemen Gudang (WMS), Analitik Operasional Real-Time, dan Kasir POS Offline-First di atas Go 1.24, PostgreSQL 17 Row-Level Security, serta antarmuka Spatial Glass."
                : "Stockvera is an engineering portfolio system unifying Warehouse Management (WMS), real-time operational analytics, and an Offline-First POS cashier on Go 1.24, PostgreSQL 17 Row-Level Security, and Spatial Glass UI."}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <Link href={session ? "/dashboard" : "/login?demo=owner"} className="sv-btn sv-btn-primary" id="hero-try-demo" style={{ minHeight: 46, padding: "10px 20px", fontSize: 14 }}>
                {session ? (isID ? "Masuk ke Dasbor" : "Go to Dashboard") : (isID ? "Jelajahi Simulasi 3 Gerai" : "Launch 3-Store Demo")}
              </Link>
              <a href={posUrl} className="sv-btn sv-btn-outline" style={{ minHeight: 46, padding: "10px 20px", fontSize: 14 }}>
                {isID ? "Buka Terminal Kasir POS" : "Open POS Terminal"}
              </a>
              <Link href="/help" className="sv-btn sv-btn-subtle" style={{ minHeight: 46, padding: "10px 18px", fontSize: 14 }}>
                {isID ? "Dokumentasi Sistem" : "System Docs"}
              </Link>
            </div>
            <div className="sv-landing-facts">
              <span>{isID ? "7 Lokasi Simulasi" : "7 Demo Locations"}</span>
              <span>{isID ? "40 SKU Multi-Satuan" : "40 Multi-UoM SKUs"}</span>
              <span>{isID ? "Dwibahasa EN + ID" : "Bilingual EN + ID"}</span>
              <span>{isID ? "Tanpa Biaya / Murni Portofolio" : "Pure Portfolio Build"}</span>
            </div>
          </div>

          {/* Interactive Live Architecture Stage */}
          <div className="sv-stage-card">
            <div className="sv-stage-tabs" role="tablist" aria-label={isID ? "Tinjauan arsitektur interaktif" : "Interactive architecture view"}>
              <button type="button" role="tab" aria-selected={stageTab === "flow"} className={`sv-chip ${stageTab === "flow" ? "is-active" : ""}`} onClick={() => setStageTab("flow")}>
                {isID ? "Alur 3 Gerai" : "3-Store Flow"}
              </button>
              <button type="button" role="tab" aria-selected={stageTab === "ledger"} className={`sv-chip ${stageTab === "ledger" ? "is-active" : ""}`} onClick={() => setStageTab("ledger")}>
                {isID ? "Kartu Stok & WAC" : "Ledger & WAC"}
              </button>
              <button type="button" role="tab" aria-selected={stageTab === "pos"} className={`sv-chip ${stageTab === "pos" ? "is-active" : ""}`} onClick={() => setStageTab("pos")}>
                {isID ? "POS Offline Sync" : "POS Offline Sync"}
              </button>
            </div>

            {stageTab === "flow" ? (
              <div className="sv-stage-body">
                <div className="sv-stage-node is-primary">
                  <strong>DC Jabodetabek (WH-01)</strong>
                  <span>{isID ? "Pusat distribusi, PO supplier, GRN + ongkos angkut, dan batch FEFO." : "Central hub, supplier POs, GRN landed cost, and FEFO batches."}</span>
                </div>
                <div className="sv-stage-branch-grid">
                  <div className="sv-stage-node">
                    <strong>Gerai Sudirman</strong>
                    <span>{isID ? "Rak Display (ST-01) + Gudang (ST-01-GD)" : "Display Shelf + Backroom"}</span>
                  </div>
                  <div className="sv-stage-node">
                    <strong>Gerai Kemang</strong>
                    <span>{isID ? "Rak Display (ST-02) + Gudang (ST-02-GD)" : "Display Shelf + Backroom"}</span>
                  </div>
                  <div className="sv-stage-node">
                    <strong>Gerai Bintaro</strong>
                    <span>{isID ? "Rak Display (ST-03) + Gudang (ST-03-GD)" : "Display Shelf + Backroom"}</span>
                  </div>
                </div>
                <div className="sv-stage-foot">
                  <span className="sv-badge sv-badge-accent">{isID ? "Status Mutasi: IN_TRANSIT" : "Transfer Status: IN_TRANSIT"}</span>
                  <span className="sv-muted">{isID ? "Stok tidak ganda saat barang dalam perjalanan." : "Zero double-counting while shipments move."}</span>
                </div>
              </div>
            ) : stageTab === "ledger" ? (
              <div className="sv-stage-body">
                <div className="sv-stage-code">
                  <div><span className="sv-badge sv-badge-emerald">GRN_IN</span> +120 PCS @ Rp2,725 -&gt; Moving WAC Rp2,725.00</div>
                  <div><span className="sv-badge sv-badge-accent">TRANSFER_OUT</span> -24 PCS WH-01 -&gt; ST-01 (IN_TRANSIT)</div>
                  <div><span className="sv-badge sv-badge-accent">TRANSFER_IN</span> +24 PCS ST-01 (Verified)</div>
                  <div><span className="sv-badge sv-badge-crimson">POS_SALE</span> -3 PCS | COGS locked @ Rp2,725.00</div>
                </div>
                <p className="sv-muted" style={{ margin: 0, fontSize: 13 }}>
                  {isID
                    ? "Trigger PostgreSQL menolak setiap perintah UPDATE atau DELETE pada tabel stock_ledger, memastikan histori audit dan perhitungan laba kotor selalu akurat."
                    : "PostgreSQL triggers reject UPDATE and DELETE on stock_ledger so audit history and gross profit math stay verifiable."}
                </p>
              </div>
            ) : (
              <div className="sv-stage-body">
                <div className="sv-stage-node is-primary">
                  <strong>{isID ? "Deteksi Koneksi Otomatis (15 detik)" : "Automatic Connectivity Probe (15s)"}</strong>
                  <span>{isID ? "Listener navigator.onLine + probe /healthz API tanpa tombol toggle manual." : "Browser network listeners plus live /healthz checks with zero manual toggles."}</span>
                </div>
                <div className="sv-stage-code">
                  <div>1. {isID ? "Katalog & harga di-cache ke Dexie IndexedDB" : "Catalog & prices cached locally in Dexie IndexedDB"}</div>
                  <div>2. {isID ? "Struk offline antre dengan kunci unik UUIDv7" : "Offline receipts queue with idempotent UUIDv7 keys"}</div>
                  <div>3. {isID ? "Saat online, antrean push otomatis tanpa duplikat" : "On reconnect, queue pushes automatically with zero duplicates"}</div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Dual-Portal Architecture */}
        <section id="dual-portal" className="sv-landing-section">
          <div className="sv-landing-sec-head">
            <h2>{isID ? "Dua portal khusus di atas satu inti data terpadu" : "Two role-focused portals backed by one shared core"}</h2>
            <p className="sv-muted">
              {isID
                ? "Manajer gudang, analis, dan kasir bekerja di antarmuka yang dirancang sesuai ritme tugas masing-masing tanpa memisahkan database."
                : "Warehouse staff, analysts, and cashiers each get a dedicated interface tuned for their workflow while reading the exact same ledger."}
            </p>
          </div>
          <div className="sv-grid-2">
            <article className="sv-panel sv-pop-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong style={{ fontSize: 18 }}>{isID ? "Backoffice WMS & Analitik Live" : "Backoffice WMS & Live Analytics"}</strong>
              <p className="sv-muted" style={{ margin: 0, lineHeight: 1.55 }}>
                {isID
                  ? "Pusat kendali untuk katalog multi-satuan, PO dan GRN landed cost, batch FEFO, Blind Opname, rekap PPN PMK 131/2024, log aktivitas staf khusus Owner, serta pusat analitik real-time."
                  : "Control plane for multi-UoM catalogs, landed-cost PO/GRN, FEFO batches, Blind Opname, PMK 131/2024 VAT recaps, owner-only audit logs, and live analytics."}
              </p>
              <div style={{ marginTop: "auto", paddingTop: 6 }}>
                <Link href="/dashboard" className="sv-btn sv-btn-outline" style={{ minHeight: 36, padding: "6px 14px" }}>
                  {isID ? "Buka Backoffice" : "Open Backoffice"}
                </Link>
              </div>
            </article>
            <article className="sv-panel sv-pop-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong style={{ fontSize: 18 }}>{isID ? "Terminal Kasir POS Offline-First" : "Offline-First POS Cashier PWA"}</strong>
              <p className="sv-muted" style={{ margin: 0, lineHeight: 1.55 }}>
                {isID
                  ? "Antarmuka kasir cepat dengan 4 pilihan tata letak produk, pintasan keyboard (F1/F4/F8/F9), shift hitung buta, pembayaran tunai/QRIS/EDC, dan navigasi kembali langsung ke Backoffice."
                  : "Fast cashier terminal featuring 4 switchable product layouts, keyboard shortcuts (F1/F4/F8/F9), blind close shifts, cash/QRIS/EDC payments, and direct Backoffice return."}
              </p>
              <div style={{ marginTop: "auto", paddingTop: 6 }}>
                <a href={posUrl} className="sv-btn sv-btn-outline" style={{ minHeight: 36, padding: "6px 14px" }}>
                  {isID ? "Buka Terminal POS" : "Open POS Terminal"}
                </a>
              </div>
            </article>
          </div>
        </section>

        {/* Engineering Stack Profile */}
        <section id="stack" className="sv-landing-section">
          <div className="sv-landing-sec-head">
            <h2>{isID ? "Fondasi teknis dan pengamanan sistem" : "Technical foundation and security controls"}</h2>
            <p className="sv-muted">
              {isID
                ? "Setiap pilihan arsitektur dibuat untuk menjaga konsistensi stok, isolasi data antar-tenant, serta kenyamanan operasional harian."
                : "Every architectural decision prioritizes stock accuracy, strict tenant isolation, and calm shift-long ergonomics."}
            </p>
          </div>
          <div className="sv-grid-3">
            {STACK_SPECS.map((sp) => (
              <article key={sp.name} className="sv-panel sv-pop-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <strong style={{ fontSize: 15.5 }}>{sp.name}</strong>
                <p className="sv-muted" style={{ margin: 0, lineHeight: 1.55 }}>
                  {isID ? sp.detailID : sp.detailEN}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* 3-Store Portfolio Demo Launchpad */}
        <section id="demo-sandbox" className="sv-panel sv-landing-cta-band">
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 640 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800 }}>
              {isID ? "Coba simulasi langsung DemoMart Nusantara" : "Explore the live DemoMart Nusantara sandbox"}
            </h2>
            <p className="sv-muted" style={{ margin: 0, lineHeight: 1.55 }}>
              {isID
                ? "Workspace simulasi berisi 1 DC Pusat dan 3 cabang minimarket (Sudirman, Kemang, Bintaro) lengkap dengan 40 SKU, transaksi 21 hari, batch FEFO, serta mutasi dalam perjalanan. Pilih peran untuk masuk dengan satu klik."
                : "Pre-seeded with 1 central DC and 3 minimarket branches (Sudirman, Kemang, Bintaro), 40 SKUs, 21 days of POS orders, FEFO lots, and in-transit transfers. Pick a role to sign in."}
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Link href="/login?demo=owner" className="sv-btn sv-btn-primary">
              {isID ? "Masuk sebagai Owner" : "Sign In as Owner"}
            </Link>
            <Link href="/login?demo=manager" className="sv-btn sv-btn-outline">Manager</Link>
            <Link href="/login?demo=warehouse" className="sv-btn sv-btn-outline">{isID ? "Gudang" : "Warehouse"}</Link>
            <Link href="/login?demo=accountant" className="sv-btn sv-btn-outline">{isID ? "Akuntan" : "Accountant"}</Link>
            <a href={posUrl} className="sv-btn sv-btn-subtle">{isID ? "Kasir (POS)" : "POS Cashier"}</a>
          </div>
        </section>
      </main>

      <footer className="sv-landing-footer">
        <div className="sv-landing-footer-inner">
          <span className="sv-muted">
            <strong>Stockvera</strong> | {isID ? "Proyek Portofolio WMS & POS Offline-First (Dwibahasa EN + ID)" : "Composable WMS & Offline-First POS Engineering Portfolio"}
          </span>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
            <Link href="/dashboard">{isID ? "Dasbor" : "Dashboard"}</Link>
            <Link href="/analytics">{isID ? "Analitik Live" : "Live Analytics"}</Link>
            <Link href="/help">{isID ? "Panduan" : "Guide"}</Link>
            <Link href="/login">{isID ? "Masuk" : "Sign In"}</Link>
          </div>
        </div>
      </footer>

      <SvScrollHelper locale={locale} />
    </div>
  );
}
