# 02 — Product Requirements Document (PRD): Stockvera WMS & POS SaaS

**Versi Dokumen:** 1.0  
**Tanggal:** 14 Desember 2026  
**Target Domain:** Retail, Minimarket, Grosir & Eceran (Multi-Tenant SaaS)  

---

## 1. Product Vision, Goals & North Star Metrics

### 1.1 Visi Produk
Menjadi platform operasional ritel dan grosir paling andal di Indonesia yang menyatukan **manajemen gudang presisi tingkat distributor (WMS)** dan **kasir offline-first berkecepatan tinggi (POS)** dalam satu sumber kebenaran stok (*Single Source of Truth*), sekaligus fleksibel dipakai secara modular (Gudang saja, Kasir saja, atau Keduanya).

### 1.2 Target KPI & Success Metrics (Tahun Pertama)

| Kategori | Metrik (KPI) | Target Operasional | Metode Pengukuran |
| :--- | :--- | :--- | :--- |
| **Kecepatan Kasir** | Waktu checkout rata-rata (3–5 item barcode) | **< 3 detik** dari scan terakhir ke struk tercetak | Telemetry client POS PWA |
| **Pencarian Lokal** | Latensi pencarian SKU / barcode offline (50.000 SKU) | **< 50 ms** (P95) | Performance mark IndexedDB/Dexie |
| **Akurasi Inventori** | Selisih stok fisik vs sistem saat stock opname | **< 0,5%** (Akurasi >= 99,5%) | Laporan variance `stock_opnames` |
| **Ketahanan Offline** | Durasi operasional penuh POS tanpa internet | **>= 72 jam** tanpa kehilangan transaksi | Chaos & E2E offline sync test |
| **Kecepatan Sync** | Waktu sinkronisasi 100 transaksi tertunda saat online | **< 5 detik** | `POST /v1/sync/push` latency |
| **Ketersediaan API** | Uptime backend SaaS & API Gateway | **>= 99,9%** per bulan | Prometheus uptime & health probes |
| **Adopsi Modular** | Konversi upgrade dari single-module ke Unified | **>= 30%** dalam 6 bulan | Billing & entitlement analytics |

---

## 2. SaaS Packaging & Module Entitlement Matrix

Setiap tenant memiliki catatan `tenant_entitlements` & `tenant_subscriptions` yang mengatur paket (**Starter Free Forever**, **14-Day Unified Trial**, **POS Pro**, **WMS Pro**, **Unified Business**, atau **Enterprise** — rincian harga & kuota di [08-brand-identity-i18n-and-pricing.md](./08-brand-identity-i18n-and-pricing.md)), modul, batas lokasi, batas register kasir, dan fitur API yang aktif.

| Fitur / Kapabilitas | **Stockvera Gudang (WMS Standalone)** | **Stockvera Kasir (POS Standalone)** | **Stockvera Unified (WMS + POS)** | **Add-On API Connector** |
| :--- | :---: | :---: | :---: | :---: |
| **Core Catalog (Multi-UoM, Multi-Barcode, Tier Price, PPN)** | Ya | Ya | Ya | - |
| **Immutable Stock Ledger & Kartu Stok** | Ya | Ya (auto per toko) | Ya (lintas gudang & toko) | Read/Write via API |
| **Multi-Warehouse & Rak/Bin Location** | Ya (Unlimited per tier) | Terbatas (1 lokasi toko/tier) | Ya | Ya |
| **Procurement (Supplier, PO, GRN Parsial)** | Ya | Tidak (hanya Quick Stock-In) | Ya | Ya |
| **Stock Transfer Antar Lokasi (`IN_TRANSIT`)** | Ya | Tidak | Ya | Ya |
| **Stock Opname (Cycle Count & Blind Count)** | Ya | Sederhana (per toko) | Ya (Full WMS Opname) | - |
| **POS PWA Offline-First & Shift Kasir** | Tidak | Ya | Ya | - |
| **Dynamic QRIS (Midtrans/Xendit) & Split Payment** | Tidak | Ya | Ya | - |
| **Public REST API Keys & Outgoing Webhooks** | Opsional (Add-On) | Opsional (Add-On) | Termasuk (Kuota Tier) | Ya |

**Aturan Penting Modularitas:**  
Ketika tenant POS-only melakukan *upgrade* ke Unified, sistem cukup mengaktifkan flag `wms_enabled = true` pada `tenant_entitlements`. Seluruh SKU, barcode, harga bertingkat, dan histori `stock_ledger` langsung terbaca di modul WMS tanpa migrasi atau ekspor-impor data.

---

## 3. User Personas & RBAC Permission Matrix

### 3.1 Daftar Persona Utama
1. **SaaS Super Admin (Platform Ops):** Mengelola tenant, paket langganan, entitlement, dan monitoring kesehatan platform (tidak memiliki akses operasional kasir tenant kecuali mode *impersonation* dengan audit log).
2. **Tenant Owner:** Pemilik bisnis; kontrol penuh atas seluruh cabang, gudang, laporan keuangan, pengaturan pajak, user, dan API key.
3. **Finance / Auditor:** Mengakses valuasi stok (WAC), kartu stok, margin kotor, rekonsiliasi kasir, ekspor rekap PPN/Coretax, serta menyetujui selisih opname bernilai besar.
4. **Warehouse Manager:** Mengelola PO, approval penerimaan barang, pengiriman mutasi antar cabang, jadwal stock opname, dan stok minimum.
5. **Warehouse Staff / Picker:** Melakukan *receiving* fisik via scanner, *putaway* ke rak, *picking* mutasi keluar, dan menghitung item saat stock opname (*blind count* tanpa melihat saldo sistem).
6. **Store Manager / Supervisor:** Mengelola outlet retail, menyetujui void/retur/diskon khusus kasir dengan **Supervisor PIN**, menutup hari, dan menerima mutasi barang masuk ke toko.
7. **Cashier (Kasir):** Membuka/menutup shift, melakukan scan & transaksi POS, memproses pembayaran tunai/QRIS/EDC, dan mencetak ulang struk.

### 3.2 Matriks Izin Granular (RBAC)

| Kode Permission | Owner | Finance | WH Manager | WH Staff | Store Mgr | Cashier |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `core.catalog.write` (Ubah SKU/Harga/UoM) | Ya | Tidak | Sebagian (Cost) | Tidak | Tidak | Tidak |
| `core.tax.manage` (Atur PPN & PKP) | Ya | Ya | Tidak | Tidak | Tidak | Tidak |
| `wms.po.create_approve` | Ya | View | Ya | Tidak | Request | Tidak |
| `wms.grn.receive` (Terima barang PO) | Ya | Tidak | Ya | Ya | Ya (Toko) | Tidak |
| `wms.transfer.dispatch_receive` | Ya | View | Ya | Ya | Ya (Outletnya) | Tidak |
| `wms.opname.count` (Input hitung fisik) | Ya | Tidak | Ya | Ya | Ya | Tidak |
| `wms.opname.approve_variance` | Ya | Ya | Batas Nilai | Tidak | Tidak | Tidak |
| `wms.adjustment.post` (Koreksi stok langsung) | Ya | Ya | Batas Nilai | Tidak | Tidak | Tidak |
| `pos.shift.open_close` | Ya | View | Tidak | Tidak | Ya | Ya |
| `pos.checkout.create` | Ya | Tidak | Tidak | Tidak | Ya | Ya |
| `pos.checkout.discount_override` | Ya | Tidak | Tidak | Tidak | **Ya (PIN)** | Batas Tier |
| `pos.checkout.void_or_return` | Ya | Tidak | Tidak | Tidak | **Ya (PIN)** | Request PIN |
| `fin.reports.margin_and_valuation` | Ya | Ya | Cost Only | Tidak | Outlet Only | Tidak |
| `int.apikey_webhook.manage` | Ya | Tidak | Tidak | Tidak | Tidak | Tidak |

---

## 4. Detailed Functional Requirements

### 4.1 Core Domain (`FR-CORE`)

#### `FR-CORE-01`: Multi-Outlet & Multi-Warehouse Topology
- **User Story:** Sebagai Owner, saya ingin memisahkan entitas `WAREHOUSE` (gudang penyimpanan/distribusi) dan `STORE` (outlet kasir) dalam satu akun perusahaan agar alur barang dari gudang pusat ke cabang tercatat rapi.
- **Aturan Bisnis:**
  - Setiap lokasi memiliki `code`, `name`, `location_type` (`WAREHOUSE`, `STORE`, `VIRTUAL_TRANSIT`), alamat, dan status aktif.
  - Lokasi `STORE` dapat memiliki >= 1 `registers` (terminal kasir POS).
- **Acceptance Criteria:**
  - Tenant dapat membuat minimal 1 lokasi saat onboarding.
  - Mutasi antar lokasi wajib melewati dokumen transfer atau penjualan; tidak ada pemindahan stok diam-diam.

#### `FR-CORE-02`: Katalog Produk, Multi-Satuan (Multi-UoM) & Multi-Barcode
- **User Story:** Sebagai Admin Gudang & Kasir, saya ingin 1 produk memiliki beberapa satuan (mis. `PCS` sebagai *base unit*, `PACK` = 6 PCS, `DUS` = 24 PCS) masing-masing dengan barcode sendiri dan harga sendiri, namun stoknya selalu dihitung dalam satu saldo terpadu.
- **Aturan Bisnis:**
  - Setiap produk memiliki tepat satu **Base UoM** (`conversion_to_base = 1`, misal `PCS` atau `GRAM`/`KG` untuk produk curah).
  - Satuan turunan (`PACK`, `LUSIN`, `DUS`, `SAK`) menyimpan `conversion_to_base` presisi (misal `12.0000` atau `24.0000`).
  - Setiap `(product_id, uom_id)` dapat memiliki banyak barcode (`product_barcodes`), misalnya barcode pabrik untuk Dus dan barcode internal toko untuk Pcs.
  - Penjualan 1 `DUS` (konversi 24) secara otomatis memotong `24` pada `stock_balances` dalam *base unit*.
  - Produk dapat memiliki flag `track_expiry` (untuk Batch/FEFO di masa depan/fase 2) dan `allow_decimal_qty` (untuk barang timbangan seperti gula/beras curah).
- **Acceptance Criteria:**
  - Scan barcode `8991002100024` (barcode Dus) di kasir langsung menambahkan `1 DUS` ke keranjang dan memotong 24 Base Unit saat checkout.
  - Barcode tidak boleh duplikat dalam satu tenant yang sama (validasi uniqueness DB).

#### `FR-CORE-03`: Harga Bertingkat (Wholesale Tiered Pricing) & Customer Group
- **User Story:** Sebagai pemilik grosir-eceran, saya ingin harga per satuan otomatis turun jika pelanggan membeli dalam jumlah banyak atau terdaftar sebagai pelanggan grosir/member.
- **Aturan Bisnis:**
  - Setiap `(product_uom_id)` memiliki harga dasar (`base_selling_price`) dan daftar opsional `price_tiers` berdasarkan:
    - `customer_group_id` (NULL = berlaku untuk semua/walk-in, atau spesifik misal `RESELLER`, `GROSIR`).
    - `min_qty` (kuantitas minimum dalam UoM tersebut, misal `1`, `6`, `12`).
    - `valid_from` & `valid_until` (opsional untuk harga promo terjadwal).
  - **Aturan Resolusi Harga Deterministik:** Ambil harga dengan prioritas: (1) Kecocokan `customer_group_id` spesifik lebih tinggi dari `NULL`; (2) `min_qty` terbesar yang `<= qty_cart`; (3) Jika tidak ada tier, gunakan `base_selling_price`.
- **Acceptance Criteria:**
  - Kasir mengubah qty dari `5 Pcs` ke `6 Pcs` -> harga satuan di keranjang langsung berubah otomatis dari Rp5.000 menjadi Rp4.750 tanpa input manual.

#### `FR-CORE-04`: Tax Engine PPN Indonesia (PMK 131/2024 & Non-PKP)
- **User Story:** Sebagai Finance/Owner yang berstatus PKP maupun Non-PKP, saya ingin sistem menghitung PPN secara akurat sesuai regulasi Indonesia terbaru.
- **Aturan Bisnis:**
  - Mendukung profil pajak per produk (`tax_profiles`):
    1. `EXEMPT` / Non-PKP (0% — misal tenant belum PKP atau bahan pokok bebas PPN).
    2. `PPN_GENERAL` (Tarif Undang-Undang 12% dengan **DPP Nilai Lain 11/12** = tarif efektif **11%** untuk barang retail umum sesuai PMK 131/2024).
    3. `PPN_LUXURY` (Tarif **12%** penuh untuk barang mewah terkena PPnBM).
  - Mendukung mode harga jual **Tax-Inclusive** (harga rak sudah termasuk PPN, umum di minimarket Indonesia) dan **Tax-Exclusive** (PPN ditambahkan di atas subtotal, umum di grosir B2B).
  - **Rumus Pembulatan Presisi (IDR):**
    - Jika *Tax-Inclusive* pada `PPN_GENERAL` (efektif 11%):  
      $$\text{DPP Efektif} = \text{Round}\left(\frac{\text{HargaInclusive}}{1.11}, 2\right), \quad \text{PPN} = \text{HargaInclusive} - \text{DPP Efektif}$$
      Untuk pelaporan Faktur Pajak / Coretax yang membutuhkan *DPP Nilai Lain* ($\frac{11}{12} \times \text{HargaJualDasar}$) dan tarif $12\%$: sistem menyimpan baik `dpp_amount`, `dpp_other_value_amount`, maupun `tax_amount` sehingga total bayar pelanggan tetap presisi tanpa selisih 1 rupiah.
- **Acceptance Criteria:**
  - Struk PKP menampilkan ringkasan DPP dan PPN secara jelas; transaksi Non-PKP tidak menampilkan/memungut PPN.

---

### 4.2 Warehouse Management System (`FR-WMS`)

#### `FR-WMS-01`: Supplier & Purchase Order (PO)
- **User Story:** Sebagai Warehouse Manager, saya ingin membuat PO ke supplier dengan satuan beli (misal Dus) dan melacak status pemenuhan barang.
- **Aturan Bisnis:** Status PO: `DRAFT` -> `SUBMITTED` -> `APPROVED` -> `PARTIALLY_RECEIVED` -> `COMPLETED` / `CANCELLED`. Mendukung multi-UoM saat pemesanan dan estimasi biaya angkut/diskon faktur beli.

#### `FR-WMS-02`: Goods Receipt Note (GRN) & Penerimaan Parsial
- **User Story:** Sebagai Staff Gudang, saya ingin menerima barang kiriman supplier meskipun baru datang sebagian, serta memvalidasi jumlah fisik via barcode scanner.
- **Aturan Bisnis:**
  - Satu PO dapat memiliki beberapa GRN (*partial receiving*).
  - Saat GRN di-posting (*Posted*), sistem wajib dalam satu transaksi ACID:
    1. Mengonversi `qty_received` ke *Base Unit*.
    2. Menghitung ulang **Moving Weighted Average Cost (WAC)** pada `stock_balances`.
    3. Menulis catatan positif ke `stock_ledger`.
    4. Memperbarui `qty_received` pada item PO dan status PO.
  - Jika ada biaya tambahan pengiriman (*landed cost*), dialokasikan proporsional ke nilai barang diterima.
- **Acceptance Criteria:**
  - Penerimaan 10 Dus @Rp120.000 (1 Dus = 12 Pcs) menambah `120` base unit dan memperbarui WAC sesuai rumus di ADR-003.

#### `FR-WMS-03`: Lokasi Rak / Bin (Opsional per Gudang)
- **Aturan Bisnis:** Gudang dapat mengaktifkan `use_bin_locations = true`. Barang masuk dapat ditempatkan ke kode rak/lorong (misal `A-01-02`), sedangkan toko retail kecil dapat menonaktifkan fitur bin agar operasional tetap ringkas.

#### `FR-WMS-04`: Stock Transfer Antar Gudang & Outlet (`IN_TRANSIT`)
- **User Story:** Sebagai Manager Gudang, saya ingin mengirim stok ke outlet dengan surat jalan resmi dan memastikan stok tidak "hilang" ataupun tercatat ganda selama perjalanan.
- **Aturan Bisnis:**
  - Siklus status: `DRAFT` -> `APPROVED` -> `IN_TRANSIT` (stok lokasi asal berkurang dan dicatat sebagai saldo transit) -> `RECEIVED` / `PARTIALLY_RECEIVED` / `DISPUTED` (stok lokasi tujuan bertambah sesuai jumlah yang benar-benar diterima).
  - Selisih antara `qty_shipped` dan `qty_received` (misal barang pecah di jalan) harus dicatat dengan *reason code* (`DAMAGED_IN_TRANSIT`, `SHORT_SHIPPED`) sebelum dokumen ditutup agar neraca ledger tetap seimbang 100%.

#### `FR-WMS-05`: Stock Opname / Cycle Count
- **User Story:** Sebagai Warehouse/Store Manager, saya ingin staf melakukan hitung fisik tanpa melihat angka stok komputer (*blind count*) agar hasil opname jujur.
- **Aturan Bisnis:**
  - Mode `BLIND` (default) menyembunyikan `system_qty` dari tampilan petugas hitung.
  - Mendukung penghitungan parsial per rak, per kategori, atau seluruh gudang.
  - Ketika opname selesai dihitung, Manager/Finance meninjau selisih (`variance_qty = counted_qty - system_qty`, beserta estimasi nilai Rupiah `variance_qty * current_wac`).
  - Hanya setelah **Approval**, sistem mem-posting jurnal penyesuaian ke `stock_ledger` menggunakan snapshot stok terbaru atau mengunci transaksi pada jendela *cut-off*.

#### `FR-WMS-06`: Stock Adjustment & Reorder Point Alert
- Penyesuaian manual untuk barang rusak (`DAMAGED`), kedaluwarsa (`EXPIRED`), hilang (`LOST`), atau sampel (`PROMO_SAMPLE`), wajib disertai `reason_code` dan catatan audit.
- Reorder Point: Setiap `(product_id, location_id)` dapat menyimpan `min_stock` & `max_stock` untuk memunculkan alert stok menipis dan rekomendasi jumlah PO.

---

### 4.3 Point of Sale (`FR-POS`)

#### `FR-POS-01`: Register Binding & Shift Management
- **User Story:** Sebagai Kasir, saya membuka shift dengan mencatat modal awal laci kasir, dan menutup shift dengan menghitung uang fisik secara jujur (*blind close*).
- **Aturan Bisnis:**
  - Satu terminal POS terikat pada 1 `register_id` di 1 `location_id`.
  - Kasir tidak bisa melakukan checkout sebelum membuka shift (`OPEN`).
  - Mendukung `CASH_IN` (tambah modal pecahan) dan `CASH_OUT` (pengambilan kas/setor brankas/biaya operasional kecil) selama shift berjalan.
  - **Blind Close Shift:** Saat tutup shift, kasir memasukkan jumlah uang fisik yang dihitung (`actual_cash_counted`) sebelum sistem menampilkan `expected_cash` dan selisihnya (`cash_variance`).
  - Menghasilkan **X-Report** (ringkasan berjalan tanpa menutup shift) dan **Z-Report** (laporan final penutupan shift).

#### `FR-POS-02`: Fast Checkout, Multi-UoM Switcher & Hold Cart
- **Aturan Bisnis:**
  - Input pencarian/scan selalu *auto-focus* sehingga kasir bisa langsung scan beruntun tanpa menyentuh mouse.
  - Jika kasir men-scan barcode produk yang sama berulang kali, qty item tersebut otomatis bertambah (`+1`).
  - Kasir dapat mengubah satuan item di keranjang (mis. dari `PCS` ke `DUS`) via shortcut `F3` atau klik badge satuan; sistem otomatis mengevaluasi ulang harga dasar & `price_tiers`.
  - **Hold / Park Cart:** Kasir dapat menahan transaksi pelanggan yang tertinggal barang di rak (hingga maksimal 10 parked carts lokal), melayani pelanggan berikutnya, lalu memanggil kembali keranjang tersebut.

#### `FR-POS-03`: Diskon, Promo & Pembulatan Tunai
- Mendukung diskon per item (% atau nominal Rp) dan diskon seluruh struk (% atau nominal Rp), dibatasi oleh plafon role kasir; melebihi batas memerlukan **Supervisor PIN Override**.
- Mendukung pembulatan tunai (misal kelipatan Rp100 untuk kembalian uang fisik jika diaktifkan tenant) yang dicatat terpisah pada kolom `rounding_amount`.

#### `FR-POS-04`: Multi-Payment & Split Payment
- Mendukung metode pembayaran:
  1. **Tunai (`CASH`):** Menghitung kembalian otomatis + mengirim perintah buka laci kasir (*cash drawer kick*).
  2. **Dynamic QRIS (`QRIS_DYNAMIC`):** Terintegrasi Midtrans/Xendit (hanya aktif saat POS Online); layar menampilkan QR code nominal eksak, status ter-update otomatis via SSE/Webhook tanpa refresh manual.
  3. **Static QRIS (`QRIS_STATIC`) & EDC/Transfer (`CARD_EDC`, `BANK_TRANSFER`):** Kasir memverifikasi mutasi/struk EDC dan memasukkan nomor referensi/approval code (berfungsi baik saat online maupun offline).
  4. **Tempo / Piutang (`CREDIT_TERMS`):** Khusus pelanggan terdaftar (grosir/B2B) dengan batas kredit (`credit_limit`).
  5. **Split Payment:** 1 transaksi dapat dibayar kombinasi (mis. Rp100.000 Tunai + sisa Rp45.500 QRIS/Debit).

#### `FR-POS-05`: Retur Penjualan & Void Transaksi
- **Void** (pembatalan penuh transaksi hari/shift berjalan) dan **Retur** (pengembalian sebagian atau seluruh item setelah transaksi selesai) wajib meminta **Supervisor PIN**.
- Saat retur, kasir wajib memilih kondisi barang:
  - `RESTOCKABLE` -> menambah kembali saldo `stock_balances` & menulis entri positif ke `stock_ledger`.
  - `DAMAGED` -> masuk ke akun kerugian/barang rusak tanpa menambah stok layak jual.

#### `FR-POS-06`: Cetak Struk ESC/POS & Periferal
- Mendukung kertas thermal **58mm (32 karakter/baris)** dan **80mm (48 karakter/baris)**.
- Jalur cetak primer via **WebUSB / WebSerial**, jalur sekunder via **Go Local Print Bridge** (untuk printer LAN port 9100 / Bluetooth / iOS), serta fallback PDF print browser.
- Mendukung cetak ulang struk (*Reprint Receipt*) dengan watermark `"COPY / CETAK ULANG"` agar tidak disalahgunakan.

---

### 4.4 Laporan, Keuangan & Analitik (`FR-FIN`)

1. **Kartu Stok (Stock Card):** Riwayat lengkap pergerakan masuk/keluar/saldo akhir per SKU per lokasi lengkap dengan nomor dokumen referensi dan user pelaksana.
2. **Valuasi Persediaan (Inventory Valuation):** Total nilai aset barang per gudang/outlet berdasarkan WAC saat ini.
3. **Laporan Penjualan & Margin Kotor:** Omzet bruto, diskon, retur, omzet bersih, HPP/COGS, dan laba kotor per hari, per kasir, per outlet, per kategori, dan per SKU.
4. **Rekonsiliasi Shift Kasir:** Ringkasan modal awal, penjualan per metode bayar, kas masuk/keluar, dan selisih setoran kasir.
5. **Analisis ABC & Perputaran Stok:** Klasifikasi item Fast Moving (A), Moderate (B), Slow/Dead Stock (C) + estimasi hari persediaan (*Days of Inventory*).
6. **Rekap Pajak PPN (Siap Coretax):** Daftar transaksi harian/bulanan dengan rincian DPP, DPP Nilai Lain (11/12), dan PPN 12% untuk memudahkan pelaporan SPT Masa PPN oleh akuntan/pengguna PKP.

---

### 4.5 Integrasi & Onboarding (`FR-INT`)

1. **Public REST API & API Keys:** Tenant dapat membuat API Key ber-scope (`inventory:read`, `inventory:write`, `catalog:read`, `orders:read`) lengkap dengan rotasi key.
2. **Outgoing Webhooks:** Notifikasi event real-time (`stock.updated`, `stock.low`, `sales.created`, `transfer.received`) bertanda tangan **HMAC-SHA256** dengan retry eksponensial.
3. **Bulk Import/Export Excel & CSV:** Template siap pakai untuk impor ribuan SKU, multi-satuan, barcode, harga bertingkat, dan saldo stok awal saat onboarding toko baru.

---

## 5. Non-Functional Requirements (NFR)

| Aspek | Standar / Spesifikasi Wajib |
| :--- | :--- |
| **Performa API** | Endpoint checkout & sync push P95 **< 150 ms**; query laporan kompleks P95 **< 1.000 ms**. |
| **Presisi Numerik** | Seluruh nominal uang IDR menggunakan tipe desimal tetap `NUMERIC(18,2)` di DB dan integer/decimal library (mis. `shopspring/decimal`) di Go — **nol floating-point error**. |
| **Kapasitas Offline POS** | IndexedDB menampung hingga **50.000 SKU**, **100.000 barcode**, dan **5.000 transaksi offline tertunda** per terminal tanpa lag UI. |
| **Keamanan & Isolasi** | TLS 1.3 untuk seluruh lalu lintas; PostgreSQL RLS aktif & dipaksa (`FORCE ROW LEVEL SECURITY`); password hash Argon2id; PIN supervisor di-hash terpisah + rate-limit brute force. |
| **Auditabilitas** | Setiap perubahan harga, stok, void, retur, login, dan perubahan hak akses tercatat di `audit_logs` beserta `actor_id`, `ip_address`, `device_id`, dan `before/after` snapshot. |
| **Lokalisasi** | **English (`en`) sebagai bahasa default** dengan **Bahasa Indonesia (`id`) built-in Day 1**; bahasa struk dapat diatur terpisah per lokasi; timezone per lokasi/tenant (mis. `Asia/Jakarta`, `UTC`, `Asia/Singapore`). |

---

## 6. Scope Boundaries: MVP (v1.0) vs Phase 2 vs Future

| Kategori Fitur | **v1.0 — MVP Launch** | **v1.5 — Expansion** | **v2.0 — Future / Out-of-Scope Awal** |
| :--- | :--- | :--- | :--- |
| **Core & Katalog** | Multi-tenant, Multi-lokasi, Multi-UoM, Multi-barcode, Tier Price, PPN PMK 131/2024 | Varian Produk (Ukuran/Warna), Customer Loyalty & Poin | Manajemen Produksi / Manufaktur (BOM bertingkat) |
| **WMS** | Supplier, PO, GRN parsial, Rak/Bin opsional, Transfer `IN_TRANSIT`, Blind Opname, Adjustment, WAC | Batch & Expiry Date (FEFO), Picklist wave optimization | Integrasi Courier 3PL Resi Otomatis (JNE/J&T) |
| **POS** | PWA Offline-First, Shift/Blind Close, Tunai/Static QRIS/EDC/Split, Dynamic QRIS Midtrans/Xendit, ESC/POS Print | Piutang Pelanggan & Pembayaran Cicilan Tempo, Promo Mix-and-Match / Buy X Get Y | F&B Kitchen Display System (KDS), Table Management & Bill Split Meja |
| **Integrasi & Keuangan** | Kartu Stok, Valuasi WAC, Margin Kotor, Rekap PPN, CSV/Excel Import, Public API & Webhook dasar | Integrasi sinkronisasi Marketplace (Shopee/Tokopedia/TikTok) | Full General Ledger Double-Entry Accounting (Neraca, Arus Kas, Jurnal Umum) |
