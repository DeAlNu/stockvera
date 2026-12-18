# Stockvera: Composable Multi-Tenant WMS & Offline-First POS SaaS

> **Dokumentasi Arsitektur, Riset Pasar, PRD, Brand Identity & Rancangan Teknis Standar Produksi**  
> **Brand Status:** Locked to **Stockvera** *(lihat detail visual, i18n `en`/`id`, dan skema harga di dokumen `08`)*

**Stockvera** adalah platform SaaS untuk operasional **Retail, Minimarket, serta Grosir & Eceran** di Indonesia dan global yang memadukan **Sistem Gudang (WMS)** dan **Kasir (POS Offline-First)** di atas satu **Unified Immutable Stock Ledger**. Modul **WMS** dan **POS** dapat diaktifkan secara **terpisah (standalone)** maupun **bundling (unified)** per tenant, serta tetap terbuka melalui **Public REST API & HMAC Webhooks**.

---

## Ringkasan Keputusan Arsitektur (Executive Summary)

1. **Terpisah vs Built-In -> Composable Modular Monolith:**  
   - **Bukan** 2 sistem/database terpisah (rawan *inventory drift*, duplikasi SKU, dan biaya *reconciliation* mahal).
   - **Bukan** monolith kaku (kasir ikut melambat saat gudang mengolah laporan).
   - **Solusi:** 1 Go Modular Monolith (`core/iam`, `core/catalog`, `core/inventory`, `wms`, `pos`, `finance`, `integration`) + 1 PostgreSQL SSOT dengan **Row-Level Security (RLS)** + **2 Aplikasi Klien Teroptimasi** (*Backoffice/WMS Web* dan *Offline-First POS PWA*).
2. **Standar Akuntansi Stok & HPP:** Append-only `stock_ledger` + `stock_balances` dengan **Moving Weighted Average Cost (WAC)** serta dukungan native **Multi-Satuan (Dus/Pack/Pcs)** dan **Harga Bertingkat Grosir**.
3. **Kepatuhan Pajak Indonesia (PMK 131/2024):** Tax engine mendukung profil PPN 12% dengan DPP Nilai Lain 11/12 (efektif **11%** untuk retail umum), **12%** untuk barang mewah (PPnBM), serta Non-PKP (0%), baik mode *Tax-Inclusive* maupun *Tax-Exclusive*.
4. **Tech Stack:**
   - **Backend:** Go 1.24+ (`chi/v5`, `pgx/v5`, `sqlc`, `goose`, `log/slog`) + Go Local Print Bridge.
   - **Database & Cache:** PostgreSQL 17 (UUIDv7, RLS, Transactional Outbox) + Redis 7.
   - **Frontend:** Next.js 15 (React 19, TypeScript, Tailwind CSS, shadcn/ui) + POS PWA (Dexie.js IndexedDB + Serwist Service Worker + WebUSB/WebSerial ESC/POS).

---

## Indeks Dokumentasi

| No | Dokumen | Ringkasan Isi |
| :---: | :--- | :--- |
| 01 | [01-research-and-architecture-decision.md](./docs/01-research-and-architecture-decision.md) | Riset kompetitor Indonesia (Jubelio, Accurate, Olsera, Majoo, Moka), ADR-001 s/d ADR-004 (Modular Monolith, Multi-tenancy RLS, WAC Ledger, Tech Stack) |
| 02 | [02-prd.md](./docs/02-prd.md) | Product Vision, KPI, SaaS Entitlement Matrix, 7 Persona & RBAC, Functional Requirements (`FR-CORE`, `FR-WMS`, `FR-POS`, `FR-FIN`, `FR-INT`), NFR & Scope v1.0/v1.5/v2.0 |
| 03 | [03-system-architecture.md](./docs/03-system-architecture.md) | Diagram C4 (Context, Container, Bounded Context), Struktur Monorepo, Anti-Deadlock Row Locking, Idempotency, Transactional Outbox, Hardware ESC/POS, Observability |
| 04 | [04-database-design.md](./docs/04-database-design.md) | ERD lengkap, Production PostgreSQL 17 DDL, RLS Policy Template, Simulasi Numerik Stock Ledger & WAC HPP, Strategi Indexing & Partitioning |
| 05 | [05-offline-sync-and-api-spec.md](./docs/05-offline-sync-and-api-spec.md) | Skema IndexedDB (50K SKU), Protokol Pull Delta & Push FIFO Idempoten, Matriks Resolusi Konflik Offline, RFC 7807 Error, REST API `/v1` & Webhook HMAC-SHA256 |
| 06 | [06-ui-ux-and-workflows.md](./docs/06-ui-ux-and-workflows.md) | Diagram Alur (PO->GRN, Transfer `IN_TRANSIT`, POS QRIS Checkout, Blind Opname), Layar Kasir, Design System & Kit UI/UX FigCraft (`docs/ui-designs/`) |
| 07 | [07-security-testing-and-roadmap.md](./docs/07-security-testing-and-roadmap.md) | Threat Model Multi-Tenant, Anti-Fraud Kasir, Piramida Testing (Testcontainers, Playwright Offline Chaos, k6), Roadmap 22 Minggu (Phase 0–4), Risk Register & Estimasi Biaya Cloud |
| 08 | [08-brand-identity-i18n-and-pricing.md](./docs/08-brand-identity-i18n-and-pricing.md) | Riset Nama Brand Global & Collision Screening, Prototipe Logo + Thermal 1-Bit (`docs/brand-assets/`), Sistem Warna WCAG, Lisensi Font SIL OFL, i18n (`en` default + `id`), & Monetisasi (Free/14-Day Trial/Paid) |
| 09 | [09-ui-ux-research-and-design-directions.md](./docs/09-ui-ux-research-and-design-directions.md) | Audit Desain v1, Teardown 7 Referensi Industri (Square, Shopify POS, Katana, Odoo, Ramp, Mercury), Prinsip Desain 4-Lapis, & 3 Arah Visual Baru (`docs/ui-designs/directions/`) |
| 10 | [10-ux-scale-audit-and-ai-roadmap.md](./docs/10-ux-scale-audit-and-ai-roadmap.md) | Peta Solusi 21 Poin UX & Skala: Navigasi Indonesia/Help, Skeleton + SWR Loading, Debounce/Sort/Pagination, Audit Staf + Auto-Archive, POS Auto-Offline, Ekspor XLSX, serta Peta Jalan Phase 7-8 (Landing Page & Semi-AI/ML) |
| Design | [DESIGN.md](./DESIGN.md) & [packages/design-tokens/](./packages/design-tokens/) | Spatial Glass Design Freeze: Two-Layer Rule, Floating Rail, Squircle, 5 preset (`pearl`, `ceramic`, `arctic`, `smoked`, `winter`), `Geist` + `JetBrains Mono`, & WCAG Guardrail |
| UI | [docs/ui-designs/](./docs/ui-designs/) | File desain `stockvera-uiux.figcraft`, kit 4 tema (`themes/`), 4 papan konsep visual Spatial Glass (`spatial-glass/`), & 3 arah visual awal (`directions/`) |
| Prototype | [apps/ui-prototype/](./apps/ui-prototype/) | Live Spatial Glass Exploration Studio (`pnpm dev:prototype` di `http://127.0.0.1:4173`: 4 nuansa Spatial Glass, Shell Top Pill/Rail, Radii, Grid/List, Material, Font, POS Offline Sync, WMS Ledger, PDA 390px, Plans, `EN`/`ID`) |
| Apps | [apps/api/](./apps/api/), [apps/backoffice/](./apps/backoffice/), [apps/pos/](./apps/pos/), [apps/print-bridge/](./apps/print-bridge/), [deploy/prod/](./deploy/prod/) | Go 1.24 Modular Monolith + Outbox Worker + RLS, Go ESC/POS Print Bridge, Next.js 15 Backoffice & Offline POS PWA, Production Compose & k6 |

---

## Status Implementasi: Phase 0-5 (v1.5) Aktif -> Produksi Live

- **Phase 0 (Foundation):** Selesai (`DESIGN.md` Spatial Glass, `Geist` + `JetBrains Mono`, Docker PostgreSQL 17 + Redis 7, Auth Argon2id/JWT + RLS, Next.js 15 App Shells).
- **Phase 1 (Core & Ledger):** Selesai (Migrasi `00003` + kunci immutabilitas `00004`, `core/tax` PMK 131/2024, `core/catalog` Multi-UoM/Barcode/Tier Pricing/Bulk CSV, `core/inventory.LedgerService` Moving WAC desimal eksak + deterministic locking teruji 50 worker concurrency, serta portal `/catalog` & `/inventory`).
- **Phase 2 (WMS Module):** Selesai (Migrasi `00005` + `internal/wms`: Suppliers, PO, Partial GRN + Landed Cost, Transfers `IN_TRANSIT` & discrepancy, Blind Stock Opname + Approval, Reorder Alerts, serta portal `/wms` & Mobile PDA `/wms/pda` teruji `390x844` mobile & PostgreSQL RLS).
- **Phase 3 (Offline-First POS PWA):** Selesai (Migrasi `00006` + `internal/pos`: Register quotas, Shift Open/Cash Movement/Blind Close, `sync/pull` & idempotent FIFO `sync/push` via `LedgerService`, Argon2id Supervisor PIN Returns, Dynamic QRIS SSE + Sandbox simulator, `packages/escpos` 58mm receipt builder, `apps/print-bridge` CORS/TCP 9100, serta POS PWA `:3001` dengan Dexie IndexedDB & 4 layout kasir teruji E2E Offline Chaos).
- **Phase 4 (Reports, Billing, Public API, Webhooks & Deployment):** Selesai (Migrasi `00007`, `internal/finance` Margin/ABC & Rekap PPN Coretax CSV, `internal/billing` 5 paket + kuota + invoice, `internal/integration` API Keys SHA-256 + HMAC-SHA256 Outbox Worker + `/v1/public/*`, portal `/reports`, `/billing`, `/settings/integrations`, paket produksi `deploy/prod/` port `127.0.0.1:8084` -> `stockvera.dealnu.web.id`, dan skrip beban `tests/load/pos_wms_k6.js`).
- **Phase 5 (v1.5 Advanced Modules & Live Simulation Seeder):** Selesai (Migrasi `00009` RLS, `core/team` manajemen staf RBAC + Supervisor PIN + batas kursi paket, `wms` FEFO Expiry Batch & Consumption, `integration` Omnichannel Marketplace Connectors untuk Shopee/Tokopedia/TikTok/WooCommerce dengan safety buffer + outbox event, serta `internal/demo` idempotent 1-click store simulation seeder).
