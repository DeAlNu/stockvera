"use client";

import React, { useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";

const TOUR_STEPS = [
  {
    titleEN: "Welcome to Stockvera",
    titleID: "Selamat Datang di Stockvera",
    bodyEN:
      "Stockvera unifies your Warehouse (WMS), Immutable Stock Ledger, and Offline-First POS on a single tenant-isolated ledger. Let us walk through the 5 essentials, or skip anytime.",
    bodyID:
      "Stockvera menyatukan Gudang (WMS), Kartu Stok Append-Only, dan Kasir POS di atas satu sumber data terisolasi. Mari kenali 5 bagian inti sistem ini, atau lewati kapan saja.",
  },
  {
    titleEN: "Executive Home & Smart Signals",
    titleID: "Beranda Eksekutif & Sinyal Pintar",
    bodyEN:
      "Your Home screen surfaces color-coded alerts (out-of-stock, low stock, FEFO critical expiry, in-transit stock) plus interactive revenue, category, and location charts with hover tooltips.",
    bodyID:
      "Halaman Beranda langsung menampilkan peringatan stok & kedaluwarsa berkode warna (kritis merah, peringatan kuning, mutasi biru) beserta grafik interaktif yang dapat diatur manual.",
  },
  {
    titleEN: "Clean Tables, Debounced Search & Collapsible Forms",
    titleID: "Tabel Rapi, Pencarian Jeda & Form Lipat",
    bodyEN:
      "Input forms stay folded cleanly by default until clicked. Searches wait until you pause typing or click Search, and you can sort columns, group rows, or export directly to Excel (.xlsx).",
    bodyID:
      "Form input terlipat rapi secara default sampai Anda mengkliknya. Pencarian memberi jeda mengetik sebelum memanggil server, mendukung pengurutan kolom, pengelompokan data, serta ekspor Excel (.xlsx).",
  },
  {
    titleEN: "Automatic Online/Offline POS Sync",
    titleID: "Kasir POS Deteksi Online/Offline Otomatis",
    bodyEN:
      "POS detects connection loss automatically and stores sales locally in IndexedDB, then auto-syncs your FIFO queue once internet connectivity returns without interrupting the cashier.",
    bodyID:
      "Terminal POS otomatis mendeteksi status koneksi. Saat internet terputus, transaksi aman tersimpan di perangkat lalu tersinkron otomatis saat koneksi pulih.",
  },
  {
    titleEN: "Settings Hub, Staff Audit Log & Help Center",
    titleID: "Pengaturan Terpadu, Log Staf & Pusat Bantuan",
    bodyEN:
      "Customize themes, default form visibility, debounce timing, and archival schedules inside Settings. Workspace Owners can audit staff activity under Settings -> Staff Audit Log, and open Help anytime.",
    bodyID:
      "Atur tema tampilan, perilaku form, batas peringatan stok, dan pengarsipan log aktivitas staf di Pengaturan. Owner dapat memantau aktivitas staf secara detail, dan menu Bantuan selalu siap dibuka.",
  },
];

export function OnboardingTour() {
  const { dict, locale, uxPrefs, saveUXPrefs, tourOpen, setTourOpen } = useAppearance();
  const isID = locale === "id";
  const [stepIdx, setStepIdx] = useState(0);

  if (!tourOpen) return null;

  const current = TOUR_STEPS[stepIdx] || TOUR_STEPS[0];
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  async function handleFinishOrSkip() {
    setTourOpen(false);
    setStepIdx(0);
    await saveUXPrefs({
      ...uxPrefs,
      onboarding_completed: true,
    });
  }

  return (
    <div className="sv-tour-backdrop" role="dialog" aria-modal="true" aria-labelledby="sv-tour-title">
      <div className="sv-tour-modal" id="sv-onboarding-modal">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span className="sv-badge sv-badge-accent numeric-cell">
            {dict.onboarding.stepLabel} {stepIdx + 1} / {TOUR_STEPS.length}
          </span>
          <button
            type="button"
            id="btn-tour-skip"
            className="sv-btn sv-btn-outline"
            style={{ padding: "6px 12px", minHeight: 32, fontSize: 12 }}
            onClick={() => void handleFinishOrSkip()}
          >
            {dict.onboarding.skipBtn}
          </button>
        </div>

        <h2 id="sv-tour-title" style={{ fontSize: 20, fontWeight: 800 }}>
          {isID ? current.titleID : current.titleEN}
        </h2>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--sv-text-primary)" }}>
          {isID ? current.bodyID : current.bodyEN}
        </p>

        <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
          {TOUR_STEPS.map((_, idx) => (
            <span
              key={idx}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 999,
                background: idx <= stepIdx ? "var(--sv-accent)" : "var(--sv-subtle)",
              }}
            />
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 6 }}>
          <button
            type="button"
            className="sv-btn sv-btn-outline"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
          >
            {dict.onboarding.backBtn}
          </button>
          {isLast ? (
            <button
              type="button"
              id="btn-tour-finish"
              className="sv-btn sv-btn-primary"
              onClick={() => void handleFinishOrSkip()}
            >
              {dict.onboarding.finishBtn}
            </button>
          ) : (
            <button
              type="button"
              id="btn-tour-next"
              className="sv-btn sv-btn-primary"
              onClick={() => setStepIdx((s) => Math.min(TOUR_STEPS.length - 1, s + 1))}
            >
              {dict.onboarding.nextBtn}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
