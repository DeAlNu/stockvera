"use client";

import Link from "next/link";
import React, { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";

interface HelpSection {
  id: string;
  titleEN: string;
  titleID: string;
  bodyEN: string[];
  bodyID: string[];
}

const HELP_SECTIONS: HelpSection[] = [
  {
    id: "architecture",
    titleEN: "1. How Stockvera Works Behind the Scenes (Unified Ledger & RLS)",
    titleID: "1. Cara Kerja di Balik Layar (Unified Ledger & PostgreSQL RLS)",
    bodyEN: [
      "Stockvera runs Backoffice, Warehouse Management (WMS), and POS on one PostgreSQL 17 database with an append-only stock_ledger.",
      "Stock balances never mutate directly via manual overrides: every Purchase Order GRN, Stock Transfer, Blind Opname, FEFO batch write-off, or POS sale posts an immutable delta event with deterministic row locking.",
      "Tenant isolation is enforced inside the database via Row-Level Security (FORCE ROW LEVEL SECURITY), guaranteeing zero cross-tenant data leakage even across shared SaaS deployments.",
    ],
    bodyID: [
      "Stockvera menyatukan Backoffice, Gudang (WMS), dan Kasir (POS) di atas satu database PostgreSQL 17 dengan tabel stock_ledger bersifat append-only (hanya tambah).",
      "Saldo stok tidak pernah diubah sembarangan: setiap Penerimaan Barang (GRN), Mutasi Cabang, Blind Opname, keluaran batch FEFO, hingga penjualan kasir POS mencatat jurnal mutasi permanen dengan penguncian baris deterministik.",
      "Isolasi antar-perusahaan dikunci langsung di level PostgreSQL melalui Row-Level Security (FORCE ROW LEVEL SECURITY) sehingga data toko Anda terisolasi penuh.",
    ],
  },
  {
    id: "wac-fefo",
    titleEN: "2. Moving Weighted Average Cost (WAC) & FEFO Expiry Queue",
    titleID: "2. Moving Weighted Average Cost (WAC) & Antrian Kedaluwarsa FEFO",
    bodyEN: [
      "Every stock intake (GRN or manual receipt) updates Moving WAC using exact decimal arithmetic (no floating-point rounding drift).",
      "Goods with expiry dates are tracked in inventory_batches and consumed earliest-expiry-first (FEFO). Alerts classify lots into CRITICAL (<= 7d by default) and WARNING (<= 30d by default), customizable in Settings.",
    ],
    bodyID: [
      "Setiap penerimaan stok beserta ongkos angkut (Landed Cost) langsung menghitung ulang HPP rata-rata bergerak (Moving WAC) memakai aritmetika desimal eksak tanpa pembulatan float.",
      "Barang berkedaluwarsa dipantau di inventory_batches menggunakan antrian FEFO (kedaluwarsa paling dekat keluar duluan), lengkap dengan sinyal merah kritis dan kuning peringatan yang bisa diubah di Pengaturan.",
    ],
  },
  {
    id: "tax",
    titleEN: "3. PMK 131/2024 Indonesian VAT (PPN) & Coretax Recap",
    titleID: "3. Kepatuhan Pajak PPN PMK 131/2024 & Rekap Coretax",
    bodyEN: [
      "Tax profiles support Non-PKP / Exempt (0%), General Retail PPN (12% statutory x 11/12 DPP Nilai Lain = 11% effective), and Luxury Goods PPnBM (12%).",
      "The Reports portal summarizes daily/monthly sales, gross profit, Pareto ABC item rankings, and exports ready-to-import CSV and Excel (.xlsx) files.",
    ],
    bodyID: [
      "Profil pajak mendukung kategori Bebas PPN / Non-PKP (0%), Retail Umum PMK 131/2024 (tarif 12% x DPP Nilai Lain 11/12 = efektif 11%), dan Barang Mewah (12%).",
      "Menu Laporan menyajikan laba kotor, klasifikasi Pareto ABC, rekap faktur Coretax, serta ekspor instan ke CSV maupun Microsoft Excel (.xlsx).",
    ],
  },
  {
    id: "pos-offline",
    titleEN: "4. Automatic Online/Offline POS Sync & Supervisor PIN",
    titleID: "4. Kasir POS Deteksi Koneksi Otomatis & PIN Supervisor",
    bodyEN: [
      "POS detects connection loss automatically through browser network listeners plus live /healthz heartbeat probes every 15 seconds.",
      "Offline receipts queue safely inside IndexedDB (Dexie.js) with idempotent UUIDv7 keys and push automatically when connectivity resumes.",
      "POS Keyboard Shortcuts: F1 Focus Search/Barcode | F4 Hold Cart | F8 Open Payment | F9 Recent Orders & Returns | Esc Reset Search/Close Modal.",
    ],
    bodyID: [
      "Terminal POS memantau koneksi internet dan endpoint /healthz API secara otomatis setiap 15 detik tanpa perlu mengubah mode manual.",
      "Saat internet putus, transaksi tetap berjalan memakai IndexedDB lokal dan otomatis tersinkron ke server saat koneksi pulih dengan proteksi idempotency UUIDv7.",
      "Pintasan Keyboard Kasir: F1 Fokus Cari/Barcode | F4 Tahan Keranjang | F8 Bayar | F9 Riwayat & Retur | Esc Tutup Modal/Reset.",
    ],
  },
  {
    id: "audit-config",
    titleEN: "5. Staff Activity Monitoring, Auto-Archival & Reconfiguration",
    titleID: "5. Pemantauan Aktivitas Staf, Pengarsipan & Konfigurasi Ulang",
    bodyEN: [
      "Mutating API calls by staff are recorded to staff_activity_logs with actor identity, role, action type, target resource, and timestamp, visible strictly to the Workspace Owner.",
      "To keep active database tables compact, an hourly background worker moves aged records into periodic snapshots according to the interval set in Settings.",
      "You can reconfigure form visibility, search debounce timing, pagination defaults, visual themes, and billing visibility anytime inside Settings.",
    ],
    bodyID: [
      "Setiap aksi perubahan data oleh staf dicatat otomatis ke staff_activity_logs lengkap dengan nama staf, peran, aksi, modul, serta waktu kejadian dan hanya dapat dibuka oleh Owner.",
      "Worker latar belakang mengarsipkan log lama menjadi ringkasan arsip periodik sesuai interval yang Anda pilih di Pengaturan agar database tetap ringan.",
      "Anda selalu dapat mengatur ulang perilaku form lipat, jeda pencarian, jumlah baris, tema Spatial Glass, hingga visibilitas Billing di menu Pengaturan.",
    ],
  },
];

export default function HelpCenterPage() {
  const { dict, locale, session, setTourOpen } = useAppearance();
  const isID = locale === "id";
  const [openId, setOpenId] = useState<string>("architecture");

  return (
    <AppShell>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.helpCenter.title}</h1>
            <p className="sv-muted" style={{ margin: "6px 0 0", maxWidth: 760 }}>{dict.helpCenter.subtitle}</p>
          </div>
          {session ? (
            <button
              type="button"
              id="btn-help-replay-tour"
              className="sv-btn sv-btn-primary"
              onClick={() => setTourOpen(true)}
            >
              {dict.helpCenter.replayTourBtn}
            </button>
          ) : null}
        </section>

        <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <strong style={{ marginRight: 6 }}>{isID ? "Akses Konfigurasi Cepat:" : "Quick Reconfiguration Links:"}</strong>
          <Link href="/settings" className="sv-btn sv-btn-outline">{dict.settingsHub.tabGeneral}</Link>
          <Link href="/settings/appearance" className="sv-btn sv-btn-outline">{dict.settingsHub.tabAppearance}</Link>
          <Link href="/team" className="sv-btn sv-btn-outline">{dict.settingsHub.tabTeam}</Link>
          <Link href="/settings/integrations" className="sv-btn sv-btn-outline">{dict.settingsHub.tabIntegrations}</Link>
          {session?.user.role_code === "OWNER" ? (
            <Link href="/settings/audit" className="sv-btn sv-btn-outline">{dict.settingsHub.tabAudit}</Link>
          ) : null}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {HELP_SECTIONS.map((sec) => {
            const expanded = openId === sec.id;
            const paragraphs = isID ? sec.bodyID : sec.bodyEN;
            return (
              <section key={sec.id} className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: expanded ? 12 : 0 }}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenId(expanded ? "" : sec.id)}
                  style={{
                    background: "transparent",
                    border: "none",
                    padding: 0,
                    color: "var(--sv-text-primary)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    textAlign: "left",
                    width: "100%",
                  }}
                >
                  <span style={{ fontSize: 17, fontWeight: 800 }}>{isID ? sec.titleID : sec.titleEN}</span>
                  <span className="sv-badge sv-badge-accent">{expanded ? "-" : "+"}</span>
                </button>
                {expanded ? (
                  <div style={{ borderTop: "1px solid var(--sv-border)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                    {paragraphs.map((p, idx) => (
                      <p key={idx} style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>{p}</p>
                    ))}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
