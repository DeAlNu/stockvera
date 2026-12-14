# Stockvera — Composable Multi-Tenant WMS & Offline-First POS SaaS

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
| 06 | [06-ui-ux-and-workflows.md](./docs/06-ui-ux-and-workflows.md) | Diagram Alur (PO->GRN, Transfer `IN_TRANSIT`, POS QRIS Checkout, Blind Opname), Wireframe Layar Kasir, Keyboard Shortcuts `F1`–`F9`, Design System |
| 07 | [07-security-testing-and-roadmap.md](./docs/07-security-testing-and-roadmap.md) | Threat Model Multi-Tenant, Anti-Fraud Kasir, Piramida Testing (Testcontainers, Playwright Offline Chaos, k6), Roadmap 22 Minggu (Phase 0–4), Risk Register & Estimasi Biaya Cloud |
| 08 | [08-brand-identity-i18n-and-pricing.md](./docs/08-brand-identity-i18n-and-pricing.md) | Riset Nama Brand Global & Collision Screening, Prototipe Logo + Thermal 1-Bit (`docs/brand-assets/`), Sistem Warna WCAG, Lisensi Font SIL OFL, i18n (`en` default + `id`), & Monetisasi (Free/14-Day Trial/Paid) |

---

## Langkah Selanjutnya (Phase 0: Scaffolding)

Setelah dokumen rancangan ini disetujui, eksekusi implementasi dimulai dari **Phase 0**:
1. Inisialisasi struktur monorepo (`apps/api`, `apps/backoffice`, `apps/pos`, `apps/print-bridge`, `packages/contracts`, `packages/escpos`).
2. Setup `docker-compose.dev.yml` (PostgreSQL 17, Redis 7, MinIO/S3 lokal).
3. Menulis migrasi awal Goose beserta kebijakan **PostgreSQL RLS** dan `sqlc` code generation.
4. Implementasi autentikasi JWT, `tenant_entitlements` middleware, dan integration test isolasi lintas tenant.
