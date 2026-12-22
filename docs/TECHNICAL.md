<div align="center">
  <h1>Stockvera Technical Deep Dive</h1>
  <p>Architecture, Database Internals, Security Controls, Sync Protocol & Operations Reference</p>
  <p>
    <a href="../README.md">English (Overview)</a>
    &nbsp;|&nbsp;
    <a href="../README.id.md">Bahasa Indonesia</a>
    &nbsp;|&nbsp;
    <strong>Technical Deep Dive (For Engineers)</strong>
  </p>
</div>

---

This document is written for software engineers, architects, security reviewers, and technical interviewers evaluating Stockvera's implementation. Every path, schema object, endpoint, test suite, and limit cited below corresponds directly to the repository source.

## 1. Runtime Topology & Request Lifecycle

In production (`https://stockvera.dealnu.web.id`), traffic passes through a shared TLS edge proxy into Stockvera's isolated Docker Compose stack (`deploy/prod/docker-compose.prod.yml`). The internal gateway routes API, Backoffice, and POS paths under a single origin so cookies, CSP policies, and service worker scopes stay consistent.

```mermaid
flowchart TB
  Client["Browser / POS PWA"]
  Edge["Edge Caddy 2.10\n(TLS, www -> apex 301)"]
  GW["Internal Gateway Caddy 2.9\n(127.0.0.1:8084, trusted_proxies_strict, zstd/gzip)"]
  BO["Next.js 15 Backoffice\n(:3000, poweredByHeader: false)"]
  POS["Next.js 15 POS PWA\n(:3001, basePath: /pos)"]
  API["Go 1.24 API Server\n(:8080, chi/v5)"]
  Worker["Go 1.24 Outbox Worker\n(stockvera-worker)"]
  PG[("PostgreSQL 17\n(stockvera_prod, FORCE RLS)")]
  Redis[("Redis 7\n(maxmemory 64mb, noeviction, AOF)")]
  Bridge["Local Print Bridge\n(127.0.0.1:9191 -> TCP 9100)"]

  Client -- "HTTPS" --> Edge
  Edge -- "X-Forwarded-For" --> GW
  GW -- "/v1/*, /healthz, /readyz\nX-Real-IP: {client_ip}" --> API
  GW -- "/pos*" --> POS
  GW -- "/*" --> BO
  API --> PG
  API --> Redis
  Worker --> PG
  Worker -- "HTTPS webhook\n(SSRF-guarded dialer)" --> ExtWebhook["External Webhook Targets"]
  Client -. "Optional local print" .-> Bridge
```

Key gateway behaviors (`deploy/prod/Caddyfile.internal`):

- `trusted_proxies static private_ranges` with `trusted_proxies_strict` accepts forwarded headers only from the private edge proxy hop and rejects spoofed client headers from public peers.
- API routes receive `header_up X-Real-IP {client_ip}`. Go's `middleware.ClientIP(r)` consumes that header only when the immediate peer IP belongs to a trusted proxy range.
- Frontend responses receive a strict `Content-Security-Policy` (allowing `connect-src 'self' http://127.0.0.1:9191` solely for the local print bridge), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security`.
- Responses are compressed with `zstd gzip`; the internal gateway strips `Server`, `X-Powered-By`, and `Via`.

## 2. Monorepo & Modular Monolith Boundaries

```text
stockvera/
├── apps/
│   ├── api/                 # Go 1.24 modular monolith (API server + outbox worker)
│   │   ├── cmd/             # server & worker entrypoints
│   │   ├── migrations/      # 12 sequential Goose SQL migrations (00001..00012)
│   │   └── internal/
│   │       ├── core/        # auth, audit, catalog, inventory, preferences, tax, team
│   │       ├── wms/         # suppliers, PO, GRN, transfers, opname, reorder, FEFO batches
│   │       ├── pos/         # registers, shifts, sync pull/push, returns, QRIS SSE
│   │       ├── finance/     # dashboard summary, live/deep analytics, ABC Pareto, Coretax VAT
│   │       ├── billing/     # entitlement matrix & quota enforcement (UI hidden in portfolio edition)
│   │       ├── integration/ # API keys, SSRF-safe webhooks, outbox dispatcher, marketplace channels
│   │       ├── demo/        # idempotent DemoMart Nusantara seeder
│   │       ├── middleware/  # auth + JTI denylist, rate limiter, RBAC, module gate, locale
│   │       ├── platform/    # db.WithTenantTx, httpjson RFC 7807 helpers
│   │       └── db/          # sqlc-generated query layer
│   ├── backoffice/          # Next.js 15 App Router (landing, dashboard, analytics, catalog, wms, inventory, reports, settings, team, help, login)
│   ├── pos/                 # Next.js 15 Offline-First PWA (Dexie 4, Service Worker v3, ESC/POS)
│   ├── print-bridge/        # Go local HTTP-to-TCP:9100 thermal printer relay
│   └── ui-prototype/        # Spatial Glass design exploration studio
├── packages/
│   ├── design-tokens/       # tokens.css & WCAG accent guardrail validator
│   ├── escpos/              # 58mm thermal ESC/POS command & receipt builder
│   └── i18n/                # EN/ID locale dictionaries (286 keys) + verify-parity.mjs
├── deploy/prod/             # Dockerfile.api, Dockerfile.web, docker-compose.prod.yml, Caddyfile.internal
├── docs/                    # Architecture specs (01..10), brand assets, UI designs, TECHNICAL.md
└── tests/load/              # k6 POS/WMS load script (pos_wms_k6.js)
```

Primary Go dependencies (`apps/api/go.mod`): `chi/v5`, `pgx/v5`, `shopspring/decimal`, `golang-jwt/jwt/v5`, `google/uuid`, `redis/go-redis/v9`, and `golang.org/x/crypto` (Argon2id).

## 3. PostgreSQL 17 Multi-Tenant Isolation & Migration Ledger

### 3.1 Row-Level Security Model

- **Dual database roles:** Migrations run under `stockvera_admin`. Application runtime (`api` and `worker`) connects strictly as the non-superuser role `stockvera_app`, which cannot bypass RLS.
- **`ENABLE` + `FORCE ROW LEVEL SECURITY`:** Migrations `00001` through `00012` apply `48` `FORCE ROW LEVEL SECURITY` statements across tenant-scoped tables, binding row access to `current_setting('app.tenant_id', true)`.
- **Scoped transactions:** Handlers execute tenant queries via `db.WithTenantTx`, which sets `app.tenant_id` transaction-locally (`SET LOCAL`) so connection pool reuse can never leak tenant context across requests.
- **Controlled pre-auth lookups:** Unauthenticated operations (login, demo session, API key resolution, refresh rotation, background outbox claiming) use narrow `SECURITY DEFINER` SQL functions (`auth_lookup_user`, `auth_lookup_demo_user`, `auth_lookup_api_key`, `auth_rotate_refresh_token`, `auth_revoke_refresh_token`, `auth_revoke_all_user_tokens`, `outbox_claim_pending_batch`, `audit_list_auto_archive_tenants`).
- **Cross-tenant FK prevention (`00012`):** Tenant-scoped parent tables carry composite `UNIQUE (tenant_id, id)` constraints and child tables reference `(tenant_id, parent_id)` with `ON DELETE CASCADE`, blocking cross-tenant foreign key injection even if application logic were bypassed.

### 3.2 Migration Ledger (`apps/api/migrations/`)

| Version | File | Purpose |
| :---: | :--- | :--- |
| `00001` | `00001_init_foundation.sql` | Tenants, entitlements, subscriptions, usage counters, locations, users, idempotency keys, outbox events, audit logs + RLS |
| `00002` | `00002_auth_and_appearance.sql` | User appearance preferences, refresh tokens, `auth_lookup_user`, initial `auth_bootstrap_tenant` |
| `00003` | `00003_core_catalog_and_ledger.sql` | Tax profiles, products, multi-UoM, barcodes, price tiers, `stock_balances`, `stock_ledger` + RLS |
| `00004` | `00004_ledger_immutability_lock.sql` | Trigger `trg_stock_ledger_immutable` (`enforce_stock_ledger_immutability()`) rejecting `UPDATE`/`DELETE` on `stock_ledger` |
| `00005` | `00005_wms_module.sql` | Suppliers, purchase orders, GRN, inter-branch `IN_TRANSIT` transfers, blind stock opname, reorder alerts |
| `00006` | `00006_pos_module.sql` | Registers, shifts, cash movements, sales orders/items, QRIS intents, supervisor PINs |
| `00007` | `00007_phase4_finance_billing_integrations.sql` | API keys, webhook endpoints/deliveries, `auth_lookup_api_key`, `outbox_claim_pending_batch` |
| `00008` | `00008_auth_refresh_and_hardening.sql` | Refresh token rotation/reuse detection functions (`auth_rotate_refresh_token`, `auth_revoke_refresh_token`) |
| `00009` | `00009_v15_users_batches_channels.sql` | FEFO expiry batches, omnichannel marketplace connectors & SKU mappings |
| `00010` | `00010_v16_audit_settings_and_scale.sql` | Audit log archival metadata, workspace settings, `audit_list_auto_archive_tenants()` |
| `00011` | `00011_v17_security_session_and_glass.sql` | Session controls, glass customization config, `auth_revoke_all_user_tokens`, updated refresh rotation |
| `00012` | `00012_v19_security_and_integrity.sql` | `tenants.is_demo`, composite `(tenant_id, id)` FKs, RLS `user_location_assignments`, `auth_lookup_demo_user` |

## 4. Immutable Stock Ledger, Concurrency & Exact Decimal Accounting

- **Single write gate:** Neither `wms` nor `pos` updates `stock_balances` directly. Every stock mutation (GRN receipt, branch transfer dispatch/receive, opname adjustment, POS sale, return) routes through `inventory.LedgerService`.
- **Append-only enforcement:** Database trigger `trg_stock_ledger_immutable` blocks both `UPDATE` and `DELETE` on `stock_ledger`, making balance history auditable and tamper-evident.
- **Deadlock prevention:** Multi-item transactions sort target rows deterministically by `(location_id, product_id)` before acquiring row locks, preventing AB-BA deadlocks under concurrent POS checkouts, transfers, and GRNs.
- **Costing & units:** `stock_balances` maintains **Moving Weighted Average Cost (WAC)** updated on inbound receipts and GRN landed costs. Multi-UoM items (box/pack/pcs) convert deterministically to base units before ledger insertion. Expiry-tracked SKUs consume stock via FEFO batch selection (`wms/batches_integration_test.go`).
- **Exact numeric precision:** All monetary values use `NUMERIC(18,2)` and quantities use `NUMERIC(18,4)` in PostgreSQL, paired with `shopspring/decimal` in Go. Floating-point arithmetic is prohibited for money and stock calculations.
- **Tax engine (`internal/core/tax`):** Supports Indonesian PMK 131/2024 VAT profiles (12% rate with 11/12 alternate tax base yielding 11% effective retail VAT, 12% luxury goods, and 0% non-PKP) in both tax-inclusive and tax-exclusive modes.

## 5. Offline-First POS Sync Protocol & Integrity Checks

### 5.1 Client Storage & Service Worker

- **Dexie.js 4 (`apps/pos/src/lib/db.ts`):** Caches synced products, UoMs, barcodes, price tiers, tax profiles, registers, and balances locally in IndexedDB, plus a durable FIFO queue for offline orders.
- **Service Worker v3 (`apps/pos/public/sw.js`):** Caches only same-origin successful responses (`response.ok && response.type === "basic"`) to avoid poisoning caches with errors or opaque responses, and returns `Response.error()` cleanly if offline cache lookup misses.
- **Production subpath build:** CI explicitly builds `@stockvera/pos` twice (root and `NEXT_PUBLIC_BASE_PATH=/pos`) to verify assets, manifest icons, and service worker scope match production deployment.

### 5.2 Delta Pull & Idempotent Push

- **Pull (`GET /v1/pos/sync/pull?location_id=...&since_seq=...`):** Streams incremental catalog, pricing, tax, register, and stock snapshot updates since `sync_seq`. For `CASHIER` role tokens, `avg_cost` fields are zeroed server-side.
- **Push (`POST /v1/pos/sync/push`):** Accepts batched orders (`PushOrderInput`) with client-generated UUIDv7 IDs for idempotent replay safety. Re-submitting an already processed order ID returns the original result with `idempotent_replay: true` without double-deducting inventory.

### 5.3 Server-Side POS Integrity Invariants (`apps/api/internal/pos/service.go`)

- **Payment validation:** Exact grand total match and cash tender/change consistency (`ErrPaymentMismatch`).
- **Online price verification:** Online orders must match current catalog pricing (`PRICE_MISMATCH`).
- **Timestamp bounds:** Rejects `occurred_at` outside `[-30d, +5m]` (`INVALID_ORDER_TIME`).
- **Quantity validation:** Rejects fractional quantities on discrete SKUs (`ErrFractionalQtyNotAllowed`).
- **Location & register authorization:** Validates register belongs to location, location type is `STORE` (blocks opening cashier shifts on warehouses like `WH-01`), and cashiers can only operate/list orders for locations mapped in `user_location_assignments` (`ErrLocationMismatch`).
- **Return approvals:** Supervisor PIN verification runs constant-time Argon2id comparison (dummy hash on unknown user), enforces lockout on repeated failures, prevents self-approval for non-`OWNER` accounts, and rejects trivial PINs on non-demo tenants.
- **Thermal hardware:** `packages/escpos` builds 58mm monochrome ESC/POS buffers (`receipt.ts`, `commands.ts`). `apps/print-bridge` relays local browser jobs on `127.0.0.1:9191` to network printers on TCP `9100`.

## 6. Security Architecture & Threat-Model Matrix (v1.9)

| Threat | Control | Implementation |
| :--- | :--- | :--- |
| **Webhook SSRF & DNS rebinding** | Requires `https://` in production; validates host/URL; `net.Dialer.Control` enforces socket-time IP blocklist (loopback, RFC 1918, link-local/metadata `169.254.0.0/16`, IPv6 private, Docker internal); disables HTTP redirects & env proxy; redacts raw Go dial errors before storing delivery logs. | [ssrf.go](../apps/api/internal/integration/ssrf.go), [dispatcher.go](../apps/api/internal/integration/dispatcher.go) |
| **IP spoofing & shared rate-limit bucket** | `trusted_proxies_strict` at Caddy gateway; `middleware.ClientIP(r)` trusts `X-Real-IP` only from private proxy peers; Redis-backed per-IP/route rate limits. | [Caddyfile.internal](../deploy/prod/Caddyfile.internal), [ratelimit.go](../apps/api/internal/middleware/ratelimit.go) |
| **Token theft, session hijack & tab races** | Access tokens stored in JS memory only (never `localStorage`); JWTs carry `iss`, `aud` (`backoffice` or `pos`), and `jti`; immediate Redis+memory JTI denylist on logout; separated `HttpOnly` refresh cookies (`sv_refresh` vs `sv_pos_refresh`) via `X-Stockvera-App`; `BroadcastChannel` + `navigator.locks` serialize multi-tab refresh; refresh token reuse revokes token family. | [jwt.go](../apps/api/internal/core/auth/jwt.go), [api.ts](../apps/backoffice/src/lib/api.ts), [pos-api.ts](../apps/pos/src/lib/pos-api.ts) |
| **Public demo DoS & vandalism** | Passwordless `POST /v1/demo/session` removes demo credentials from frontend bundles; lockout on `is_demo` tenants keys on `(IP, email)` so one actor cannot lock out everyone; production gates block `/v1/demo/seed` and `/v1/audit/archive-now` abuse on demo workspaces. | [handler.go](../apps/api/internal/core/auth/handler.go), [demo/handler.go](../apps/api/internal/demo/handler.go), [audit/handler.go](../apps/api/internal/core/audit/handler.go) |
| **Privilege escalation & sensitive data exposure** | Strict rank check `OWNER(4) > MANAGER(3) > ACCOUNTANT/WAREHOUSE(2) > CASHIER(1)`; last-owner demotion blocked; cashiers receive `403` on `/v1/reports/dashboard-summary` and zeroed `avg_cost`/`valuation` on `/v1/inventory/balances` and `sync/pull`; public API keys are SHA-256 hashed with allowlisted scopes (`catalog:read`, `inventory:read`, `orders:read`). | [team/service.go](../apps/api/internal/core/team/service.go), [inventory/handler.go](../apps/api/internal/core/inventory/handler.go), [integration/handler.go](../apps/api/internal/integration/handler.go) |
| **Error leakage, clickjacking & CSV injection** | RFC 7807 `application/problem+json` for all errors including 404/405 with 5xx internal error redaction and `request_id`; `X-Frame-Options: DENY`, CSP, HSTS, COOP/CORP; CSV formula prefix neutralization (`/^[=+\-@\t\r]/`). | [httpjson.go](../apps/api/internal/platform/httpjson/httpjson.go), [export.ts](../apps/backoffice/src/lib/export.ts) |

For responsible vulnerability disclosure and live sandbox scope rules, see [SECURITY.md](../SECURITY.md).

## 7. REST API Surface Summary (`/v1`)

All authenticated routes in [apps/api/cmd/server/main.go](../apps/api/cmd/server/main.go) pass through `AuthenticateWithDenylist` and `audit.Middleware`, then per-module and per-role middleware.

| Group | Base Path | Key Endpoints & Access |
| :--- | :--- | :--- |
| **Health & Meta** | `/healthz`, `/readyz`, `/v1/meta` | Public liveness/readiness probes and active locale metadata |
| **Auth & Demo** | `/v1/auth/*`, `/v1/demo/session` | Register (`5/15m`), Login (`12/m`), Passwordless Demo Session (`30/m`), Refresh (`30/m`), Logout, Me |
| **Preferences & Workspace** | `/v1/preferences/*`, `/v1/settings/workspace` | Appearance (theme/glass/font), UX preferences, workspace settings (`PUT` restricted to `OWNER`, `MANAGER`) |
| **Catalog & Pricing** | `/v1/locations`, `/v1/tax-profiles`, `/v1/products`, `/v1/pricing/quote` | Read all authenticated roles; create/patch/archive/CSV import restricted to `OWNER`, `MANAGER`, `WAREHOUSE` |
| **Inventory Ledger** | `/v1/inventory/*` | Balances, append-only ledger history, manual movement posting (`OWNER`, `MANAGER`, `WAREHOUSE`) |
| **WMS** | `/v1/wms/*` | Suppliers, POs, partial GRN, `IN_TRANSIT` transfers, blind opname, reorder alerts, FEFO batches (`wms` module + `OWNER`/`MANAGER`/`WAREHOUSE`) |
| **POS** | `/v1/pos/*` | Registers, shifts, cash movements, `sync/pull`, `sync/push`, orders, returns, supervisor PIN (`OWNER`/`MANAGER`), QRIS SSE (`pos` module + `OWNER`/`MANAGER`/`CASHIER`) |
| **Analytics & Reports** | `/v1/analytics/*`, `/v1/reports/*` | Dashboard summary & live/deep analytics (`CASHIER` excluded); margin/ABC & Coretax VAT CSV (`OWNER`, `MANAGER`, `ACCOUNTANT`) |
| **Integrations & Public API** | `/v1/integrations/*`, `/v1/public/*` | API keys, webhooks, deliveries, marketplace channels (`OWNER`/`MANAGER`); `X-API-Key` scoped `/v1/public/products` & `/v1/public/balances` |
| **Team & Audit** | `/v1/team/*`, `/v1/audit/*` | Staff RBAC management (`OWNER`, `MANAGER` with rank check); audit logs, archives, and confirmed `archive-now` (`OWNER` only) |
| **Demo Seeder** | `/v1/demo/seed` | Idempotent 3-store simulation seeder (`OWNER` only; gated to `is_demo` in production) |

## 8. Testing, CI Quality Gates & Production Resource Profile

### 8.1 GitHub Actions Pipeline (`.github/workflows/ci.yml`)

Every push and pull request targeting `main` runs 3 parallel jobs:

1. **`i18n-and-design`:** Runs `node packages/i18n/verify-parity.mjs` verifying 100% key parity between `en` and `id` (`286` keys).
2. **`go-api-and-rls`:** Boots PostgreSQL 17 service, initializes the non-superuser `stockvera_app` role, applies all Goose migrations (`00001`..`00012`), then runs `go vet ./...` and `go test -race -v ./...` across **20 Go test suites** under `apps/api/internal/` plus `apps/print-bridge`.
   - Notable integration suites: `rls_integration_test.go`, `ledger_integration_test.go` (concurrency locking & WAC), `wms_integration_test.go`, `batches_integration_test.go`, `pos_integration_test.go`, `team_integration_test.go`, `integration_integration_test.go`, `ssrf_test.go`, `ratelimit_test.go`, `audit_integration_test.go`, `analytics_integration_test.go`, `finance_integration_test.go`, `channels_integration_test.go`, `demo_integration_test.go`, `wcag_test.go`, `calculator_test.go`, `pricing_test.go`, `auth_test.go`.
3. **`nextjs-build`:** Builds `@stockvera/backoffice`, `@stockvera/pos`, and `@stockvera/pos` again with `NEXT_PUBLIC_BASE_PATH=/pos` to catch base-path regressions.

Load testing script: [`tests/load/pos_wms_k6.js`](../tests/load/pos_wms_k6.js).

### 8.2 Production Container Memory Budget (`deploy/prod/docker-compose.prod.yml`)

The full stack is tuned to run comfortably inside a small multi-app VPS (~1.28 GB combined hard limit):

| Service | Image / Runtime | Memory Limit | Notes |
| :--- | :--- | :---: | :--- |
| `postgres` | `postgres:17-alpine` | `320m` | `pgdata` volume, `init-db.sh` creates `stockvera_app` |
| `redis` | `redis:7-alpine` | `96m` | `--maxmemory 64mb --maxmemory-policy noeviction --appendonly yes` |
| `api` | `stockvera-api` (Go 1.24) | `224m` | `GOMEMLIMIT=160MiB`, healthcheck on `/readyz` |
| `worker` | `stockvera-api` (`stockvera-worker`) | `128m` | `GOMEMLIMIT=96MiB`, transactional outbox dispatcher |
| `backoffice` | Next.js 15 standalone | `224m` | `--max-old-space-size=192`, port `3000` |
| `pos` | Next.js 15 standalone | `224m` | `--max-old-space-size=192`, port `3001`, `/pos` basePath |
| `gateway` | `caddy:2.9-alpine` | `64m` | Bound to `127.0.0.1:8084` behind shared edge proxy |

## 9. Full Specification Archive

Detailed design records and earlier phase documents live alongside this guide:

| No | Document | Contents |
| :---: | :--- | :--- |
| 01 | [01-research-and-architecture-decision.md](./01-research-and-architecture-decision.md) | Competitor research & ADRs (Modular Monolith, RLS, WAC Ledger, Tech Stack) |
| 02 | [02-prd.md](./02-prd.md) | Product requirements, RBAC personas, functional & non-functional requirements |
| 03 | [03-system-architecture.md](./03-system-architecture.md) | C4 diagrams, bounded contexts, locking, idempotency, outbox, observability |
| 04 | [04-database-design.md](./04-database-design.md) | ERD, PostgreSQL 17 DDL, RLS template, WAC numeric simulations, indexing |
| 05 | [05-offline-sync-and-api-spec.md](./05-offline-sync-and-api-spec.md) | IndexedDB design, pull/push sync contract, conflict matrix, RFC 7807, HMAC webhooks |
| 06 | [06-ui-ux-and-workflows.md](./06-ui-ux-and-workflows.md) | Workflow diagrams (PO/GRN, transfers, QRIS checkout, blind opname) & UI designs |
| 07 | [07-security-testing-and-roadmap.md](./07-security-testing-and-roadmap.md) | Threat model, anti-fraud controls, testing pyramid, roadmap & cost estimates |
| 08 | [08-brand-identity-i18n-and-pricing.md](./08-brand-identity-i18n-and-pricing.md) | Brand research, logo construction (incl. 1-bit thermal), WCAG colors, SIL OFL fonts |
| 09 | [09-ui-ux-research-and-design-directions.md](./09-ui-ux-research-and-design-directions.md) | Industry teardowns & visual exploration directions |
| 10 | [10-ux-scale-audit-and-ai-roadmap.md](./10-ux-scale-audit-and-ai-roadmap.md) | UX scale audit, loading/pagination/audit archival design & future roadmap |
| Design | [DESIGN.md](../DESIGN.md) | Frozen Spatial Glass design tokens, radii, shell options, typography, WCAG guardrails |
