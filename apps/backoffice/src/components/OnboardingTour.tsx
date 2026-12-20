"use client";

import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { useAppearance } from "@/components/AppearanceProvider";

interface TourStep {
  route: string;
  target?: string;
  titleEN: string;
  titleID: string;
  bodyEN: string;
  bodyID: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    route: "/dashboard",
    target: "[data-tour='rail-nav']",
    titleEN: "1. Floating Navigation & Smooth Icons",
    titleID: "1. Navigasi Mengambang & Ikon 3 Kondisi",
    bodyEN:
      "Every menu highlights smoothly when hovered or active, transforms cleanly into the sticky top bar on small screens, and supports Ctrl+K Quick Jump anytime.",
    bodyID:
      "Menu di sisi kiri menyorot halus saat diarahkan maupun aktif, otomatis menyatu ke navbar (atau menjadi menu burger) saat layar kecil, dan mendukung lompat cepat Ctrl+K.",
  },
  {
    route: "/dashboard",
    target: "[data-tour='smart-signals']",
    titleEN: "2. Live Smart Signals & Stock Alerts",
    titleID: "2. Sinyal Pintar Stok & Kedaluwarsa FEFO",
    bodyEN:
      "Red flags mark critical expiry or out-of-stock SKUs, amber flags highlight low reorder shelves, and blue badges show in-transit transfers on the road.",
    bodyID:
      "Merah menandakan kondisi kritis (FEFO hampir kedaluwarsa/habis), kuning berarti stok menipis, dan biru menunjukkan mutasi sedang dalam perjalanan ke gerai.",
  },
  {
    route: "/dashboard",
    target: "[data-tour='sales-chart']",
    titleEN: "3. Interactive Charts with Cursor Tooltips",
    titleID: "3. Grafik Interaktif & Tooltip Mengikuti Kursor",
    bodyEN:
      "Switch between Bar, Line, and Area modes. Hover over any bar or data point and the detailed breakdown follows your cursor live.",
    bodyID:
      "Pilih tampilan Bar, Garis, atau Area. Arahkan kursor ke batang atau titik grafik untuk melihat rincian omzet dan laba kotor secara langsung mengikuti kursor.",
  },
  {
    route: "/dashboard",
    target: "[data-tour='pos-button']",
    titleEN: "4. Automatic Online/Offline POS Cashier",
    titleID: "4. Kasir POS Deteksi Koneksi Otomatis",
    bodyEN:
      "Launch POS right here. When internet drops, cashiers keep selling via IndexedDB local queue and sync automatically once connectivity returns.",
    bodyID:
      "Buka Terminal Kasir POS dari sini. Saat internet putus, transaksi tetap tersimpan aman di perangkat lalu otomatis tersinkron ketika koneksi pulih.",
  },
  {
    route: "/dashboard",
    target: "[data-tour='rail-settings']",
    titleEN: "5. Settings Studio, Audit Logs & Practice Mode",
    titleID: "5. Pengaturan Lengkap, Log Staf & Mode Latihan",
    bodyEN:
      "Customize Glass Intensity, Winter Frost snowfall, Accent Color Wheel, Session Timeout, and Owner Staff Audit Logs. Ready to try a safe practice walkthrough without changing real data?",
    bodyID:
      "Atur Kaca Buram, efek salju Winter Frost, Roda Warna Aksen, Durasi Sesi, dan Log Aktivitas Staf. Ingin mencoba simulasi interaktif tanpa mengubah data asli?",
  },
];

export function OnboardingTour() {
  const router = useRouter();
  const pathname = usePathname();
  const { dict, locale, uxPrefs, saveUXPrefs, tourOpen, setTourOpen, practiceScenario, setPracticeScenario } = useAppearance();
  const isID = locale === "id";

  const [stepIdx, setStepIdx] = useState(0);
  const [spotRect, setSpotRect] = useState<DOMRect | null>(null);
  const [practiceStep, setPracticeStep] = useState(0);
  const [practiceToast, setPracticeToast] = useState<string | null>(null);

  const current = TOUR_STEPS[stepIdx] || TOUR_STEPS[0];
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  // Navigate & locate active spotlight target element whenever tour is open.
  useEffect(() => {
    if (!tourOpen) {
      setSpotRect(null);
      return;
    }
    if (current.route && pathname !== current.route) {
      router.push(current.route);
    }

    const timer = window.setTimeout(() => {
      let selector = current.target;
      if (selector === "[data-tour='rail-settings']") selector = "#rail-settings";
      const el = selector ? document.querySelector(selector) : null;
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        window.setTimeout(() => {
          setSpotRect(el.getBoundingClientRect());
        }, 280);
      } else {
        setSpotRect(null);
      }
    }, 180);

    const onScrollOrResize = () => {
      let selector = current.target;
      if (selector === "[data-tour='rail-settings']") selector = "#rail-settings";
      const el = selector ? document.querySelector(selector) : null;
      if (el instanceof HTMLElement) setSpotRect(el.getBoundingClientRect());
    };
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [tourOpen, stepIdx, current.route, current.target, pathname, router]);

  async function handleFinishOrSkip() {
    setTourOpen(false);
    setStepIdx(0);
    await saveUXPrefs({ ...uxPrefs, onboarding_completed: true });
  }

  function startPractice(scenario: "add_product" | "record_movement") {
    setTourOpen(false);
    setStepIdx(0);
    setPracticeStep(0);
    setPracticeScenario(scenario);
    router.push(scenario === "add_product" ? "/catalog" : "/inventory");
  }

  // Safe Practice Sandbox Overlay (ZERO real DB writes!)
  if (practiceScenario !== "none") {
    const steps =
      practiceScenario === "add_product"
        ? [
            {
              title: isID ? "Latihan 1/3: Buka Form Produk Baru" : "Practice 1/3: Open New Product Form",
              desc: isID
                ? "Klik tombol '+ Produk Baru' untuk membuka formulir yang terlipat secara default."
                : "Click '+ New Product' to expand the collapsible product creation form.",
            },
            {
              title: isID ? "Latihan 2/3: Isi SKU, Nama & Satuan" : "Practice 2/3: Fill SKU, Name & Unit",
              desc: isID
                ? "Dalam mode latihan ini Anda bebas mencoba mengisi contoh seperti SKU 'DEMO-99' atau kategori Minuman. Data asli Anda tetap aman."
                : "Try imagining/typing a sample SKU like 'DEMO-99' and selecting a category. Your real database stays untouched.",
            },
            {
              title: isID ? "Latihan 3/3: Selesai Simulasi Aman" : "Practice 3/3: Complete Safe Simulation",
              desc: isID
                ? "Di operasional nyata, klik Simpan akan otomatis membuat produk, satuan dasar, dan barcode. Klik tombol di bawah untuk menyelesaikan latihan tanpa mengubah data asli."
                : "In live use, clicking Save stores the product, base unit, and barcode. Click Finish below to complete this sandbox without writing real data.",
            },
          ]
        : [
            {
              title: isID ? "Latihan 1/3: Pilih Filter & Buka Form Mutasi" : "Practice 1/3: Filter & Expand Movement Form",
              desc: isID
                ? "Gunakan tombol filter (Semua / Penerimaan / Penjualan POS) untuk meninjau Kartu Stok immutable, lalu buka form '+ Catat Mutasi Stok'."
                : "Use the filter pills to inspect the immutable stock ledger, then expand '+ Record Movement'.",
            },
            {
              title: isID ? "Latihan 2/3: Pahami Sifat Immutable" : "Practice 2/3: Understand Append-Only Ledger",
              desc: isID
                ? "Setiap mutasi menambah baris jurnal baru dan menghitung ulang HPP Moving WAC secara otomatis tanpa menghapus riwayat lama."
                : "Every adjustment appends a new ledger row and recalculates Moving WAC automatically without overwriting history.",
            },
            {
              title: isID ? "Latihan 3/3: Selesai Simulasi Aman" : "Practice 3/3: Complete Safe Simulation",
              desc: isID
                ? "Klik Selesai untuk menutup mode latihan. Tidak ada mutasi asli yang dikirim ke database."
                : "Click Finish to exit practice mode. Zero real stock movements were posted.",
            },
          ];

    const ps = steps[Math.min(practiceStep, steps.length - 1)];
    return (
      <>
        <div className="sv-practice-bar" role="region" aria-label={isID ? "Mode Latihan Interaktif" : "Interactive Practice Mode"}>
          <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="sv-badge sv-badge-amber">{isID ? "MODE LATIHAN AMAN (DATA ASLI TIDAK DIUBAH)" : "SAFE PRACTICE SANDBOX (NO REAL DATA MODIFIED)"}</span>
              <strong style={{ fontSize: 13 }}>{ps.title}</strong>
            </div>
            <span className="sv-muted" style={{ fontSize: 12 }}>{ps.desc}</span>
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              className="sv-btn sv-btn-outline"
              style={{ minHeight: 34, padding: "6px 12px", fontSize: 12 }}
              onClick={() => setPracticeScenario("none")}
            >
              {isID ? "Keluar" : "Exit"}
            </button>
            {practiceStep < steps.length - 1 ? (
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                style={{ minHeight: 34, padding: "6px 12px", fontSize: 12 }}
                onClick={() => setPracticeStep((s) => s + 1)}
              >
                {isID ? "Langkah Berikutnya" : "Next Step"}
              </button>
            ) : (
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                style={{ minHeight: 34, padding: "6px 12px", fontSize: 12 }}
                onClick={() => {
                  setPracticeScenario("none");
                  setPracticeToast(
                    isID
                      ? "Simulasi latihan selesai! Tidak ada data asli yang diubah di database."
                      : "Practice walkthrough finished! No real database records were modified."
                  );
                  window.setTimeout(() => setPracticeToast(null), 5000);
                }}
              >
                {isID ? "Selesai Latihan" : "Finish Practice"}
              </button>
            )}
          </div>
        </div>
        {practiceToast ? (
          <div className="sv-practice-toast" role="status">{practiceToast}</div>
        ) : null}
      </>
    );
  }

  if (practiceToast) {
    return <div className="sv-practice-toast" role="status">{practiceToast}</div>;
  }

  if (!tourOpen) return null;

  // Position floating card smartly near spotlighted element.
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const cardStyle: React.CSSProperties = spotRect
    ? (() => {
        const cw = Math.min(440, vw - 32);
        const spaceRight = vw - spotRect.right;
        const spaceBelow = vh - spotRect.bottom;
        if (spaceRight > cw + 28) {
          return {
            position: "fixed",
            left: Math.min(vw - cw - 16, spotRect.right + 18),
            top: Math.max(18, Math.min(vh - 280, spotRect.top)),
            width: cw,
          };
        }
        if (spaceBelow > 240) {
          return {
            position: "fixed",
            left: Math.max(16, Math.min(vw - cw - 16, spotRect.left)),
            top: Math.min(vh - 260, spotRect.bottom + 16),
            width: cw,
          };
        }
        return {
          position: "fixed",
          left: Math.max(16, (vw - cw) / 2),
          bottom: 24,
          width: cw,
        };
      })()
    : {};

  return (
    <div className="sv-spotlight-root" role="dialog" aria-modal="true" aria-labelledby="sv-tour-title">
      {spotRect ? (
        <div
          className="sv-spotlight-ring"
          style={{
            top: Math.max(4, spotRect.top - 6),
            left: Math.max(4, spotRect.left - 6),
            width: spotRect.width + 12,
            height: spotRect.height + 12,
          }}
        />
      ) : (
        <div className="sv-tour-backdrop" />
      )}

      <div className="sv-tour-modal sv-spotlight-card" id="sv-onboarding-modal" style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span className="sv-badge sv-badge-accent numeric-cell">
            {dict.onboarding.stepLabel} {stepIdx + 1} / {TOUR_STEPS.length}
          </span>
          <button
            type="button"
            id="btn-tour-skip"
            className="sv-btn sv-btn-outline"
            style={{ padding: "5px 11px", minHeight: 30, fontSize: 12 }}
            onClick={() => void handleFinishOrSkip()}
          >
            {dict.onboarding.skipBtn}
          </button>
        </div>

        <h2 id="sv-tour-title" style={{ fontSize: 19, fontWeight: 800 }}>
          {isID ? current.titleID : current.titleEN}
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--sv-text-primary)" }}>
          {isID ? current.bodyID : current.bodyEN}
        </p>

        {isLast ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, paddingTop: 4 }}>
            <button
              type="button"
              className="sv-btn sv-btn-subtle"
              style={{ fontSize: 12, minHeight: 34, padding: "6px 10px" }}
              onClick={() => startPractice("add_product")}
            >
              {isID ? "Latihan: Tambah Produk" : "Practice: Add Product"}
            </button>
            <button
              type="button"
              className="sv-btn sv-btn-subtle"
              style={{ fontSize: 12, minHeight: 34, padding: "6px 10px" }}
              onClick={() => startPractice("record_movement")}
            >
              {isID ? "Latihan: Mutasi Stok" : "Practice: Record Movement"}
            </button>
          </div>
        ) : null}

        <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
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

        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 4 }}>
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
