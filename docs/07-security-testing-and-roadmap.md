# 07 — Security Blueprint, Testing Strategy, Risk Register & Implementation Roadmap

**Proyek:** Stockvera — Composable Multi-Tenant WMS & Offline-First POS SaaS  

---

## 1. Security & Compliance Blueprint

### 1.1 Threat Model Multi-Tenant & Pertahanan Berlapis

| Ancaman Utama | Dampak Bisnis | Mitigasi Teknis Wajib |
| :--- | :--- | :--- |
| **Cross-Tenant Data Leak** | Tenant A melihat stok, harga beli, atau omzet Tenant B | 1) **PostgreSQL RLS** (`ENABLE` + `FORCE ROW LEVEL SECURITY`) dengan role DB `NOSUPERUSER NOBYPASSRLS`.<br>2) `SET LOCAL app.current_tenant_id` wajib di wrapper transaksi Go.<br>3) Automated integration test mencoba query silang tanpa/dengan tenant lain. |
| **Fraud Kasir (Void Fiktif / Tilap Tunai)** | Kebocoran kas outlet & manipulasi stok | 1) **Blind Close Shift** (kasir tidak tahu target uang sebelum input fisik).<br>2) **Supervisor PIN Override** (Argon2id + rate limit 5x salah = kunci 15 menit) untuk void, retur, dan diskon di atas plafon.<br>3) `stock_ledger` & `audit_logs` bersifat **append-only**. |
| **Manipulasi Harga / Diskon di Client Offline** | Browser dimodifikasi via DevTools saat offline | 1) Server melakukan audit perbandingan `unit_price` client vs `price_tiers` server saat sync dan menandai `has_price_variance = true` + notifikasi ke Owner.<br>2) Batasan diskon maksimal per role divalidasi ulang saat sync. |
| **Webhook Spoofing (Midtrans/Xendit & Outgoing)** | Status QRIS dipalsukan menjadi lunas | Verifikasi **Signature Key SHA-512** (Midtrans) / **Callback Token** (Xendit) + cek ulang status transaksi langsung ke API gateway sebelum commit lunas. |
| **API Key / Token Compromise** | Akses ilegal ke API inventori | API Key disimpan sebagai hash SHA-256 (hanya prefix tampil di UI), refresh token via `HttpOnly; Secure` cookie, TLS 1.3 wajib, rotasi secret berkala. |

### 1.2 Kepatuhan Regulasi Indonesia
1. **UU Perlindungan Data Pribadi (UU No. 27/2022):** Data pelanggan (nama, nomor telepon/alamat member grosir) terisolasi per tenant, terenkripsi saat transit (TLS 1.3) & penyimpanan (AES-256 disk/backup encryption), serta mendukung penghapusan/anonimisasi PII atas permintaan tenant.
2. **Kepatuhan Pajak PPN (PMK 131/2024 & Coretax):** Profil pajak `PPN_GENERAL` memisahkan `dpp_amount`, `dpp_other_val_amount` (11/12), dan `tax_amount` (12%) untuk memudahkan pelaporan PKP tanpa rekonsiliasi manual ulang.

---

## 2. Strategi Testing & Quality Gates

Seluruh PR ke branch `main` wajib melewati CI pipeline dengan **Quality Gates** berikut:

| Lapisan Test | Tooling | Cakupan Wajib | Kriteria Lulus (Gate) |
| :--- | :--- | :--- | :--- |
| **Unit Tests (Go)** | `go test -race` | Konversi Multi-UoM, kalkulator **WAC HPP**, **Tax Engine PMK 131/2024** (Inclusive/Exclusive/DPP 11/12), resolusi **Tier Price**, state machine transfer & opname | 100% pass + >= 85% coverage di `core/inventory` & `core/catalog` |
| **Integration & Concurrency Tests** | **Testcontainers-go** + PostgreSQL 17 nyata | 1) **Cross-tenant RLS test**: pastikan query tenant B tidak pernah tembus ke tenant A.<br>2) **Concurrency race test**: 50 goroutine checkout bersamaan pada stok tersisa 10 pcs -> saldo akhir tepat & zero deadlock.<br>3) **Idempotency test**: push UUIDv7 sama 5x -> hanya 1 entri `stock_ledger`. | Zero race, zero deadlock, 100% exact balance |
| **Frontend Unit Tests** | Vitest + Testing Library | Kalkulasi keranjang POS, tier price switcher UoM, IndexedDB Dexie sync queue serialization | 100% pass |
| **E2E & Offline Chaos Tests** | **Playwright** | Simulasi: Login POS -> Download 1.000 SKU -> Matikan network (`page.context().setOffline(true)`) -> Checkout 10 transaksi (Tunai & Multi-UoM) -> Nyalakan network -> Verifikasi antrean ter-sync & ledger PostgreSQL cocok 100% | Zero duplicate, zero lost transaction |
| **Load & Performance Test** | **k6** | Simulasi 500 concurrent kasir checkout + 100 admin WMS menerima GRN/transfer secara bersamaan | API P95 < 150 ms, error rate < 0,1% |

---

## 3. Roadmap Implementasi Bertahap (22 Minggu)

Estimasi untuk **1 tim lean profesional** (1 Tech Lead/Go Backend, 1 Backend/DevOps Go, 1–2 Frontend Next.js/PWA Engineer, 1 QA/Product).

| Fase | Timeline | Fokus Utama & Deliverables | Exit Criteria (Definition of Done) |
| :--- | :--- | :--- | :--- |
| **Phase 0: Foundation** | Minggu 1–2 | Setup monorepo (`apps/api`, `backoffice`, `pos`), Docker Compose lokal, Goose migrations, **PostgreSQL RLS**, JWT Auth, RBAC, `tenant_entitlements`, CI/CD lint + `depguard` | Tenant isolation test lulus di CI; login & entitlement guard berfungsi |
| **Phase 1: Core & Ledger** | Minggu 3–7 | Master Lokasi, `products`, `product_uoms`, `product_barcodes`, `price_tiers`, `tax_profiles` (PMK 131/2024), Bulk CSV/Excel Import, **Unified `Inventory.LedgerService` + WAC**, Kartu Stok | 1 SKU multi-satuan & harga bertingkat berfungsi; concurrency test 50 worker lulus |
| **Phase 2: WMS Module** | Minggu 8–12 | Supplier, PO, GRN (parsial + landed cost + update WAC), Bin Location opsional, Stock Transfer (`IN_TRANSIT` & discrepancy), **Blind Stock Opname**, Adjustment, Reorder Alert, UI Mobile/PDA Gudang | Siklus lengkap PO -> GRN -> Transfer ke Toko -> Blind Opname berjalan end-to-end |
| **Phase 3: Offline POS PWA** | Minggu 13–18 | PWA Shell (Serwist + Dexie.js IndexedDB), `sync/pull` & `sync/push` FIFO idempoten, Register & Blind Close Shift, Fast Checkout (Shortcut F1–F9, UoM switcher, Hold Cart), **Midtrans/Xendit Dynamic QRIS + SSE**, ESC/POS WebUSB/WebSerial + **Go Local Print Bridge**, Retur/Void PIN Supervisor | Playwright Offline 72h simulation lulus; cetak struk fisik 58mm/80mm & QRIS live sandbox sukses |
| **Phase 4: Hardening & Launch** | Minggu 19–22 | Public API Keys & Outgoing Webhooks (HMAC-SHA256 + Outbox Worker), Laporan Margin, ABC Analysis, Rekap PPN Coretax, **k6 Load Test**, PITR Backup drill, Pilot onboarding 3–5 toko nyata | P95 < 150 ms pada load test; pilot toko beroperasi stabil tanpa selisih stok |

---

## 4. Risk Register & Rencana Mitigasi

| ID | Risiko | Probabilitas | Dampak | Strategi Mitigasi Konkret |
| :---: | :--- | :---: | :---: | :--- |
| **R-01** | Bug sinkronisasi offline menyebabkan data struk hilang di IndexedDB (mis. user clear cache browser) | Sedang | Kritis | Tampilkan peringatan tegas jika `pending_sync_queue > 0`; dukung tombol *Export Local Queue Backup (JSON)* darurat di menu kasir; auto-sync agresif tiap 30 detik saat online. |
| **R-02** | Deadlock PostgreSQL saat jam sibuk retail (banyak kasir scan item populer sama, mis. air mineral) | Tinggi | Tinggi | Pengurutan deterministik `ORDER BY location_id, product_id` sebelum `SELECT ... FOR UPDATE`; jaga durasi transaksi DB < 20 ms (jangan panggil API eksternal/Midtrans di dalam transaksi DB!). |
| **R-03** | Printer thermal murah di Indonesia tidak kompatibel WebUSB (driver vendor non-standard) | Tinggi | Sedang | Sediakan **Go Local Print Bridge** (`apps/print-bridge`) sejak Phase 3 untuk menjembatani OS Printer Spooler / TCP LAN 9100 / Bluetooth Serial. |
| **R-04** | Kebocoran batas modul sehingga kode `wms` dan `pos` saling terikat (*spaghetti monolith*) | Sedang | Tinggi | Terapkan `depguard` di Go CI linter agar import silang antar `wms` dan `pos` otomatis menggagalkan build. |
| **R-05** | Pembulatan PPN 11% (DPP 11/12) selisih Rp1 antara struk kasir dan rekap Faktur Pajak | Sedang | Sedang | Gunakan algoritma pembulatan konsisten berbasis unit terkecil (*half-up* `NUMERIC(18,2)`) di shared contract Go & TypeScript + golden unit test suite lintas bahasa. |

---

## 5. Estimasi Sizing & Biaya Infrastruktur Cloud

| Skenario Skala | Target Beban | Spesifikasi Infrastruktur Disarankan | Estimasi Biaya / Bulan |
| :--- | :--- | :--- | :---: |
| **Stage 1: Launch / Pilot** | 1 – 50 Tenant (~150 Outlet, ~300K tx/bln) | • 2× API/Worker Container (2 vCPU, 2 GB RAM)<br>• Managed PostgreSQL (2 vCPU, 8 GB RAM + PITR)<br>• Managed Redis (1 GB) + S3/R2 + CDN Frontend | **~\$120 – \$220 / bln** (~Rp2 – 3,5 jt/bln) |
| **Stage 2: Growth** | 200 – 500 Tenant (~1.500 Outlet, ~5M tx/bln) | • Autoscaling API Pods (4–8× 2 vCPU) + 2× Worker<br>• Managed PostgreSQL Primary (4–8 vCPU, 32 GB RAM) + 1× Read Replica + PgBouncer<br>• Redis Cluster / HA (4 GB) | **~\$650 – \$1.200 / bln** (~Rp10 – 19 jt/bln) |

**Catatan Efisiensi Go + PWA:** Karena POS PWA melakukan pencarian 50.000 SKU secara lokal di IndexedDB dan backend ditulis dalam Go dengan footprint RAM sangat kecil, beban CPU server saat jam ramai ritel berkurang drastis dibanding POS web yang memanggil API *autocomplete* pada setiap ketikan/scan.
