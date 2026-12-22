<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/brand-assets/stockvera-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/brand-assets/stockvera-logo-light.svg" />
    <img alt="Stockvera" src="./docs/brand-assets/stockvera-logo-light.svg" width="260" />
  </picture>

  <p><strong>Setiap unit tercatat pasti. Dari gudang ke kasir, selalu sinkron.</strong></p>

  <p>
    <a href="https://stockvera.dealnu.web.id"><img src="https://img.shields.io/badge/Live_Demo-stockvera.dealnu.web.id-1D4ED8" alt="Live Demo" /></a>
    <a href="https://github.com/DeAlNu/stockvera/actions/workflows/ci.yml"><img src="https://github.com/DeAlNu/stockvera/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/Go-1.24-00ADD8" alt="Go 1.24" />
    <img src="https://img.shields.io/badge/PostgreSQL-17_FORCE_RLS-4169E1" alt="PostgreSQL 17 FORCE RLS" />
    <img src="https://img.shields.io/badge/Next.js-15-111827" alt="Next.js 15" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-2563EB" alt="Apache 2.0 License" /></a>
  </p>

  <p>
    <a href="./README.md">English (Overview)</a>
    &nbsp;|&nbsp;
    <strong>Bahasa Indonesia</strong>
    &nbsp;|&nbsp;
    <a href="./docs/TECHNICAL.md">Dokumentasi Teknis (Untuk Engineer / IT)</a>
  </p>
</div>

---

## Tentang Proyek Ini

**Stockvera** adalah proyek portofolio rekayasa perangkat lunak end-to-end yang menggabungkan **Sistem Manajemen Gudang (WMS)** multi-tenant dan **Aplikasi Kasir (POS Offline-First PWA)** di atas satu buku besar stok append-only.

Sistem gudang dan kasir yang terpisah rawan mengalami selisih stok, duplikasi SKU, dan biaya rekonsiliasi yang tinggi. Sebaliknya, monolit yang kaku memperlambat meja kasir setiap kali gudang membuka laporan berat. Stockvera memilih jalur tengah: satu **Go 1.24 modular monolith** dengan **PostgreSQL 17 Row-Level Security (RLS)** dan **Redis 7**, disajikan ke dua aplikasi web Next.js 15 sesuai peran (**Backoffice/WMS** dan **POS PWA**).

Proyek ini dibangun dan dioperasikan secara langsung oleh [DeAlNu](https://dealnu.web.id) pada VPS produksi di balik reverse proxy TLS dengan quality gate otomatis di GitHub Actions.

## Demo Interaktif Live

Anda dapat mencoba langsung sistem yang berjalan tanpa instalasi lokal. Workspace publik **DemoMart Nusantara** mensimulasikan jaringan 3 minimarket dan menyediakan tombol masuk demo 1-klik tanpa password.

| Antarmuka | URL | Yang Bisa Dicoba |
| :--- | :--- | :--- |
| **Landing & Showcase Arsitektur** | [stockvera.dealnu.web.id](https://stockvera.dealnu.web.id) | Gambaran proyek, pratinjau tema langsung, simulasi alur arsitektur |
| **Backoffice & WMS (Demo 1-Klik)** | [stockvera.dealnu.web.id/login](https://stockvera.dealnu.web.id/login) | Login demo tanpa password sebagai Owner, Manager, Warehouse, Cashier, atau Accountant |
| **Terminal Kasir POS Offline-First** | [stockvera.dealnu.web.id/pos](https://stockvera.dealnu.web.id/pos) | PWA kasir siap pasang, 4 tata letak produk, antrean offline, dan format struk |

Data simulasi **DemoMart Nusantara** yang sudah terisi:

- **40** SKU dengan konversi multi-satuan, barcode, dan harga bertingkat grosir
- **7** lokasi (gudang pusat, jalur transit, dan 3 toko ritel)
- **6** akun staf lintas peran `OWNER`, `MANAGER`, `WAREHOUSE`, `ACCOUNTANT`, dan `CASHIER`
- **14** batch kedaluwarsa aktif berbasis FEFO
- **48** transaksi penjualan selesai selama 30 hari terakhir
- **3** konektor kanal omnichannel

## Kapabilitas Utama

| Modul | Ringkasan Fitur |
| :--- | :--- |
| **Gudang & Inventori** | Saldo multi-lokasi, alur PO hingga GRN parsial dengan landed cost, transfer antar cabang `IN_TRANSIT`, stock opname buta dengan persetujuan, batch kedaluwarsa FEFO, peringatan reorder, multi-satuan (dus/pack/pcs), dan harga grosir bertingkat |
| **Kasir POS Offline-First** | Katalog dan antrean lokal IndexedDB (Dexie 4), Service Worker siap pasang, 4 pilihan tata letak produk, buka shift/arus kas/tutup kas buta, sandbox SSE QRIS dinamis, retur dengan PIN supervisor, dan print bridge lokal ESC/POS 58mm |
| **Analitik Live & Kepatuhan** | Analitik KPI, margin, dan Pareto ABC secara real-time, filter rentang tanggal kustom, rekap PPN PMK 131/2024 (12% x 11/12 = 11% efektif) format CSV Coretax, serta ekspor native `.xlsx` |
| **UI Spatial Glass & Dwibahasa** | Bahasa Inggris default dan Bahasa Indonesia bawaan (286 key terverifikasi seimbang), 5 preset tema termasuk Winter Frost musiman, 12 template kaca berpagar WCAG, serta tipografi `Geist` + `JetBrains Mono` dengan `tabular-nums` |
| **Keamanan & Audit** | PostgreSQL `FORCE ROW LEVEL SECURITY`, `stock_ledger` immutable, hierarki RBAC ketat, access token JWT hanya di memori dengan cookie Backoffice/POS terpisah, proteksi SSRF webhook, serta log audit staf khusus owner dengan pengarsipan |

## Gambaran Arsitektur

```mermaid
flowchart LR
  Backoffice["Backoffice & WMS Web\n(Next.js 15)"]
  POS["Offline-First POS PWA\n(Next.js 15 + Dexie 4)"]
  Edge["Caddy Reverse Proxy\n(TLS + Security Headers)"]
  API["Go 1.24 Modular Monolith\n(API + Outbox Worker)"]
  PG[("PostgreSQL 17\nFORCE RLS + Immutable Ledger")]
  Redis[("Redis 7\nRate Limit + JTI Denylist")]

  Backoffice --> Edge
  POS --> Edge
  Edge --> API
  API --> PG
  API --> Redis
```

> **Untuk Engineer, Reviewer Teknis & Tim IT**
>
> Ingin menelaah detail database, threat model keamanan, mekanisme anti-deadlock, protokol sinkronisasi offline, daftar route REST API, CI quality gate, atau alokasi memori container produksi?
>
> Baca dokumentasi teknis lengkap (berbahasa Inggris) di **[docs/TECHNICAL.md](./docs/TECHNICAL.md)**.
> Dokumen tersebut mencakup PostgreSQL 17 `FORCE RLS` & composite tenant FK (`00001`..`00012`), penguncian deterministik `inventory.LedgerService` dan kalkulasi Moving WAC, aritmetika desimal eksak `shopspring/decimal`, validasi integritas sinkronisasi POS, hardening SSRF/JWT/RBAC v1.9, serta peta endpoint lengkap.

## Memulai Secara Lokal

Prasyarat: **Go 1.24+**, **Node.js 22+**, **pnpm 10+**, **Docker**, dan **Goose CLI**.

```bash
# 1. Pasang dependensi monorepo
pnpm install

# 2. Jalankan PostgreSQL 17 dan Redis 7 lokal
pnpm dev:infra:up

# 3. Terapkan migrasi database (00001..00012)
goose -dir apps/api/migrations postgres "$DB_ADMIN_URL" up

# 4. Jalankan server API Go
pnpm dev:api

# 5. Jalankan dua aplikasi Next.js 15 (di terminal terpisah)
pnpm --filter @stockvera/backoffice dev   # http://localhost:3000
pnpm --filter @stockvera/pos dev          # http://localhost:3001
```

## Pembuat & Dokumentasi

- **Situs Portofolio:** [dealnu.web.id](https://dealnu.web.id)
- **Aplikasi Live:** [stockvera.dealnu.web.id](https://stockvera.dealnu.web.id)
- **Dokumentasi Teknis (EN):** [docs/TECHNICAL.md](./docs/TECHNICAL.md)
- **Sistem Desain:** [DESIGN.md](./DESIGN.md)
- **Lisensi:** Apache 2.0 ([LICENSE](./LICENSE))
- **Kebijakan Keamanan:** [SECURITY.md](./SECURITY.md)
- **Ringkasan Bahasa Inggris:** [README.md](./README.md)
- **Arsip Spesifikasi Lengkap:** [`docs/`](./docs/) (`01-research-and-architecture-decision.md` hingga `10-ux-scale-audit-and-ai-roadmap.md`, `brand-assets/`, `ui-designs/`)
