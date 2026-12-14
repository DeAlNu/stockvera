# 01 — Riset Pasar, Analisis Kompetitor & Architecture Decision Records (ADR)

**Proyek:** Stockvera — Composable Multi-Tenant WMS & Offline-First POS SaaS  
**Tanggal:** 14 Desember 2026  
**Status:** Disetujui untuk Fase Implementasi  

---

## 1. Executive Summary & Problem Statement

Pelaku usaha **Retail, Minimarket, serta Grosir & Eceran (Hybrid B2B/B2C)** di Indonesia menghadapi paradoks operasional ketika bertumbuh dari 1 toko menjadi beberapa outlet dan gudang pusat:

1. **Disjointed Inventory ("Penyakit Selisih Stok"):** Sebagian besar bisnis memakai aplikasi kasir (POS) yang fokus pada tampilan depan, lalu mencatat stok gudang di Excel atau aplikasi terpisah. Akibatnya terjadi *inventory drift* — sistem kasir menganggap barang tersedia padahal di gudang sudah habis/rusak, atau sebaliknya.
2. **Kompleksitas Multi-Satuan & Harga Bertingkat:** Toko grosir-eceran di Indonesia membeli barang dalam satuan besar (`Karton`/`Dus`/`Bal`), memecah di gudang menjadi `Pack`/`Lusin`, dan menjual eceran dalam `Pcs` atau `Kg`, dengan harga berbeda berdasarkan kuantitas beli (mis. 1–5 pcs Rp5.000, 6–11 pcs Rp4.750, >=12 pcs Rp4.500) maupun segmen pelanggan (*Member*, *Reseller*, *Grosir*). Banyak POS SaaS memperlakukan Dus dan Pcs sebagai 2 SKU terpisah sehingga stok tidak otomatis terkonversi.
3. **Ketergantungan Internet di Titik Kasir:** Koneksi internet di ruko, pasar grosir, atau daerah pinggiran sering mengalami latensi tinggi atau putus (*intermittent connectivity*). POS berbasis *pure cloud request-response* membuat antrean kasir macet total saat ISP gangguan.
4. **Dilema Modularitas Produk SaaS:** Sebagian calon pelanggan hanya membutuhkan **Sistem Gudang (WMS)** karena sudah memiliki POS/marketplace, sebagian hanya membutuhkan **POS Kasir + stok toko sederhana**, dan sebagian lainnya membutuhkan **Keduanya (Gudang + POS)** dalam satu kesatuan yang langsung sinkron tanpa integrasi manual yang rapuh.

**Tesis Arsitektur Stockvera:**  
Solusi optimal bukanlah membangun dua sistem terpisah dengan database sendiri-sendiri, dan bukan pula monolith kaku yang memaksa semua user memakai satu aplikasi berat. Stockvera mengadopsi **Composable Modular Monolith** dengan **Unified Immutable Stock Ledger** sebagai satu-satunya *Single Source of Truth* (SSOT), disajikan melalui dua aplikasi klien yang teroptimasi perannya (**Backoffice/WMS Web** dan **Offline-First POS PWA**) serta **Public API & Webhook Gateway**.

---

## 2. Riset Pasar & Analisis Kompetitor Indonesia

Riset berikut memetakan lanskap kompetitor utama di Indonesia (Jubelio, Accurate + Accurate POS, Olsera, Majoo, Moka) serta benchmark arsitektur global (Shopify POS, Odoo, Square).

### 2.1 Tabel Perbandingan Kompetitor Lokal

| Dimensi Evaluasi | **Jubelio** | **Accurate Online + Accurate POS** | **Olsera** | **Majoo** | **Moka (GoTo)** | **Stockvera (Target Positioning)** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Fokus Utama** | Omnichannel ERP, Marketplace Sync & WMS | Akuntansi Keuangan & Kepatuhan Pajak + POS | Retail & F&B Multi-Outlet + Webstore | All-in-One UMKM (POS, Absensi, Akuntansi ringan) | F&B & Lifestyle Retail (ekosistem GoTo) | **WMS Profesional + Offline-First POS untuk Retail, Minimarket & Grosir-Eceran** |
| **Kedalaman WMS** | Tinggi (picking, packing, multi-gudang, marketplace routing) | Menengah-Tinggi (multi-gudang, FIFO/Average, terikat GL) | Menengah (transfer stok, opname, varian, IMEI) | Dasar (stok outlet, bahan baku F&B) | Dasar (stok outlet, resep F&B) | **Tinggi** (PO, GRN parsial, *in-transit transfer*, *blind opname*, WAC/FEFO) |
| **Multi-Satuan & Harga Grosir** | Baik (via konversi/bundling) | Sangat Baik (multi-satuan & multi-level harga) | Baik (varian & grosir) | Terbatas untuk skema grosir kompleks | Lemah (orientasi F&B/ritel standar) | **Native Core** (1 SKU N-UoM integer base unit + harga bertingkat qty/tier) |
| **Offline Mode POS** | Terbatas / dominan cloud | Ada (aplikasi Android/Desktop POS) | Ada (aplikasi native/Android) | Ada (Android/iPad app) | Ada (Android/iOS app) | **Web/PWA Offline-First penuh** (IndexedDB + queue + auto-sync, lintas OS tanpa install APK) |
| **Kepatuhan PPN PMK 131/2024** | Dukungan PPN standar | Sangat kuat (Coretax & e-Faktur ready) | Dukungan tarif pajak standar | Dukungan tarif pajak standar | Dukungan pajak restoran/PB1 & PPN | **Native Tax Engine** (PPN 12% DPP 11/12 = 11% efektif & 12% PPnBM, Inclusive/Exclusive) |
| **Fleksibilitas Jual Terpisah** | Bundling omnichannel/WMS | Accounting wajib, POS add-on berbayar | POS-first, gudang terikat POS | All-in-one paket | POS-first | **Modular Entitlement**: WMS-only, POS-only, atau Unified Bundle |
| **Estimasi Harga Pasar (IDR)** | Tiered / berdasar volume order & paket | ~Rp268 rb/bln (Accurate Online) + ~Rp277 rb/bln (POS add-on) | ~Rp140 rb – Rp500 rb+/bln per outlet | ~Rp149 rb – Rp599 rb+/bln | ~Rp250 rb – Rp500 rb+/bln per outlet | Kompetitif SaaS per modul/outlet (modular pricing) |

### 2.2 Benchmark Arsitektur Global

1. **Shopify & Shopify POS:** Menggunakan satu *central inventory engine* dengan konsep `Location` (gudang & toko fisik diperlakukan sebagai entitas lokasi yang seragam). POS berjalan sebagai klien teroptimasi dengan cache lokal dan menyinkronkan mutasi ke core inventory.
2. **Odoo (Modular Monolith / Addons Architecture):** Seluruh modul (`stock`, `purchase`, `point_of_sale`) berbagi satu core database PostgreSQL dan model `stock.move` / `stock.quant`, tetapi setiap modul dapat diinstal atau dinonaktifkan secara independen per *workspace*.
3. **Square:** Memisahkan UI terminal POS yang ringan dan tahan putus koneksi dari API Inventory/Catalog berbasis event, dengan *idempotency key* ketat pada setiap pembayaran dan mutasi stok.

### 2.3 Strategic White Space untuk Stockvera

Dari riset di atas, celah pasar yang belum tergarap optimal di Indonesia adalah:
- **POS Web/PWA yang benar-benar Offline-First dan cepat dengan Keyboard + Barcode Scanner** untuk kasir minimarket/grosir yang memakai PC Windows/Linux/Chromebook/Tablet bekas, tanpa terkunci pada iPad atau Android berbayar khusus.
- **Native Multi-UoM + Wholesale Tier Pricing di POS** yang langsung terhubung ke **WMS Profesional** (penerimaan parsial, *in-transit* surat jalan antar gudang-toko, *blind stock opname*).
- **Keterbukaan Ekosistem:** Tenant yang baru membeli modul WMS tetap bisa menghubungkan POS lama mereka melalui **Public REST API + Webhook**, dan nantinya bisa migrasi ke Stockvera POS hanya dengan menyalakan *entitlement* tanpa migrasi data ulang.

---

## 3. Architecture Decision Records (ADR)

### ADR-001: Terpisah vs Built-In vs Composable Modular Monolith

* **Konteks:** User menanyakan apakah sistem Gudang (WMS) dan POS sebaiknya dibuat terpisah namun terhubung & sinkron, atau *built-in* menjadi satu sistem.
* **Opsi yang Dievaluasi:**
  1. **Opsi A — Built-In Monolith Ketat (All-in-One):** Satu codebase, satu DB, satu aplikasi UI untuk gudang dan kasir.
  2. **Opsi B — Dua Sistem & Dua Database Terpisah + Sync API:** Aplikasi WMS (DB WMS) dan aplikasi POS (DB POS) berdiri sendiri, berkomunikasi via REST API/Message Broker untuk menyamakan master data dan stok.
  3. **Opsi C — Composable Modular Monolith + Unified Stock Ledger + Decoupled Clients (Dipilih):** Satu backend Go terstruktur atas *Bounded Context* modular dengan satu PostgreSQL SSOT (`inventory` ledger), modul dapat dinyalakan/dimatikan per tenant melalui *Entitlement Engine*, klien dipisah secara fisik (Backoffice/WMS App vs Offline-First POS PWA), serta tetap menyediakan Public API & Webhook.

#### Matriks Perbandingan Skor (Skala 1–5, 5 = Terbaik)

| Kriteria Penilaian | Bobot | Opsi A: Built-In Ketat | Opsi B: 2 Sistem Terpisah | Opsi C: Composable Modular Monolith |
| :--- | :---: | :---: | :---: | :---: |
| **Akurasi & Konsistensi Stok (Anti-Drift)** | 25% | 5 (1,25) | 2 (0,50) | **5 (1,25)** |
| **Kecepatan & Biaya Development Awal** | 20% | 5 (1,00) | 2 (0,40) | **4 (0,80)** |
| **Fleksibilitas Bisnis (Jual Terpisah/Bundling)** | 20% | 1 (0,20) | 5 (1,00) | **5 (1,00)** |
| **Ketahanan Offline & UX Kasir** | 15% | 2 (0,30) | 4 (0,60) | **5 (0,75)** |
| **Kemudahan Konek ke Sistem Eksternal** | 10% | 2 (0,20) | 5 (0,50) | **5 (0,50)** |
| **Maintainability & Evolusi Skala** | 10% | 2 (0,20) | 4 (0,40) | **4 (0,40)** |
| **Total Skor Tertimbang** | **100%** | **3,15** | **3,40** | **4,70 (Terbaik)** |

* **Keputusan:** Memilih **Opsi C (Composable Modular Monolith + Unified Stock Ledger + Decoupled Clients)**.
* **Cara Kerja untuk Semua Skenario Bisnis:**
  - **Jika Tenant hanya berlangganan Gudang (WMS Standalone):** UI POS disembunyikan, endpoint `/v1/pos/*` mengembalikan `403 Module Not Entitled`. Tenant tetap memiliki **Public API & Webhook** untuk memotong/mengecek stok dari POS pihak ketiga.
  - **Jika Tenant hanya berlangganan POS (POS Standalone):** Tenant otomatis mendapat 1 lokasi tipe `STORE` bawaan. Modul PO/Transfer antar gudang/Bin-location kompleks disembunyikan, namun setiap penjualan POS tetap mencatat *ledger* di engine yang sama sehingga kapan pun tenant *upgrade* ke paket Unified, histori kartu stok & HPP sudah utuh tanpa migrasi!
  - **Jika Tenant berlangganan Unified (WMS + POS):** Kedua modul aktif penuh, berbagi `products`, `product_uoms`, `price_tiers`, dan `stock_ledger` secara ACID real-time.
* **Trigger Ekstraksi ke Microservices (Anti-Premature Optimization):** Modul tetap berada dalam satu binary Go hingga salah satu ambang batas berikut terlewati:
  1. Throughput puncak melewati **3.000–5.000 TPS** di mana beban analitik/WMS mulai memengaruhi latensi checkout POS meski sudah dipisah *read-replica*.
  2. Ukuran tim engineering melewati **20–25 developer** sehingga terjadi *merge conflict* dan *release bottleneck* lintas domain.
  3. Regulasi atau kebutuhan kepatuhan menuntut isolasi runtime/deployment fisik khusus untuk modul pembayaran/akuntansi.

---

### ADR-002: Strategi Isolasi Multi-Tenancy

* **Opsi:**
  1. *Database-per-Tenant:* Isolasi fisik maksimal, tetapi biaya koneksi pool (PgBouncer), migrasi skema (1.000 tenant = 1.000 migrasi), dan biaya infra sangat tinggi untuk SaaS retail UMKM/menengah.
  2. *Schema-per-Tenant:* Isolasi namespace lebih baik, tetapi tetap menyulitkan migrasi ribuan skema di PostgreSQL serta membebani katalog sistem (`pg_class`, plan cache).
  3. *Shared Database + `tenant_id` + PostgreSQL Row-Level Security (RLS) (Dipilih):* Seluruh tabel transaksional dan master memiliki kolom `tenant_id UUID NOT NULL`.
* **Keputusan:** **Shared Database dengan PostgreSQL RLS (`ENABLE` + `FORCE ROW LEVEL SECURITY`)**.
* **Aturan Implementasi Wajib:**
  - Role database yang dipakai aplikasi **dilarang keras** berstatus `SUPERUSER` atau memiliki atribut `BYPASSRLS`.
  - Setiap HTTP request terautentikasi wajib membuka transaksi DB (atau set di awal koneksi pool-scoped txn) dan menjalankan `SET LOCAL app.current_tenant_id = '<uuid>'`.
  - Kebijakan RLS (`USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)`) bertindak sebagai sabuk pengaman tingkat database bila developer lupa menulis `WHERE tenant_id = ...` di query SQL.
  - Untuk tenant *Enterprise* di masa depan yang menuntut isolasi fisik, arsitektur `Cell/Shard` dapat ditambahkan melalui routing layer tanpa mengubah skema tabel.

---

### ADR-003: Metode Akuntansi Stok & HPP (COGS)

* **Konteks:** Banyak aplikasi kasir menyimpan stok hanya sebagai satu angka `qty` yang langsung di-`UPDATE stock = stock - 1`. Pendekatan ini tidak bisa diaudit, rentan *lost update*, dan tidak bisa menghitung HPP secara akurat ketika harga beli supplier naik-turun.
* **Keputusan:**
  1. **Append-Only Immutable Stock Ledger (`stock_ledger`):** Setiap perubahan stok (Receiving PO, Transfer Out, Transfer In, Penjualan POS, Retur, Opname, Adjustment) **hanya boleh melakukan `INSERT`** catatan mutasi baru (positif atau negatif) dengan referensi dokumen asal. Data di `stock_ledger` tidak pernah di-`UPDATE` atau di-`DELETE`. Koreksi kesalahan dilakukan lewat jurnal pembalik (*reversal entry*).
  2. **Materialized Balance Snapshot (`stock_balances`):** Diperbarui secara atomik dalam transaksi PostgreSQL yang sama bersama `INSERT` ke `stock_ledger` agar pembacaan stok real-time berkecepatan $O(1)$ dan mendukung row-level locking (`SELECT ... FOR UPDATE`).
  3. **Metode Valuasi HPP Default — Moving Weighted Average Cost (WAC):**
     - Sangat cocok untuk minimarket, retail, dan grosir di Indonesia karena cepat dihitung, tahan terhadap fluktuasi harga beli bertahap, dan diterima luas untuk pelaporan pajak & akuntansi komersial di Indonesia.
     - Formula saat penerimaan barang (*Inbound Receipt*):
       $$\text{WAC}_{\text{baru}} = \frac{(\text{Qty}_{\text{lama}} \times \text{WAC}_{\text{lama}}) + (\text{Qty}_{\text{masuk}} \times \text{HargaBeliNet}_{\text{perBaseUnit}})}{\text{Qty}_{\text{lama}} + \text{Qty}_{\text{masuk}}}$$
     - Saat penjualan (*Outbound*), nilai HPP diambil dari $\text{Qty}_{\text{keluar}} \times \text{WAC}_{\text{saat\_itu}}$ (disimpan permanen di `sales_order_items.cogs_unit_amount` dan `stock_ledger.unit_cost`) sehingga laporan laba rugi historis tidak pernah berubah meskipun harga beli besok naik.
  4. **Extensibility ke FIFO / FEFO:** Tabel `stock_batches` disediakan sejak desain skema awal agar produk bertanggal kedaluwarsa (*expiry date*, mis. susu, obat, snack) dapat mengaktifkan layer FEFO (*First-Expired, First-Out*) per SKU tanpa mengubah kontrak API ledger.

---

### ADR-004: Pemilihan Tech Stack (Go + PostgreSQL 17 + Redis 7 + Next.js PWA)

* **Backend — Go 1.24+ (Modular Monolith):**
  - *Alasan:* Performa tinggi dengan footprint memori rendah (1 pod 512MB sanggup menangani ribuan request/detik), konkurensi native (*goroutines*) ideal untuk *outbox worker*, *webhook dispatcher*, dan *bulk sync processing*.
  - *Tooling Terpilih:* `chi/v5` (HTTP router idiomatis ringan), `pgx/v5` (driver PostgreSQL tercepat dengan dukungan binary protocol & batch), `sqlc` (compile-time type-safe SQL tanpa overhead ORM berat), `goose` (versioned SQL migrations), `log/slog` (structured JSON logging).
* **Database — PostgreSQL 17:**
  - *Alasan:* Dukungan native **Row-Level Security (RLS)**, ACID transactions kuat, `SELECT ... FOR UPDATE` yang matang, partial indexes, JSONB untuk metadata fleksibel/payload webhook, dan range partitioning untuk `stock_ledger` yang terus tumbuh.
* **Cache & Pub/Sub — Redis 7:**
  - *Alasan:* Rate limiting API & tenant, blacklist/revokasi refresh token, cache entitlement paket langganan tenant, dan *pub/sub* untuk notifikasi status QRIS real-time via Server-Sent Events (SSE) ke terminal POS.
* **Frontend — Monorepo Next.js 15 (React 19) + TypeScript + Tailwind + shadcn/ui:**
  - *Alasan:* Berbagi kontrak tipe data (`packages/contracts`) antara Backoffice WMS dan POS PWA. Untuk **POS PWA**, kombinasi **Dexie.js (IndexedDB)** + **Serwist (Service Worker)** memungkinkan kasir beroperasi 100% lokal (pencarian 50.000 SKU < 50 ms, checkout < 3 detik) walaupun internet mati berhari-hari.
* **Hardware Bridge — WebUSB / WebSerial + Go Local Print Bridge:**
  - *Alasan:* Browser Chrome/Edge desktop mendukung WebUSB/WebSerial untuk cetak ESC/POS langsung ke printer USB/Serial tanpa instalasi tambahan. Untuk printer thermal jaringan (LAN port 9100), Bluetooth klasik, atau browser iOS/Safari, disediakan binary tunggal **Go Local Print Bridge** (< 15 MB) yang berjalan di mesin lokal kasir.

---

## 4. Ringkasan Implikasi Arsitektur

1. **Tidak ada duplikasi master data** antara Gudang dan Kasir karena keduanya membaca dari sumber yang sama (`products`, `product_uoms`, `price_tiers`).
2. **Offline-First di POS adalah pengecualian terkelola**, bukan alasan memisahkan database: POS menyimpan *read-replica lokal* di IndexedDB dan mengirim mutasi melalui antrean idempoten (`POST /v1/sync/push`) ke *Unified Ledger* yang sama.
3. **Kesiapan Integrasi Terbuka:** Karena modul berinteraksi lewat kontrak internal yang bersih, exposing fitur WMS/Inventory ke sistem luar (mis. Shopee/Tokopedia connector atau ERP lain di masa depan) cukup dilakukan lewat `integration` gateway tanpa menyentuh core bisnis.
