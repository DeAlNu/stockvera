"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";

interface ModuleGuide {
  id: string;
  href: string;
  badge: string;
  titleEN: string;
  titleID: string;
  stepsEN: string[];
  stepsID: string[];
}

interface FaqItem {
  category: string;
  qEN: string;
  qID: string;
  aEN: string;
  aID: string;
}

const FLOW_NODES = [
  { href: "/catalog", labelEN: "1. Catalog & Multi-UoM", labelID: "1. Katalog & Satuan", subEN: "SKUs, Barcodes, Tax", subID: "SKU, Barcode, PPN" },
  { href: "/wms", labelEN: "2. WMS (PO, GRN, FEFO)", labelID: "2. Gudang (PO/GRN/FEFO)", subEN: "Intake & Transfers", subID: "Masuk & Mutasi Cabang" },
  { href: "/inventory", labelEN: "3. Immutable Ledger", labelID: "3. Kartu Stok Abadi", subEN: "Moving WAC & Locks", subID: "HPP WAC & Anti-Minus" },
  { href: "/reports", labelEN: "4. Finance & Audit", labelID: "4. Laporan & Audit", subEN: "ABC, PPN PMK 131, Logs", subID: "ABC, Coretax, Log Staf" },
];

const MODULE_GUIDES: ModuleGuide[] = [
  {
    id: "home",
    href: "/dashboard",
    badge: "HOME",
    titleEN: "Executive Home & Smart Signals",
    titleID: "Beranda Eksekutif & Sinyal Pintar",
    stepsEN: [
      "Check red (Critical), amber (Warning), and blue (In-Transit) alert cards right at the top.",
      "Hover over any chart bar, line node, category bar, or location card to inspect live cursor-following metrics.",
      "Click Customize Widgets to toggle widgets, change period (7d/14d/30d/90d), or switch Bar / Line / Area mode.",
    ],
    stepsID: [
      "Pantau kartu peringatan merah (Kritis), kuning (Peringatan), dan biru (Dalam Perjalanan) langsung saat membuka sistem.",
      "Arahkan kursor ke batang grafik, titik garis, kategori, atau lokasi untuk melihat detail angka yang mengikuti kursor.",
      "Klik Atur Widget untuk menyembunyikan/menampilkan panel, mengubah rentang hari (7-90 hari), serta mode grafik.",
    ],
  },
  {
    id: "catalog",
    href: "/catalog",
    badge: "CATALOG",
    titleEN: "Products, Multi-Unit Conversion & Tier Pricing",
    titleID: "Katalog Produk, Konversi Satuan & Harga Grosir",
    stepsEN: [
      "Click '+ New Product' to expand the folded form and add SKU, category, base unit (PCS), and pack unit (DUS/CARTON).",
      "Assign tax profile (Exempt 0%, General PPN 11% eff. PMK 131/2024, or Luxury 12%) per product.",
      "Use Import CSV to bulk-upload hundreds of SKUs, and use Search + Enter/Button to filter without lag.",
    ],
    stepsID: [
      "Klik '+ Produk Baru' untuk membuka formulir yang terlipat, lalu isi SKU, kategori, satuan ecer (PCS), dan grosir (DUS/KARTON).",
      "Tentukan profil pajak (Bebas PPN 0%, PPN Umum PMK 131/2024 efektif 11%, atau Barang Mewah 12%).",
      "Gunakan Impor CSV untuk unggah massal serta tombol Cari/jeda ketik agar daftar ribuan SKU tetap cepat.",
    ],
  },
  {
    id: "wms",
    href: "/wms",
    badge: "WMS",
    titleEN: "Purchasing (PO/GRN), Branch Transfers, Opname & FEFO",
    titleID: "Pembelian (PO/GRN), Mutasi Gerai, Opname & FEFO",
    stepsEN: [
      "Create Supplier POs and post full or partial Goods Receipts (GRN) with Landed Cost shipping allocation.",
      "Dispatch transfers from Central DC (WH-01) to Store Backrooms or Display Shelves; items sit in IN_TRANSIT until received.",
      "Record expiry-tracked goods in FEFO Batches so earliest-expiring stock always sells or ships first.",
      "Run Blind Opname so staff count shelves without seeing expected system stock, preventing bias.",
    ],
    stepsID: [
      "Buat PO ke supplier dan catat penerimaan barang (GRN) penuh atau sebagian beserta ongkos angkut (Landed Cost).",
      "Kirim stok dari Gudang Pusat (DC) ke Gudang Belakang atau Rak Display gerai; barang berstatus IN_TRANSIT sampai diterima.",
      "Catat batch berkedaluwarsa pada FEFO agar barang yang paling dekat tanggal kedaluwarsanya keluar lebih dulu.",
      "Gunakan Blind Opname agar petugas menghitung fisik tanpa melihat stok sistem guna mencegah bias/manipulasi.",
    ],
  },
  {
    id: "inventory",
    href: "/inventory",
    badge: "LEDGER",
    titleEN: "Immutable Append-Only Stock Ledger & Moving WAC",
    titleID: "Kartu Stok Abadi (Append-Only) & Moving WAC",
    stepsEN: [
      "Every stock change writes a permanent row; PostgreSQL triggers forbid editing or deleting past ledger entries.",
      "Filter smoothly between ALL, GRN_IN, POS_SALE, TRANSFER_OUT, TRANSFER_IN, and OPNAME_ADJ without page flicker.",
      "Export filtered balances or history directly to CSV or multi-sheet Microsoft Excel (.xlsx).",
    ],
    stepsID: [
      "Setiap perubahan stok mencatat baris jurnal baru yang tidak dapat diubah atau dihapus demi keutuhan audit.",
      "Berpindah filter antara Semua, Penerimaan (GRN), Penjualan POS, Mutasi, dan Opname berlangsung mulus tanpa kedip reload.",
      "Unduh saldo stok atau riwayat mutasi ke format CSV maupun Excel (.xlsx) rapi siap cetak.",
    ],
  },
  {
    id: "pos",
    href: "/settings/appearance",
    badge: "POS",
    titleEN: "Offline-First POS Cashier & Shortcuts",
    titleID: "Kasir POS Offline-First & Pintasan Keyboard",
    stepsEN: [
      "Connection status updates automatically every 15 seconds. Offline receipts save in IndexedDB and auto-sync online.",
      "Keyboard shortcuts: F1 Focus Search/Barcode | F4 Hold Cart | F8 Pay | F9 History & Returns | Esc Close.",
      "Choose your preferred POS layout (Visual Grid, Compact List, Large Touch Tiles, Dense Table) with live previews in Appearance.",
    ],
    stepsID: [
      "Status koneksi terdeteksi otomatis setiap 15 detik. Saat offline, transaksi tersimpan di perangkat lalu otomatis tersinkron saat online.",
      "Pintasan kasir: F1 Cari/Barcode | F4 Tahan Keranjang | F8 Bayar | F9 Riwayat & Retur | Esc Tutup.",
      "Atur tampilan produk kasir (Grid Visual, Daftar Ringkas, Ubin Sentuh Besar, Tabel Padat) dengan simulasi animasi di Pengaturan Tampilan.",
    ],
  },
  {
    id: "reports",
    href: "/reports",
    badge: "REPORTS",
    titleEN: "Margin Analysis, ABC Pareto & PMK 131/2024 PPN",
    titleID: "Analisis Laba, Pareto ABC & Rekap PPN PMK 131/2024",
    stepsEN: [
      "Class A SKUs generate ~70-80% of revenue (protect stock aggressively). Class C SKUs need tight reorder discipline.",
      "Coretax PPN Recap automatically separates Exempt (0%), General PMK 131 (12% x 11/12 DPP = 11% eff.), and Luxury (12%).",
      "Hover over any table row to elevate and focus the exact item you are reviewing.",
    ],
    stepsID: [
      "Kelas A menyumbang sekitar 70-80% omzet (prioritaskan stok). Kelas C perlu kontrol reorder ketat agar modal tidak mengendap.",
      "Rekap Coretax PPN otomatis memisahkan Bebas PPN (0%), PPN Umum PMK 131 (12% x 11/12 DPP = 11% efektif), dan Barang Mewah.",
      "Arahkan kursor pada baris tabel mana pun untuk efek pop-out yang memudahkan fokus pembacaan.",
    ],
  },
  {
    id: "team",
    href: "/team",
    badge: "RBAC",
    titleEN: "Team Roles, Supervisor PIN & Staff Activity Audit",
    titleID: "Peran Tim, PIN Supervisor & Log Aktivitas Staf",
    stepsEN: [
      "Assign minimum privilege roles: OWNER, MANAGER, WAREHOUSE, CASHIER, ACCOUNTANT.",
      "Owner & Manager can set a Supervisor PIN (8 digits) required for sensitive POS returns or overrides.",
      "Owners monitor every mutating staff action inside Settings -> Staff Activity Log with automatic weekly/monthly archiving.",
    ],
    stepsID: [
      "Berikan hak akses minimum sesuai jabatan: OWNER, MANAGER, WAREHOUSE, CASHIER, ACCOUNTANT.",
      "Owner & Manager dapat mengatur PIN Supervisor (8 digit) untuk otorisasi retur atau koreksi kasir.",
      "Owner dapat memeriksa seluruh jejak aktivitas staf di Pengaturan -> Log Aktivitas Staf lengkap dengan arsip otomatis.",
    ],
  },
  {
    id: "settings",
    href: "/settings",
    badge: "SETTINGS",
    titleEN: "Glass Studio, Color Wheel, Session Security & Archival",
    titleID: "Studio Kaca, Roda Warna, Keamanan Sesi & Arsip",
    stepsEN: [
      "Pick among 12 curated Glass templates (Crystal Clear to High Contrast) or fine-tune opacity and blur sliders.",
      "Choose Winter Frost seasonal theme for canvas snowfall and floating-rail snowdrift accumulation.",
      "Configure Session Persistence (Keep Signed In / Tab Only / Strict Duration) and Idle Auto-Logout so you are never unexpectedly logged out.",
    ],
    stepsID: [
      "Pilih 12 template Kaca Buram dengan kontras berbeda jelas atau atur slider opasitas dan blur secara manual.",
      "Aktifkan tema musiman Winter Frost untuk efek turun salju halus dan tumpukan salju di bagian bawah Floating Rail.",
      "Atur Mode Sesi Login (Tetap Masuk / Tab Aktif / Durasi Ketat) dan Auto-Logout Idle agar tidak keluar mendadak saat diam.",
    ],
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    category: "OPERASIONAL",
    qEN: "Why can't I delete or edit a past row inside the Stock Ledger?",
    qID: "Mengapa baris lama di Kartu Stok tidak bisa dihapus atau diedit?",
    aEN: "Stockvera enforces an immutable append-only ledger at the PostgreSQL trigger level so audits, tax reports, and Moving WAC stay tamper-proof. To fix a mistake, post a compensating adjustment (OPNAME_ADJ or MANUAL_ADJ) with a clear note.",
    aID: "Stockvera mengunci tabel stock_ledger agar bersifat append-only di level database sehingga laporan pajak, HPP WAC, dan audit tidak bisa dimanipulasi. Jika ada salah input, buat transaksi koreksi (Opname atau Penyesuaian Manual) baru.",
  },
  {
    category: "OPERASIONAL",
    qEN: "What is the difference between Display Shelf (STORE) and Backroom/DC (WAREHOUSE)?",
    qID: "Apa beda Rak Display (STORE) dengan Gudang Belakang / DC (WAREHOUSE)?",
    aEN: "POS registers sell directly from STORE shelves. WAREHOUSE locations hold bulk cartons and buffer stock. Use Stock Transfer to replenish shelves cleanly with full IN_TRANSIT tracking.",
    aID: "Kasir POS memotong stok langsung dari lokasi STORE (Rak Display). Lokasi WAREHOUSE menyimpan stok karton/cadangan. Gunakan Mutasi Cabang (Transfer) untuk mengisi ulang rak dengan status pengiriman IN_TRANSIT.",
  },
  {
    category: "OPERASIONAL",
    qEN: "Why did my POS order succeed even though internet went down?",
    qID: "Mengapa kasir tetap bisa bertransaksi saat internet mati?",
    aEN: "POS stores catalog/prices locally in IndexedDB and queues offline orders with unique UUIDv7 idempotency keys. Once connection returns, the queue syncs automatically without duplicating receipts.",
    aID: "POS menyimpan katalog di IndexedDB lokal dan mengantrikan struk offline dengan kunci unik UUIDv7. Ketika internet tersambung kembali, antrean otomatis terkirim tanpa dobel transaksi.",
  },
  {
    category: "STOK & FEFO",
    qEN: "How does Moving Weighted Average Cost (WAC) calculate profit?",
    qID: "Bagaimana sistem menghitung HPP rata-rata bergerak (Moving WAC)?",
    aEN: "When new stock arrives via GRN, the system blends existing inventory value + incoming cost (including landed freight) divided by total units using exact decimal arithmetic (no floating-point drift).",
    aID: "Saat barang baru masuk melalui GRN, sistem menggabungkan nilai stok lama + biaya beli baru (termasuk ongkos angkut) dibagi total unit memakai desimal eksak tanpa selisih pembulatan float.",
  },
  {
    category: "STOK & FEFO",
    qEN: "How do I change the red/amber thresholds for Low Stock and FEFO Expiry?",
    qID: "Bagaimana cara mengubah batas warna merah/kuning untuk stok menipis dan kedaluwarsa?",
    aEN: "Open Settings -> General & UX. Adjust Reorder Warning (%), FEFO Critical Days, and FEFO Warning Days, then click Save.",
    aID: "Buka Pengaturan -> Umum & UX. Ubah Ambang Reorder (%), Kritis FEFO (Hari), dan Peringatan FEFO (Hari), lalu klik Simpan.",
  },
  {
    category: "KEAMANAN",
    qEN: "Why was I signed out earlier while idle, and how is it fixed now?",
    qID: "Mengapa sebelumnya saya sempat keluar otomatis saat diam lama?",
    aEN: "Earlier concurrent API calls could race while refreshing short-lived JWTs. Stockvera now uses single-flight silent token refresh, proactive background renewal, and a per-user Session & Idle policy in Settings (default: Keep Signed In 30 days, Idle Auto-Logout disabled).",
    aID: "Sebelumnya beberapa permintaan API bersamaan dapat saling membalap saat memperbarui token. Kini Stockvera memakai single-flight silent refresh otomatis dan pengaturan kebijakan sesi per pengguna di Pengaturan (default: Tetap Masuk 30 hari, Auto-Logout Idle nonaktif).",
  },
  {
    category: "KEAMANAN",
    qEN: "Does Stockvera protect against password brute-force attacks?",
    qID: "Apakah login dan PIN dilindungi dari serangan tebak sandi berulang (brute force)?",
    aEN: "Yes. Redis-backed IP rate limiting protects auth/register/refresh/return endpoints (returning HTTP 429 + Retry-After), login accounts lock temporarily for 15 minutes after 5 wrong attempts, and refresh token rotation detects token replay.",
    aID: "Ya. Rate limiter berbasis Redis membatasi percobaan pada login/daftar/refresh/retur (HTTP 429 + Retry-After), akun dikunci 15 menit setelah 5 kali salah sandi, dan rotasi token mendeteksi pemakaian ulang token curian.",
  },
  {
    category: "KEAMANAN",
    qEN: "Who can view the Staff Activity Monitor logs?",
    qID: "Siapa saja yang boleh melihat Log Aktivitas Staf?",
    aEN: "Strictly the workspace OWNER role. Staff actions are archived periodically to keep active database tables lightweight and fast.",
    aID: "Hanya akun berperan OWNER. Log lama dapat diarsipkan secara otomatis mingguan/bulanan agar database tetap cepat dan ringan.",
  },
  {
    category: "TAMPILAN",
    qEN: "Where do I enable the Winter Frost falling snow effect?",
    qID: "Di mana cara mengaktifkan efek turun salju Winter Frost?",
    aEN: "Go to Settings -> Appearance & Theme, select 'Winter Frost (Seasonal)', and click Save. Snow falls gently across the backdrop and accumulates at the bottom of the Floating Rail.",
    aID: "Buka Pengaturan -> Tema & Tampilan, pilih preset 'Winter Frost (Seasonal)', lalu Simpan. Efek salju akan turun lembut di seluruh layar dan menumpuk di bagian bawah Floating Rail.",
  },
  {
    category: "TAMPILAN",
    qEN: "How do I choose colors without knowing hex codes?",
    qID: "Bagaimana memilih warna tema jika saya tidak paham kode hex?",
    aEN: "Use the Accent Color Studio inside Settings -> Appearance. Click the interactive Color Wheel or pick directly from 8 curated color families. A WCAG badge automatically ensures buttons stay legible.",
    aID: "Gunakan Studio Warna Aksen di Pengaturan -> Tampilan. Klik langsung roda warna atau pilih dari 8 keluarga warna siap pakai. Indikator WCAG otomatis menjaga tulisan tombol tetap jelas dibaca.",
  },
  {
    category: "TAMPILAN",
    qEN: "What happens if we add more menus in the future?",
    qID: "Bagaimana jika nanti menu sistem bertambah banyak?",
    aEN: "Top Pill Navbar automatically moves overflow menus into a 'More / Lainnya' dropdown (Priority+ pattern). Floating Rail scrolls gracefully with a compact overflow indicator, and Ctrl+K Quick Jump reaches any page instantly.",
    aID: "Top Pill Navbar otomatis mengelompokkan menu berlebih ke tombol 'Lainnya' (pola Priority+). Floating Rail dapat digulir halus, dan Anda selalu bisa menekan Ctrl+K untuk lompat cepat ke menu mana pun.",
  },
  {
    category: "PAJAK & EKSPOR",
    qEN: "Can I export reports straight into Excel without fixing columns?",
    qID: "Apakah laporan bisa langsung diunduh ke Microsoft Excel tanpa merapikan kolom?",
    aEN: "Yes. Every table supports both UTF-8 CSV and zero-dependency native multi-sheet Excel (.xlsx) exports.",
    aID: "Ya. Hampir semua tabel menyediakan tombol Unduh CSV maupun Unduh Excel (.xlsx) asli siap buka dan olah.",
  },
];

export default function HelpCenterPage() {
  const router = useRouter();
  const { dict, locale, session, setTourOpen, setPracticeScenario } = useAppearance();
  const isID = locale === "id";

  const [query, setQuery] = useState("");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeGuideId, setActiveGuideId] = useState<string>("home");

  const filteredFaqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (f) =>
        f.qEN.toLowerCase().includes(q) ||
        f.qID.toLowerCase().includes(q) ||
        f.aEN.toLowerCase().includes(q) ||
        f.aID.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q)
    );
  }, [query]);

  const activeGuide = MODULE_GUIDES.find((g) => g.id === activeGuideId) || MODULE_GUIDES[0];

  function launchPractice(scenario: "add_product" | "record_movement") {
    setPracticeScenario(scenario);
    router.push(scenario === "add_product" ? "/catalog" : "/inventory");
  }

  return (
    <AppShell>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.helpCenter.title}</h1>
            <p className="sv-muted" style={{ margin: "6px 0 0", maxWidth: 740 }}>
              {isID
                ? "Panduan lengkap operasional, tutorial per modul, peta keterhubungan data, tanya-jawab (Q&A), serta mode latihan aman tanpa mengubah data asli."
                : "Complete operational documentation, module tutorials, live data flow map, searchable Q&A, and safe interactive practice walkthroughs."}
            </p>
          </div>
          {session ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                id="btn-help-replay-tour"
                className="sv-btn sv-btn-primary"
                onClick={() => {
                  setTourOpen(true);
                  router.push("/dashboard");
                }}
              >
                {isID ? "Mulai Tur Sorotan (Spotlight)" : "Start Spotlight Tour"}
              </button>
              <button type="button" className="sv-btn sv-btn-outline" onClick={() => launchPractice("add_product")}>
                {isID ? "Latihan: Tambah Produk" : "Practice: Add Product"}
              </button>
              <button type="button" className="sv-btn sv-btn-outline" onClick={() => launchPractice("record_movement")}>
                {isID ? "Latihan: Mutasi Stok" : "Practice: Record Movement"}
              </button>
            </div>
          ) : null}
        </section>

        {/* System Interconnectivity Flow Map */}
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>
            {isID ? "Peta Keterhubungan Antar Fitur & Data" : "How Modules & Data Connect"}
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
            {FLOW_NODES.map((n, idx) => (
              <Link key={n.href} href={n.href} className="sv-signal-card is-info sv-pop-card" style={{ gap: 4 }}>
                <span className="sv-mono" style={{ fontSize: 11, fontWeight: 700, opacity: 0.78 }}>
                  {idx < FLOW_NODES.length - 1 ? "FLOW -> NEXT" : "OUTPUT & AUDIT"}
                </span>
                <strong style={{ fontSize: 14 }}>{isID ? n.labelID : n.labelEN}</strong>
                <span className="sv-muted" style={{ fontSize: 12 }}>{isID ? n.subID : n.subEN}</span>
              </Link>
            ))}
          </div>
          <p className="sv-muted" style={{ margin: 0, fontSize: 12.5 }}>
            {isID
              ? "Alur otomatis: Setiap penjualan POS atau penerimaan PO/GRN otomatis menulis jurnal stock_ledger, menghitung ulang HPP Moving WAC, memperbarui sinyal stok di Beranda, masuk ke Rekap Pajak PPN PMK 131/2024, dan tercatat pada Log Aktivitas Staf."
              : "Every POS sale or PO/GRN automatically appends to stock_ledger, updates Moving WAC, refreshes Home Smart Signals, rolls into Coretax PMK 131/2024 VAT reports, and records an audit entry."}
          </p>
        </section>

        {/* Module Step-by-Step Tutorials */}
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>
            {isID ? "Tutorial Lengkap per Fitur" : "Step-by-Step Module Tutorials"}
          </h2>
          <div className="sv-tabs">
            {MODULE_GUIDES.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`sv-chip ${activeGuideId === g.id ? "is-active" : ""}`}
                onClick={() => setActiveGuideId(g.id)}
              >
                {g.badge}
              </button>
            ))}
          </div>
          <div
            style={{
              padding: "16px 18px",
              borderRadius: "var(--sv-radius-card)",
              border: "1px solid var(--sv-border)",
              background: "var(--sv-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <h3 style={{ fontSize: 16, fontWeight: 800 }}>{isID ? activeGuide.titleID : activeGuide.titleEN}</h3>
              <Link href={activeGuide.href} className="sv-btn sv-btn-outline" style={{ minHeight: 32, padding: "5px 12px", fontSize: 12 }}>
                {isID ? "Buka Halaman" : "Open Module"}
              </Link>
            </div>
            <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 7, fontSize: 14, lineHeight: 1.5 }}>
              {(isID ? activeGuide.stepsID : activeGuide.stepsEN).map((st, i) => (
                <li key={i}>{st}</li>
              ))}
            </ol>
          </div>
        </section>

        {/* Searchable Q&A Accordion */}
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <h2 style={{ fontSize: 17, fontWeight: 800 }}>
              {isID ? `Tanya Jawab & Solusi Cepat (${filteredFaqs.length})` : `Frequently Asked Questions (${filteredFaqs.length})`}
            </h2>
            <input
              type="text"
              id="help-search-input"
              className="sv-input"
              style={{ maxWidth: 320 }}
              placeholder={isID ? "Cari topik (contoh: salju, FEFO, idle, PPN)..." : "Search Q&A (e.g. snow, FEFO, idle, VAT)..."}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {filteredFaqs.map((faq, idx) => {
              const expanded = openFaq === idx;
              return (
                <div
                  key={idx}
                  style={{
                    border: "1px solid var(--sv-border)",
                    borderRadius: "var(--sv-radius-btn)",
                    background: "var(--sv-surface)",
                    overflow: "hidden",
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpenFaq(expanded ? null : idx)}
                    style={{
                      width: "100%",
                      background: "transparent",
                      border: "none",
                      padding: "13px 16px",
                      color: "var(--sv-text-primary)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      textAlign: "left",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span className="sv-badge sv-badge-accent" style={{ fontSize: 10.5 }}>{faq.category}</span>
                      <strong style={{ fontSize: 14 }}>{isID ? faq.qID : faq.qEN}</strong>
                    </div>
                    <span className="sv-mono" style={{ fontWeight: 800 }}>{expanded ? "-" : "+"}</span>
                  </button>
                  {expanded ? (
                    <div style={{ borderTop: "1px solid var(--sv-border)", padding: "12px 16px", fontSize: 13.5, lineHeight: 1.55, color: "var(--sv-text-muted)" }}>
                      {isID ? faq.aID : faq.aEN}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {filteredFaqs.length === 0 ? (
              <p className="sv-muted" style={{ margin: 0 }}>
                {isID ? "Tidak ditemukan jawaban yang cocok. Coba kata kunci lain." : "No matching answers found. Try a different keyword."}
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
