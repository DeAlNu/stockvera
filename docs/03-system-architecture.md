# 03 — System Architecture & Technical Blueprint

**Proyek:** Stockvera — Composable Multi-Tenant WMS & Offline-First POS SaaS  
**Gaya Arsitektur:** Composable Modular Monolith + Unified Stock Ledger + Decoupled Clients  

---

## 1. Diagram Arsitektur C4

### 1.1 Level 1 — System Context Diagram

```mermaid
flowchart LR
    Cashier["Kasir Outlet (POS Terminal)"] -->|"Checkout, Shift, Scan"| Stockvera["Platform Stockvera (WMS & POS SaaS)"]
    WHStaff["Staf & Manager Gudang"] -->|"PO, Receiving, Transfer, Opname"| Stockvera
    Owner["Owner & Finance"] -->|"Master SKU, Harga, Laporan, Pajak"| Stockvera

    Stockvera -->|"Dynamic QRIS & Status Callback"| PG["Payment Gateway (Midtrans / Xendit)"]
    Stockvera -->|"WebUSB / WebSerial / Local Print Bridge"| Hardware["Periferal (Printer Thermal ESC/POS, Cash Drawer, Scanner)"]
    Stockvera <-->|"Public REST API & HMAC Webhooks"| ExtSys["Sistem Eksternal (ERP, Marketplace, POS Pihak Ke-3)"]
```

### 1.2 Level 2 — Container Diagram

```mermaid
flowchart TB
    subgraph ClientLayer["Client & Edge Layer"]
        Backoffice["Backoffice & WMS Web (Next.js 15 App Router)"]
        POSApp["POS Terminal PWA (Next.js + Serwist SW)"]
        IDB[("IndexedDB / Dexie.js (Katalog & Sync Queue)")]
        PrintBridge["Go Local Print Bridge (Opsional Localhost HTTP/WS)"]
        POSApp <--> IDB
        POSApp -->|"WebUSB / WebSerial"| Printer["Printer Thermal & Cash Drawer"]
        POSApp -->|"LAN TCP 9100 / Safari Fallback"| PrintBridge
        PrintBridge --> Printer
    end

    subgraph CloudEdge["API Edge"]
        Proxy["Reverse Proxy / API Gateway (TLS 1.3, Rate Limit, WAF)"]
    end

    Backoffice -->|"HTTPS REST / SSE"| Proxy
    POSApp -->|"HTTPS Sync & Checkout"| Proxy

    subgraph AppCore["Backend Runtime (Go 1.24+ Modular Monolith)"]
        API["Go HTTP Server (chi + Auth/RLS + Entitlement Middleware)"]
        Worker["Go Background Worker (Outbox, Webhook, Alert, QRIS Poller)"]
    end

    Proxy --> API

    subgraph DataInfra["Data & Messaging Infrastructure"]
        PG[("PostgreSQL 17 Primary (RLS + ACID Ledger)")]
        PGRead[("PostgreSQL Read Replica (Analytics & Reports)")]
        Redis[("Redis 7 (Cache, Rate Limit, Token Revocation, PubSub)")]
        S3[("Object Storage S3/R2 (Ekspor CSV/PDF, Lampiran GRN)")]
    end

    API -->|"pgx/v5 Primary"| PG
    API -->|"Heavy Reports"| PGRead
    PG -.->|"Streaming Replication"| PGRead
    API <--> Redis
    Worker --> PG
    Worker <--> Redis
    API --> S3
    Worker -->|"HMAC-SHA256"| ExtWebhook["External Webhook Endpoints"]
    PGPayment["Midtrans / Xendit"] -->|"Payment Webhook"| Proxy
```

### 1.3 Level 3 — Internal Bounded Context & Dependency Rules

Di dalam binary Go (`apps/api`), modul dipisahkan menjadi package `internal/modules/*` dengan aturan ketergantungan **satu arah** (*acyclic dependency*). Modul `wms` dan `pos` **dilarang keras** mengakses tabel `stock_balances` atau `stock_ledger` secara langsung lewat SQL sendiri. Keduanya wajib memanggil kontrak Go interface `inventory.LedgerService`.

```mermaid
flowchart TB
    Gateway["HTTP / Public API / Sync Router"] --> AuthMW["Middleware: Auth + RLS Tenant Context + Entitlement Guard"]

    AuthMW --> CoreIAM["Module: core/iam (Tenants, Users, RBAC, Entitlements, Locations)"]
    AuthMW --> CoreCatalog["Module: core/catalog (Products, Multi-UoM, Barcodes, Price Tiers, Tax)"]
    AuthMW --> WMS["Module: wms (Suppliers, PO, GRN, Transfers, Opname)"]
    AuthMW --> POS["Module: pos (Registers, Shifts, Sales Orders, Returns, Payments)"]
    AuthMW --> Finance["Module: finance (Stock Card, WAC Valuation, Sales Margin, Coretax Export)"]
    AuthMW --> Integration["Module: integration (API Keys, Public API, Outgoing Webhooks)"]

    WMS -->|"PostInbound / ReserveTransit / Adjust"| CoreInv["Module: core/inventory (Immutable Stock Ledger & Balance Engine)"]
    POS -->|"PostOutbound / PostReturn"| CoreInv
    WMS --> CoreCatalog
    POS --> CoreCatalog
    Finance -->|"Read-Only Queries"| CoreInv
    Finance -->|"Read-Only Queries"| POS
    CoreInv -->|"Transactional Write"| Outbox["Outbox Table (outbox_events)"]
    Integration --> Outbox
```

**Aturan Arsitektur Internal (Enforced by CI Linter / `depguard`):**
1. `core/inventory` tidak boleh mengimpor package `wms` maupun `pos`.
2. `wms` dan `pos` tidak boleh saling mengimpor satu sama lain secara langsung; komunikasi lintas domain hanya melalui `core/inventory`, `core/catalog`, atau event di `outbox_events`.
3. `Entitlement Guard` memeriksa `tenant_entitlements` (di-cache di Redis selama 60 detik dengan invalidasi aktif saat paket berubah) untuk menolak request ke modul yang tidak dibeli tenant (`403 Forbidden`).

---

## 2. Struktur Monorepo Profesional

```text
stockvera/
├── apps/
│   ├── api/                               # Go Modular Monolith + Worker
│   │   ├── cmd/
│   │   │   ├── server/main.go             # HTTP API entrypoint
│   │   │   └── worker/main.go             # Outbox, Webhook & Cron worker
│   │   ├── internal/
│   │   │   ├── platform/                  # Config, DB pgx pool, RLS tx wrapper, Redis, Logger, Telemetry
│   │   │   ├── middleware/                # Auth JWT/APIKey, TenantRLS, EntitlementGuard, Idempotency
│   │   │   └── modules/
│   │   │       ├── iam/                   # Tenancy, Users, Roles, Locations, Entitlements
│   │   │       ├── catalog/               # Products, UoMs, Barcodes, PriceTiers, TaxProfiles
│   │   │       ├── inventory/             # LedgerService, WAC Calculator, StockBalances, Opname engine
│   │   │       ├── wms/                   # PO, GRN, Stock Transfers, Bin Locations
│   │   │       ├── pos/                   # Registers, Shifts, Checkout, Sync Pull/Push, QRIS adapters
│   │   │       ├── finance/               # Stock Card, Margin, Coretax PPN Export
│   │   │       └── integration/           # Public API gateway, Webhook dispatcher
│   │   ├── migrations/                    # Goose SQL migrations (up/down + RLS policies)
│   │   └── sqlc/                          # sqlc.yaml + SQL query definitions + generated Go code
│   ├── backoffice/                        # Next.js 15 Web Portal (Owner, WMS, Finance, Settings)
│   ├── pos/                               # Next.js 15 Offline-First PWA (Kasir + Dexie.js + Serwist)
│   └── print-bridge/                      # Lightweight Go Local Print Bridge (TCP 9100 / USB / Serial)
├── packages/
│   ├── contracts/                         # OpenAPI 3.1 spec + generated TypeScript types & Zod schemas
│   ├── ui/                                # Shared shadcn/ui design system + POS keyboard primitives
│   └── escpos/                            # Shared ESC/POS receipt builder & 58mm/80mm layout formatter
├── infra/
│   ├── docker/                            # Dockerfile multi-stage, docker-compose.dev.yml
│   ├── k8s/                               # Helm/Kubernetes manifests (API, Worker, PG, Redis)
│   └── observability/                     # Prometheus rules, Grafana dashboards, OpenTelemetry config
└── docs/                                  # PRD, ADR, Arsitektur, DB Schema, Sync Spec, Roadmap
```

---

## 3. Mekanisme Concurrency, Locking & Anti-Overselling

### 3.1 Deterministic Row-Level Locking (Anti-Deadlock & Anti-Lost Update)
Saat beberapa kasir atau transaksi WMS memotong/menambah stok untuk SKU yang sama secara bersamaan, race condition dicegah dengan **Pessimistic Row Locking** di dalam transaksi ACID PostgreSQL:

1. Kumpulkan seluruh pasangan `(location_id, product_id)` dari item transaksi yang akan dimutasi.
2. **Urutkan secara deterministik** berdasarkan `(location_id ASC, product_id ASC)` sebelum query database dijalankan. Pengurutan ini **menghilangkan risiko Deadlock** ketika Transaksi A menyentuh (SKU-1, SKU-2) dan Transaksi B menyentuh (SKU-2, SKU-1).
3. Jalankan `SELECT qty_on_hand, avg_cost FROM stock_balances WHERE tenant_id = $1 AND location_id = $2 AND product_id = $3 FOR UPDATE`.
4. Hitung saldo baru & WAC baru secara deterministik.
5. `INSERT` baris immutable ke `stock_ledger` dengan mencatat `qty_before` dan `qty_after`.
6. `UPDATE` `stock_balances` dengan `qty_after` dan `avg_cost` baru, lalu `COMMIT`.

**Aturan Stok Negatif:**
- Untuk mutasi **WMS online** (Transfer Out / Adjustment Out): wajib **menolak** jika `qty_on_hand < qty_requested` (`422 Insufficient Stock`), kecuali tenant secara eksplisit mengaktifkan kebijakan `allow_negative_stock = true`.
- Untuk mutasi **POS Offline Sync**: transaksi sudah terjadi di dunia nyata (pelanggan sudah membayar dan membawa barang). Sistem **tetap mencatat ledger** meski saldo menjadi negatif, dan menandai item tersebut pada **Inventory Exception Queue** agar Manager melakukan opname/investigasi.

### 3.2 Idempotency Keys
Setiap request mutasi kritis (`POST /v1/pos/sync/push`, `POST /v1/pos/orders`, `POST /v1/wms/grns`, `POST /v1/wms/transfers/*/dispatch`) wajib membawa UUIDv7 unik (`Idempotency-Key` header atau `client_tx_id` di payload):
- Middleware memeriksa tabel `idempotency_keys (tenant_id, key)`.
- Jika sudah ada dan status `COMPLETED`, server langsung mengembalikan response tersimpan (`200/201`) tanpa menjalankan ulang mutasi stok atau pembayaran.
- Jika hash payload berbeda untuk key yang sama, kembalikan `409 Conflict / 422 Unprocessable Entity`.

### 3.3 Transactional Outbox Pattern
Agar pembaruan stok dan pengiriman webhook/notifikasi stok menipis selalu konsisten tanpa *dual-write problem*:
1. `core/inventory` menulis ke `stock_ledger` + `stock_balances` **dan** menulis event (mis. `inventory.stock_changed`) ke tabel `outbox_events` dalam **1 transaksi PostgreSQL yang sama**.
2. `cmd/worker` melakukan polling ringan (`SELECT ... FOR UPDATE SKIP LOCKED LIMIT 50`) atau LISTEN/NOTIFY untuk memproses `outbox_events`:
   - Mengevaluasi apakah `qty_on_hand <= reorder_point` -> mengirim alert ke backoffice/email.
   - Mengirim payload HTTP bertanda tangan HMAC-SHA256 ke `webhook_endpoints` milik tenant.
   - Memperbarui statistik agregat atau cache Redis.

---

## 4. Arsitektur Hardware & Peripheral POS

```mermaid
flowchart LR
    POSUI["POS PWA UI"] --> EscPosPkg["packages/escpos (58mm / 80mm Byte Builder)"]
    EscPosPkg -->|"Opsi 1: Chrome/Edge Desktop"| WebAPI["WebUSB / WebSerial API"]
    EscPosPkg -->|"Opsi 2: LAN Printer / iOS / Fallback"| Bridge["Go Local Print Bridge (127.0.0.1:9191)"]
    EscPosPkg -->|"Opsi 3: Universal Fallback"| BrowserPrint["Browser Print PDF Thermal CSS"]

    WebAPI -->|"USB / Virtual COM"| ThermalUSB["Printer Thermal USB/Serial + Cash Drawer RJ11"]
    Bridge -->|"Raw TCP Port 9100"| ThermalLAN["Printer Thermal Ethernet/WiFi"]
    Bridge -->|"OS Spooler / Serial"| ThermalUSB
```

1. **Barcode Scanner:**
   - Mayoritas scanner USB/Bluetooth di ritel Indonesia beroperasi dalam mode **HID Keyboard Wedge** (mengirim karakter barcode sangat cepat diakhiri `Enter`).
   - POS PWA menangkap input via *global scan listener* (mendeteksi kecepatan antar-karakter < 50 ms atau fokus pada input scanner utama) sehingga kasir tidak perlu mengklik kolom pencarian sebelum men-scan.
2. **Printer Thermal (58mm & 80mm) + Cash Drawer:**
   - Lapisan pembangun struk (`packages/escpos`) menghasilkan array byte standar **ESC/POS** (termasuk perintah kick cash drawer `ESC p 0 25 250`).
   - **Mode Primer (Zero-Install):** WebUSB / WebSerial langsung dari Chrome/Edge di Windows, Linux, Android, dan macOS.
   - **Mode Sekunder (`apps/print-bridge`):** Aplikasi tray/service ringan Go (< 15 MB) yang mendengarkan `http://127.0.0.1:9191/print` untuk meneruskan byte ESC/POS ke printer jaringan IP (port 9100) atau printer Windows spooler bila WebUSB tidak mendukung driver tertentu.

---

## 5. Deployment, Scalability & Observability

### 5.1 Topologi Deployment & Scaling
- **Stateless API Pods (`apps/api/cmd/server`):** Dapat di-scale horizontal otomatis (*HPA*) di balik Load Balancer (Cloud Run / Kubernetes / VPS Docker Swarm) karena seluruh state session & pubsub disimpan di PostgreSQL & Redis.
- **Worker Pods (`apps/api/cmd/worker`):** Menjalankan background job dengan *row locking* (`SKIP LOCKED`) sehingga aman dijalankan > 1 replika tanpa pemrosesan ganda.
- **Database Scaling Path:**
  - *Stage 1 (0–200 tenant):* 1 Primary PostgreSQL 17 + PgBouncer (transaction pooling, catatan penting: gunakan `SET LOCAL` di dalam transaksi agar kompatibel penuh dengan PgBouncer transaction mode!).
  - *Stage 2 (200–2.000 tenant):* Primary + 1 Read Replica khusus query laporan `finance` & analitik + partisi bulanan `stock_ledger` dan `sales_orders`.
  - *Stage 3 (2.000+ tenant):* Sharding tenant berbasis *Cell Architecture* (Tenant A–M di Cluster 1, N–Z di Cluster 2).

### 5.2 Observability Stack
- **Structured Logging:** `log/slog` format JSON di seluruh layanan dengan field standar `request_id`, `tenant_id`, `user_id`, `module`, `latency_ms`.
- **Distributed Tracing:** OpenTelemetry SDK pada Go HTTP handler, `pgx` tracer, dan worker outbox.
- **Metrics & Alerting:** Prometheus (`/metrics`) memantau HTTP P95/P99 latency, jumlah `pending_outbox_events`, `webhook_failure_rate`, koneksi pool `pgxpool`, dan *dead-letter queue* sync POS.
- **Backup & Disaster Recovery:** PostgreSQL **Point-In-Time Recovery (PITR)** dengan WAL archiving ke Object Storage (RPO <= 5 menit, RTO <= 30 menit).
