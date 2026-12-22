<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/brand-assets/stockvera-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/brand-assets/stockvera-logo-light.svg" />
    <img alt="Stockvera" src="./docs/brand-assets/stockvera-logo-light.svg" width="260" />
  </picture>

  <p><strong>Every unit accounted for. Warehouse to counter, always in sync.</strong></p>

  <p>
    <a href="https://stockvera.dealnu.web.id"><img src="https://img.shields.io/badge/Live_Demo-stockvera.dealnu.web.id-1D4ED8" alt="Live Demo" /></a>
    <a href="https://github.com/DeAlNu/stockvera/actions/workflows/ci.yml"><img src="https://github.com/DeAlNu/stockvera/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/Go-1.24-00ADD8" alt="Go 1.24" />
    <img src="https://img.shields.io/badge/PostgreSQL-17_FORCE_RLS-4169E1" alt="PostgreSQL 17 FORCE RLS" />
    <img src="https://img.shields.io/badge/Next.js-15-111827" alt="Next.js 15" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-2563EB" alt="Apache 2.0 License" /></a>
  </p>

  <p>
    <strong>English (Overview)</strong>
    &nbsp;|&nbsp;
    <a href="./README.id.md">Bahasa Indonesia</a>
    &nbsp;|&nbsp;
    <a href="./docs/TECHNICAL.md">Technical Deep Dive (For Engineers)</a>
  </p>
</div>

---

## About This Project

**Stockvera** is an end-to-end engineering portfolio project combining a multi-tenant **Warehouse Management System (WMS)** and an **Offline-First Point of Sale (POS) PWA** on top of a single append-only inventory ledger.

Disconnected warehouse and cashier tools drift out of sync, duplicate SKUs, and require manual reconciliation. Rigid monoliths slow down checkout counters whenever backoffice reports run. Stockvera takes a middle path: one **Go 1.24 modular monolith** backed by **PostgreSQL 17 with Row-Level Security (RLS)** and **Redis 7**, paired with two role-focused Next.js 15 web applications (**Backoffice/WMS** and **POS PWA**).

This project is built and operated live as a portfolio showcase by [DeAlNu](https://dealnu.web.id), running on a production VPS behind TLS reverse proxy with automated GitHub Actions quality gates.

## Live Interactive Demo

Try the running system directly without installing anything locally. The public **DemoMart Nusantara** workspace simulates a 3-store minimarket chain and supports passwordless one-click role switching.

| Surface | URL | What to Explore |
| :--- | :--- | :--- |
| **Landing & Architecture Showcase** | [stockvera.dealnu.web.id](https://stockvera.dealnu.web.id) | Overview, live theme swatches, interactive architecture walkthrough |
| **Backoffice & WMS (1-Click Demo)** | [stockvera.dealnu.web.id/login](https://stockvera.dealnu.web.id/login) | Passwordless login as Owner, Manager, Warehouse, Cashier, or Accountant |
| **Offline-First POS Terminal** | [stockvera.dealnu.web.id/pos](https://stockvera.dealnu.web.id/pos) | Installable cashier PWA, 4 product layouts, offline queue, receipt builder |

Pre-seeded **DemoMart Nusantara** dataset:

- **40** SKUs with multi-UoM conversions, barcodes, and tiered wholesale pricing
- **7** locations (central warehouse, transit hubs, and 3 retail stores)
- **6** staff accounts across `OWNER`, `MANAGER`, `WAREHOUSE`, `ACCOUNTANT`, and `CASHIER` roles
- **14** active expiry batches tracked under FEFO
- **48** completed retail orders across 30 days
- **3** omnichannel marketplace connectors

## Core Capabilities

| Area | Highlights |
| :--- | :--- |
| **Warehouse & Inventory** | Multi-location balances, purchase orders to partial GRN with landed cost, `IN_TRANSIT` inter-branch transfers, blind stock opname with approval, FEFO expiry batches, reorder alerts, multi-UoM (box/pack/pcs), and tiered wholesale pricing |
| **Offline-First POS PWA** | IndexedDB local catalog and queue (Dexie 4), installable Service Worker, 4 configurable product layouts, shift open/cash movement/blind close, dynamic QRIS SSE sandbox, supervisor PIN returns, and 58mm ESC/POS local print bridge |
| **Live Analytics & Compliance** | Real-time KPI and margin/ABC Pareto analytics, custom date-range filtering, Indonesian PMK 131/2024 VAT (12% x 11/12 = 11% effective) Coretax CSV export, and native `.xlsx` exports |
| **Spatial Glass UI & Bilingual** | English default and Bahasa Indonesia built-in (286 parity-checked keys), 5 theme presets including seasonal Winter Frost, 12 WCAG-guardrailed glass templates, `Geist` + `JetBrains Mono` typography with `tabular-nums` |
| **Security & Audit** | PostgreSQL `FORCE ROW LEVEL SECURITY`, immutable `stock_ledger`, strict RBAC role hierarchy, memory-only JWT access tokens with separated Backoffice/POS cookies, SSRF-hardened webhooks, and owner-only staff audit log with archival |

## System Overview

```mermaid
flowchart LR
  Backoffice["Backoffice & WMS Web\n(Next.js 15)"]
  POS["Offline-First POS PWA\n(Next.js 15 + Dexie 4)"]
  Edge["Caddy Reverse Proxy\n(TLS + Security Headers)"]
  API["Go 1.24 Modular Monolith\n(API + Outbox Worker)"]
  PG[("PostgreSQL 17\nFORCE RLS + Immutable Ledger")]
  Redis[("Redis 7\nRate Limits + JTI Denylist")]

  Backoffice --> Edge
  POS --> Edge
  Edge --> API
  API --> PG
  API --> Redis
```

> **For Engineers & Technical Reviewers**
>
> Looking for database internals, security threat modeling, concurrency locking, offline sync protocols, REST routes, CI gates, or VPS resource budgets?
>
> Read the full engineering specification in **[docs/TECHNICAL.md](./docs/TECHNICAL.md)**.
> It covers PostgreSQL 17 `FORCE RLS` & composite tenant FKs (`00001`..`00012`), `inventory.LedgerService` deadlock-free locking and Moving WAC math, exact `shopspring/decimal` precision, idempotent POS sync invariants, v1.9 SSRF/JWT/RBAC hardening, and the complete API surface map.

## Quick Start (Local Development)

Prerequisites: **Go 1.24+**, **Node.js 22+**, **pnpm 10+**, **Docker**, and **Goose CLI**.

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Start local PostgreSQL 17 and Redis 7
pnpm dev:infra:up

# 3. Apply database migrations (00001..00012)
goose -dir apps/api/migrations postgres "$DB_ADMIN_URL" up

# 4. Run the Go API server
pnpm dev:api

# 5. Start the two Next.js 15 clients (in separate terminals)
pnpm --filter @stockvera/backoffice dev   # http://localhost:3000
pnpm --filter @stockvera/pos dev          # http://localhost:3001
```

## Author & Documentation

- **Portfolio Site:** [dealnu.web.id](https://dealnu.web.id)
- **Live Application:** [stockvera.dealnu.web.id](https://stockvera.dealnu.web.id)
- **Technical Deep Dive:** [docs/TECHNICAL.md](./docs/TECHNICAL.md)
- **Design System:** [DESIGN.md](./DESIGN.md)
- **License:** Apache 2.0 ([LICENSE](./LICENSE))
- **Security Policy:** [SECURITY.md](./SECURITY.md)
- **Indonesian Overview:** [README.id.md](./README.id.md)
- **Design & Spec Archive:** [`docs/`](./docs/) (`01-research-and-architecture-decision.md` through `10-ux-scale-audit-and-ai-roadmap.md`, `brand-assets/`, `ui-designs/`)
