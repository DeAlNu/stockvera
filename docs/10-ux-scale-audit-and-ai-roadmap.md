# 10. Rancangan UX, Skalabilitas Produksi, Audit Staf & Peta Jalan AI (Phase 6-8)

> **Status Dokumen:** Disetujui untuk Implementasi Bertahap (Phase 6 Core UX & Scale -> Phase 7 Public Landing & Billing -> Phase 8 Semi-AI & ML Intelligence)  
> **Lingkup:** Tindak lanjut menyeluruh atas 21 poin umpan balik operasional ritel, gudang, dan kasir Stockvera.

---

## 1. Peta Keputusan atas 21 Poin Umpan Balik Pengguna

| No | Poin Umpan Balik | Keputusan Teknis & UX Terukur | Target Implementasi |
| :---: | :--- | :--- | :--- |
| 1 | Navigasi rail kiri & label menu saat mode `id` belum sepenuhnya berbahasa Indonesia | Terjemahkan 100% label pendek rail dan navbar ke Bahasa Indonesia (`Beranda`, `Katalog`, `Gudang`, `Kartu Stok`, `Laporan`, `Tim`, `Log Staf`, `Pengaturan`, `Bantuan`), pertahankan istilah industri yang sudah lazim di Indonesia (*POS*, *Barcode*, *SKU*, *FEFO*, *API*). | Phase 6 (Wave 2) |
| 2 | Panduan/tutorial pengguna baru yang bisa dilewati (*skip*) | Overlay interaktif `OnboardingTour` (4 langkah inti: Profil Toko & Pengaturan, Tambah/Impor Katalog, Operasional Gudang & Batch FEFO, Kasir POS Otomatis) berstatus `onboarding_completed` di `user_preferences`, dilengkapi tombol **Lewati Tutorial** dan **Putar Ulang Panduan** di `/help` maupun `/settings`. | Phase 6 (Wave 2) |
| 3 | Menu *Theme* digabung ke dalam *Settings / Configuration* & diperluas | Satukan `/settings/appearance` ke hub terpadu `/settings` dengan tab: **Umum & UX**, **Tampilan & Tema**, **Peringatan Stok & FEFO**, **Kebijakan Audit & Arsip**, **Integrasi & Marketplace**, dan (opsional) **Paket & Tagihan**. | Phase 6 (Wave 2) |
| 4 & 14 | *Billing / Subscribe* dipisah & disembunyikan dari fokus utama untuk sementara | Aktifkan feature flag `show_billing_nav` (`FALSE` secara default pada `tenant_settings`). Menu Billing disembunyikan dari rail/top-nav utama; rute `/billing` tetap aman di belakang layar dan baru ditautkan di sub-tab Pengaturan saat flag aktif atau di Phase 7. | Phase 6 (Wave 1-2) & Phase 7 |
| 5 & 6 | Loading transisi filter (mis. `All` -> `GRN_IN` di Kartu Stok) kasar & terasa me-reload halaman | Terapkan pola **Stale-While-Revalidate (Keep Previous Data)** + **Skeleton Shimmer** saat muat perdana + **Slim Top Linear Progress Bar** (tanpa menghilangkan baris tabel saat filter/sort/halaman berubah) + `AbortController` pembatal request usang. | Phase 6 (Wave 2-3) |
| 7 & 13 | Skalabilitas data besar, optimasi memori, *load balancing*, dan pencegahan *race condition* | Server-side pagination (`LIMIT`/`OFFSET` + `COUNT(*) OVER()`), index komposit PostgreSQL 17, `pgxpool` terukur (`MaxConns=25`, `MinConns=4`), HTTP Gzip (`Compress(5)`), Go stateless horizontal-ready untuk multi-instance di belakang Caddy/Nginx LB, kunci deterministik `LedgerService`, `SELECT ... FOR UPDATE`, serta `idempotency_key` pada POS & GRN. | Phase 6 (Wave 1) |
| 8 | Form input (*Tambah Produk Baru*, PO, Batch, dll.) tertutup secara default kecuali user mengklik atau mengaktifkan opsi setting | Buat komponen `CollapsibleFormPanel` (default `collapsed` saat membuka halaman) dikendalikan secara terpusat oleh `default_forms_expanded` di `tenant_settings` (`/settings`). | Phase 6 (Wave 2-3) |
| 9 | Pencarian langsung menembak API setiap 1 karakter; butuh jeda mengetik + tombol Cari | Implementasikan `SearchToolbar` dengan debounce (`350ms` default, dapat diatur `150-1500ms` di Pengaturan), pencarian instan saat menekan **Enter** atau klik tombol **Cari / Search**, dan pembatalan request lama via `AbortController`. | Phase 6 (Wave 2-3) |
| 10 & 11 | Fitur *sorting* dan pengelompokan (*grouping*) di seluruh tabel | Whitelist `sort_by` dan `sort_dir` (`asc`/`desc`) di SQL pada Produk, Saldo, Kartu Stok, Laporan, Audit Log; serta kontrol **Kelompokkan berdasarkan** (*Tanpa Grup*, *Kategori*, *Lokasi*, *Jenis Mutasi*, *Bulan*) pada antarmuka klien. | Phase 6 (Wave 1 & 3) |
| 12 | Status Online/Offline POS harus terdeteksi otomatis | Hapus ketergantungan pada toggle manual; pasang monitor hibrida `navigator.onLine` + heartbeat aktif ke `GET /healthz` setiap `15s` + trigger sinkronisasi otomatis saat kembali online (`auto-sync`). | Phase 6 (Wave 3) |
| 15 | Perbedaan Home vs Dashboard + visualisasi interaktif warna-warni, hover popout, & kustomisasi widget | Jadikan Beranda (`/`) sebagai **Pusat Komando & Analitik Langsung**: Strip Sinyal Stok & Kedaluwarsa berkode warna (*Merah Kritis*, *Kuning Peringatan*, *Biru Info*, *Hijau Sehat*), 3 grafik interaktif (Tren Penjualan & Laba Harian, Valuasi Stok per Kategori, Distribusi Stok per Lokasi) dengan **hover tooltip popout**, serta panel **Atur Widget Dashboard** per pengguna. | Phase 6 (Wave 1-2) |
| 16 | Menu **Bantuan / Help** wajib tersedia di navigasi utama | Tambah rute `/help` di navigasi utama berisi dokumentasi lengkap arsitektur Stockvera (RLS, `stock_ledger` append-only, Moving WAC, PMK 131/2024 PPN, FEFO, Offline POS Sync, Audit Archival, dan tautan *reconfig* cepat + Putar Ulang Panduan). | Phase 6 (Wave 2) |
| 17 | Komponen *dropdown* jangan pakai `<select>` bawaan browser yang polos | Bangun komponen kustom aksesibel `SvSelect` bergaya Spatial Glass (keyboard navigation `ArrowUp`/`ArrowDown`/`Enter`/`Esc`, ARIA `listbox`, indikator aktif, bebas bentrok CSS mobile). | Phase 6 (Wave 2) |
| 18 | Pemantauan aktivitas staf detail khusus Owner dengan pengarsipan berkala & edukasi konsekuensinya | Middleware audit mencatat aksi mutasi staf (`POST/PUT/PATCH/DELETE`) ke `staff_activity_logs` ber-RLS. Hanya `OWNER` yang dapat membuka `/audit` untuk memfilter per staf, aksi, rentang tanggal, serta melihat arsip periode (`staff_activity_archives`). Worker mengarsipkan log lama ke snapshot JSONB secara periodik sesuai pengaturan dengan penjelasan dampak interval singkat vs retensi panjang. | Phase 6 (Wave 1 & 3) |
| 19 | Ekspor data multi-format selain CSV (`.xlsx` Excel siap pakai) | Bangun utilitas `@/lib/export` (`exportToCSV` + `exportToXLSX` menggunakan library `xlsx` murni klien dengan lebar kolom otomatis, format angka/desimal presisi, dan ringkasan sheet) pada Katalog, Saldo & Kartu Stok, Laporan Margin/ABC/Coretax, dan Audit Log. | Phase 6 (Wave 2-3) |
| 20 | Margin/lebar halaman berubah-ubah saat berpindah rute | Kunci layout dengan `scrollbar-gutter: stable`, `overflow-y: scroll` pada `html`, serta `.sv-shell-main` seragam sehingga transisi antarrute tidak pernah bergeser 1 piksel pun. | Phase 6 (Wave 2) |
| 21 | Landing page publik & kecerdasan Semi-AI / AI | **Phase 6** menyertakan sinyal aturan stok kritis/kedaluwarsa berwarna di Dashboard. **Phase 7** membangun Landing Page branding publik & aktivasi Billing SaaS. **Phase 8** menghadirkan peramalan permintaan (*demand forecasting*), deteksi anomali opname/retur, dan *adaptive pre-fill* pola kerja staf. | Phase 6-8 |

---

## 2. Arsitektur Keamanan, Skala & Konkurensi (Technical Standards)

### 2.1. Loading State Machine Tanpa Flicker
1. **Initial Mount:** Menampilkan *Skeleton Shimmer* berbentuk identik dengan KPI card dan tabel agar bebas *Cumulative Layout Shift (CLS)*.
2. **Subsequent Queries (Filter, Search, Sort, Pagination):** Data sebelumnya tetap tampil utuh (`keepPreviousData`) dengan overlay linear tipis `sv-loading-bar` di atas tabel. Browser tidak pernah mengosongkan layar atau me-reload halaman.
3. **Race Condition Prevention:** Setiap pemanggilan API menerima `AbortSignal`. Saat pengguna mengganti filter sebelum respons sebelumnya datang, request lama segera dibatalkan agar respons lambat tidak menimpa state terbaru.

### 2.2. Load Balancing, Memori & Database Pooling
1. **Stateless API Tier:** `stockvera-api` tidak menyimpan sesi di memori lokal (menggunakan JWT + PostgreSQL + Redis), sehingga dapat di-scale ke $N$ replika di belakang Caddy, Nginx, atau cloud load balancer dengan health check `/healthz` dan `/readyz`.
2. **PostgreSQL 17 Pool & Indexing:** `pgxpool` diset ke `MaxConns=25`, `MinConns=4`, `MaxConnLifetime=30m`, `MaxConnIdleTime=5m`, dan `HealthCheckPeriod=1m`. Ditambah 6 index komposit baru pada migrasi `00010` untuk mempercepat pencarian SKU (`LOWER(sku)`), pengurutan kategori, filter `stock_ledger`, query `inventory_batches` FEFO, dan rekap penjualan `pos_orders`.
3. **Gzip Compression:** Middleware `chi/middleware.Compress(5)` mengurangi payload JSON hingga ~70-80% tanpa memblokir streaming SSE QRIS (Go net/http `Flush` tetap kompatibel).
4. **Concurrency & Anti-Drift:** Seluruh perubahan stok tetap terkunci melalui `inventory.LedgerService` dengan pengurutan kunci deterministik `(location_id, product_id)`, idempotency pada offline POS push (`sync/push`), dan transaksi pengarsipan atomik di `audit.ArchiveOlderThan`.

### 2.3. Kebijakan Pengarsipan Audit Log (Trade-off Advisory)
- **Interval Arsip Terlalu Singkat (mis. harian) + Retensi Pendek:** Tabel aktif `staff_activity_logs` tetap sangat kecil dan query cepat, namun riwayat detail lebih cepat berpindah ke ringkasan arsip mingguan/harian.
- **Interval Panjang / Retensi Lama (mis. > 180 hari di tabel aktif):** Query analitik lintas bulan lebih cepat tanpa membuka file arsip, tetapi ukuran index dan memori buffer PostgreSQL bertambah seiring volume mutasi harian toko. Rekomendasi standar produksi adalah **Auto-Archive setiap 7 hari** dengan **Retensi Arsip 90-365 hari**.

---

## 3. Peta Jalan Lanjutan: Phase 7 & Phase 8

### Phase 7: Public Branding Landing Page & Komersialisasi Billing
- Halaman pemasaran publik terpisah dari Backoffice (`/welcome` atau situs `stockvera.dealnu.web.id` root marketing vs `/app` workspace) berisi demonstrasi interaktif POS/WMS, komparasi paket transparan (`Starter Gratis`, `POS Pro`, `WMS Pro`, `Unified Business`, `Enterprise`), kalkulator kebutuhan gerai, dan aktivasi ulang flag `show_billing_nav` + integrasi pembayaran Xendit / Midtrans / Stripe.

### Phase 8: Semi-AI Operasional -> Machine Learning & Adaptive UX
1. **Tahap 8A (Semi-AI Deterministik - Fondasi Aktif di Phase 6):** Pemantauan ambang batas reorder (`low_stock_warn_pct`), peringatan dini kedaluwarsa FEFO bertingkat (`expiry_critical_days` & `expiry_warn_days`), dan rekomendasi aksi cepat di Beranda.
2. **Tahap 8B (ML Demand Forecasting & Anomaly Detection):** Layanan analitik ringan menghitung *Moving Average Velocity*, *Safety Stock* dinamis berbasis variasi musiman, deteksi selisih *Blind Opname* berulang atau anomali retur kasir, serta estimasi tanggal habis stok (*Days of Supply*).
3. **Tahap 8C (Adaptive Workflow Memory):** Sistem mempelajari aksi yang paling sering diakses per peran (mis. gudang atau kasir cabang tertentu) untuk menawarkan pintasan *pre-fill* PO, filter bawaan, dan tata letak widget Beranda yang menyesuaikan secara adaptif namun tetap transparan dan dapat direset.
