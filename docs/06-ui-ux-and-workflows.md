# 06 — Operational Workflows & UI/UX Design Blueprint

**Proyek:** Stockvera — Composable Multi-Tenant WMS & Offline-First POS SaaS  

---

## 1. Siklus Operasional End-to-End

### 1.1 Siklus Procurement -> Receiving (GRN) -> Stock Ledger & WAC

```mermaid
sequenceDiagram
    actor WHMgr as Warehouse Manager
    actor WHStaff as Warehouse Staff
    participant WMS as Backoffice WMS
    participant Inv as Inventory Ledger (ACID)

    WHMgr->>WMS: Buat PO (10 Dus @Rp120.000) & Approve
    Note over WHStaff,WMS: Truk supplier tiba dengan pengiriman parsial (6 Dus)
    WHStaff->>WMS: Scan SKU & Input GRN #1 (6 Dus)
    WHStaff->>WMS: Klik "Post GRN"
    WMS->>Inv: Lock stock_balances -> Konversi 6 Dus = 72 Pcs
    Inv->>Inv: Hitung WAC Baru + Insert stock_ledger (GRN_IN +72)
    Inv-->>WMS: PO Status otomatis menjadi PARTIALLY_RECEIVED
```

### 1.2 State Machine Mutasi Stok Antar Lokasi (`stock_transfers`)

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> APPROVED : Manager Setuju
    DRAFT --> CANCELLED : Dibatalkan
    APPROVED --> IN_TRANSIT : Gudang Asal Kirim (Stok Asal -, Transit +)
    IN_TRANSIT --> RECEIVED : Toko Tujuan Terima 100% (Transit 0, Toko +)
    IN_TRANSIT --> PARTIALLY_RECEIVED : Terima Sebagian / Barang Kurang
    PARTIALLY_RECEIVED --> DISPUTED : Selisih Pecah/Hilang -> Catat TRANSFER_LOSS
    DISPUTED --> RECEIVED : Investigasi Selesai & Ledger Seimbang
```

### 1.3 Siklus POS Kasir & Pembayaran Dynamic QRIS

```mermaid
flowchart TD
    A["Buka Shift (Input Modal Awal Kasir)"] --> B["Layar Kasir Siap (Auto-Focus Scanner)"]
    B --> C["Scan Barcode / Cari SKU / F1"]
    C --> D["Evaluasi Satuan (Dus/Pack/Pcs) & Tier Price Otomatis"]
    D --> E{"Tambah Barang Lagi?"}
    E -- "Ya" --> C
    E -- "Tidak (Tekan F8 Bayar)" --> F{"Pilih Metode Bayar"}
    F -- "Tunai / EDC / Static QRIS" --> G["Simpan ke IndexedDB + Antrean Sync"]
    F -- "Dynamic QRIS (Hanya Online)" --> H["API Midtrans/Xendit -> Tampil QR"]
    H --> I["SSE Stream Menunggu Payment Succeeded"]
    I --> G
    G --> J["Cetak Struk Thermal ESC/POS + Kick Cash Drawer"]
    J --> B
    B --> K["Akhir Shift: Blind Close (Input Uang Fisik)"]
    K --> L["Tampilkan Selisih Kas + Cetak Z-Report"]
```

### 1.4 Siklus Stock Opname (`stock_opnames`)

```mermaid
stateDiagram-v2
    [*] --> COUNTING : Buat Sesi Opname (Default Blind Mode)
    COUNTING --> REVIEW_VARIANCE : Staff Selesai Hitung Fisik
    REVIEW_VARIANCE --> COUNTING : Minta Hitung Ulang Item Mencurigakan
    REVIEW_VARIANCE --> APPROVED : Finance/Manager Setujui Selisih
    APPROVED --> [*] : Post OPNAME_ADJ ke stock_ledger
```

---

## 2. Rancangan Layout & Ergonomi Layar Kunci

### 2.1 Layar Kasir POS PWA (`apps/pos`)

Layar kasir dirancang untuk **kecepatan tinggi tanpa mouse** (*keyboard-first & touch-friendly* untuk layar 10"–15" maupun monitor desktop):

```text
+---------------------------------------------------------------------------------+
| [Stockvera POS] Outlet: Toko A | Kasir: Budi (Shift #04) | [ONLINE ● | Sync: 0] [X]  |
+---------------------------------------+-----------------------------------------+
| [ Scan Barcode / Ketik Nama SKU (F1) ]| KERANJANG TRANSAKSI (#1 Active | Hold:2)|
|---------------------------------------|-----------------------------------------|
| Kategori: [Semua] [Minuman] [Sembako] | 1. Minyak Goreng 1L           [Hapus]   |
|                                       |    Satuan: [PCS v] (F3) | Qty: [- 6 +]  |
| +----------+ +----------+ +----------+|    Tier Grosir >=6 aktif! @Rp13.500     |
| | Indomie  | | Minyak 1L| | Gula 1Kg ||    Subtotal:                 Rp81.000   |
| | Goreng   | | Rp14.000 | | Rp16.500 ||-----------------------------------------|
| | Rp3.100  | | Stok: 19 | | Stok: 45 || 2. Indomie Goreng                       |
| +----------+ +----------+ +----------+|    Satuan: [DUS v] (40 pcs) | Qty: [1]  |
|                                       |    @Rp112.000                           |
| +----------+ +----------+ +----------+|    Subtotal:                Rp112.000   |
| | Kopi Ssc | | Susu UHT | | Teh Botol||-----------------------------------------|
| | Rp1.500  | | Rp6.000  | | Rp4.000  || Pelanggan: [Walk-in / Umum      (F5)]   |
| +----------+ +----------+ +----------+| Diskon Struk: Rp0 | PPN (Incl): Rp19.126|
|                                       |=========================================|
|                                       | TOTAL BAYAR:               Rp193.000    |
| [F4 Hold] [F6 Cash In/Out] [F9 Retur] | [         BAYAR SEKARANG (F8)         ] |
+---------------------------------------+-----------------------------------------+
```

#### Daftar Keyboard Shortcuts Wajib POS
| Tombol | Aksi | Tujuan Ergonomi |
| :---: | :--- | :--- |
| `F1` | Fokus ke input Scan / Pencarian Produk | Kasir langsung ketik/scan kapan saja |
| `F2` | Edit Qty item terakhir yang di-scan | Mempercepat input grosir (misal beli 25 pcs tanpa scan 25 kali) |
| `F3` | Putar/ganti satuan item aktif (`PCS` -> `PACK` -> `DUS`) | Jual ecer/dus dalam 1 tekan tombol |
| `F4` | Hold / Park transaksi atau buka daftar transaksi tertahan | Pelanggan lupa ambil barang tidak memblokir antrean |
| `F5` | Pilih Pelanggan / Customer Group (Reseller/Grosir) | Mengaktifkan tier harga grosir khusus member |
| `F8` | Buka Panel Pembayaran (Checkout) | Sekali tekan langsung masuk ke input nominal tunai/QRIS |
| `F9` | Mode Retur / Void (memicu modal PIN Supervisor) | Terkontrol dan cepat |
| `ESC` | Tutup modal / batal fokus | Navigasi konsisten |

#### Indikator Konektivitas & Sync (Selalu Terlihat di Header)
- **Hijau (`ONLINE ● | Sync: 0`):** Semua transaksi tersinkron ke server.
- **Kuning (`SYNCING ◐ | Antrean: 3`):** Mengirim batch antrean ke server.
- **Oranye/Merah (`OFFLINE ○ | Antrean: 12`):** Internet terputus; kasir tetap bisa bertransaksi normal (Tunai/EDC/Static QRIS), tombol *Dynamic QRIS* dinonaktifkan otomatis dengan label informatif `"Butuh Internet"`.

---

### 2.2 Layar Backoffice & WMS (`apps/backoffice`)

1. **Dashboard Eksekutif & Operasional:**
   - KPI Cards: Omzet Hari Ini, Margin Kotor, Nilai Aset Persediaan (WAC), Jumlah Transfer `IN_TRANSIT`, dan **Exception Alerts** (Stok Menipis + Transaksi POS Offline yang menyebabkan stok negatif).
2. **Master Produk & Matriks UoM/Tier:**
   - Dalam 1 halaman modal/tab produk, admin bisa mengatur konversi satuan (`1 DUS = 24 PCS`), menempelkan barcode ke masing-masing satuan via scanner USB langsung di form, dan mengisi tabel harga bertingkat tanpa berpindah halaman.
3. **Mode Mobile/PDA Gudang (Responsive View):**
   - Halaman khusus untuk staf gudang di HP/Android PDA saat *GRN Receiving*, *Transfer Picking*, dan *Blind Stock Opname*: tombol besar, kamera/HID barcode scan langsung memicu *auto-increment* hitungan fisik, dan angka stok komputer disembunyikan saat `is_blind = true`.

---

## 3. Design System & Accessibility Baseline

1. **Tabular Numbers (`font-variant-numeric: tabular-nums`):** Wajib pada seluruh kolom harga, kuantitas, stok, subtotal, dan struk agar kolom angka sejajar vertikal dan mudah dipindai mata kasir/akuntan.
2. **Audio & Visual Scan Feedback:**
   - Scan barcode valid -> suara *beep* pendek bersih + flash highlight hijau tipis pada baris item yang bertambah.
   - Barcode tidak ditemukan -> suara *buzz* rendah berbeda nada + toast non-blocking *"Barcode tidak terdaftar"* agar kasir langsung sadar tanpa harus melihat layar terus-menerus.
3. **High-Contrast Status Badges:**
   - `COMPLETED` / `RECEIVED` (Hijau), `IN_TRANSIT` / `PARTIALLY_RECEIVED` (Biru/Amber), `DISPUTED` / `NEGATIVE_STOCK` (Merah), `OFFLINE` (Oranye).
4. **Zero Destructive Mistake:** Tombol *Void*, *Approve Opname*, dan *Hapus SKU* menggunakan konfirmasi eksplisit serta log audit permanen.

---

## 4. Aset Desain UI/UX Lengkap (FigCraft & Figma-Compatible)

Seluruh rancangan UI/UX high-fidelity dibangun di **ArtCraft FigCraft** mengikuti aturan **AntiSlop** (`.agents/skills/antislop*`) dan token warna WCAG-verified Stockvera:

| File / Layar | Deskripsi | Lokasi |
| :--- | :--- | :--- |
| **Source Native FigCraft** | File desain interaktif lengkap (5 halaman, dapat dibuka & diedit di FigCraft) | [stockvera-uiux.figcraft](./ui-designs/stockvera-uiux.figcraft) |
| **Figma Export (`.fig`)** | Salinan `.fig` eksperimental hasil ekspor langsung FigCraft | [stockvera-uiux.fig](./ui-designs/stockvera-uiux.fig) |
| **01 Design System & Tokens** | Palet warna WCAG, skala tipografi, tombol, multi-UoM switcher, serta state Empty/Loading/Error | [01-design-system.png](./ui-designs/01-design-system.png) |
| **02 POS Cashier Terminal** | Layar kasir cepat keyboard-first (`F1`–`F9`), grid SKU, keranjang multi-UoM & auto wholesale tier | [02-pos-cashier.png](./ui-designs/02-pos-cashier.png) |
| **03 POS Offline Mode & Checkout** | Banner antrean offline, pembayaran Tunai (Dynamic QRIS nonaktif aman), dan preview struk thermal 58mm 1-bit | [03-pos-offline-payment.png](./ui-designs/03-pos-offline-payment.png) |
| **04 WMS Backoffice & Stock Ledger** | Sidebar terstruktur, metrik valuasi WAC, dan tabel `stock_ledger` immutable multi-lokasi | [04-wms-dashboard.png](./ui-designs/04-wms-dashboard.png) |
| **05 Mobile Reflow (390×844)** | Blind Stocktake PDA, Partial GRN Receiving, dan Modular Plan + `EN/ID` & `USD/IDR` switcher | [05-mobile-warehouse-pos.png](./ui-designs/05-mobile-warehouse-pos.png) |
