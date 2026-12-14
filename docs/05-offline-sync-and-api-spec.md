# 05 — Offline-First Sync Protocol, REST API & Webhook Specification

**Proyek:** Stockvera — Composable Multi-Tenant WMS & Offline-First POS SaaS  
**API Version:** `/v1` (OpenAPI 3.1 + RFC 7807 Problem Details)  

---

## 1. Arsitektur Storage Lokal POS PWA (IndexedDB / Dexie.js)

POS PWA harus mampu mencari 50.000 SKU dalam `< 50 ms` dan bertahan offline `>= 72 jam` tanpa kehilangan data.

### 1.1 Object Stores Lokal (`stockvera_pos_{tenant_id}_{register_id}`)

Isolasi nama database IndexedDB per `tenant_id + register_id` mencegah kebocoran katalog bila perangkat dipakai login akun lain.

| Object Store | Primary Key & Index Penting | Estimasi Ukuran (50.000 SKU) | Fungsi |
| :--- | :--- | :---: | :--- |
| `catalog_products` | `id`, `*sku`, `*name`, `sync_seq` | ~8 MB | Data produk, pajak, status aktif |
| `catalog_uoms` | `id`, `product_id`, `uom_code` | ~4 MB | Daftar satuan (Pcs/Pack/Dus), faktor konversi & harga dasar |
| `catalog_barcodes` | `barcode` (Primary/Unique), `product_uom_id` | ~5 MB | Lookup barcode instan $O(1)$ dari scanner HID |
| `catalog_price_tiers` | `id`, `[product_uom_id+customer_group_code]` | ~3 MB | Aturan harga bertingkat grosir/member |
| `stock_snapshots` | `product_id` | ~2 MB | Estimasi stok outlet terbaru saat terakhir sync |
| `active_shift` | `id`, `status` | < 10 KB | Shift kasir aktif (`OPEN`), modal awal & running total |
| `parked_carts` | `id`, `parked_at` | < 100 KB | Keranjang transaksi yang di-hold sementara |
| `pending_sync_queue` | `++seq`, `entity_type`, `client_tx_id`, `status` | ~1–10 MB | Antrean mutasi FIFO yang belum ter-sync ke server |
| `sync_meta` | `key` | < 5 KB | Cursor terakhir (`last_sync_seq`), `last_synced_at`, `device_token` |

**Total Footprint:** ~22–32 MB (jauh di bawah kuota IndexedDB browser modern yang umumnya >= 1–2 GB) serta **Serwist Service Worker** melakukan *pre-caching* seluruh aset JS/CSS/font shell POS agar aplikasi tetap terbuka meski browser direfresh saat offline total.

---

## 2. Protokol Sinkronisasi Dua Arah

### 2.1 Downstream Delta Sync (`GET /v1/pos/sync/pull`)
- **Initial Bootstrap:** Saat terminal baru diaktifkan (`since_seq = 0`), server mengirimkan paket katalog bertahap (`limit=1000` per batch, terkompresi Brotli/Gzip).
- **Incremental Delta:** Secara periodik (tiap 60 detik saat online, atau sesudah reconnect), PWA memanggil:
  `GET /v1/pos/sync/pull?location_id={uuid}&since_seq={last_sync_seq}&limit=500`
- Server mengembalikan:
  - `upserts`: perubahan `products`, `product_uoms`, `product_barcodes`, `price_tiers`, dan delta `stock_snapshots` sejak `since_seq`.
  - `deletes`: ID produk/barcode yang memiliki `deleted_at IS NOT NULL` agar dihapus dari cache pencarian lokal.
  - `next_sync_seq`: cursor terbaru untuk disimpan di `sync_meta`.
- **Full Re-Bootstrap Guard:** Jika `since_seq` lebih tua dari *retention window* (mis. kasir offline > 30 hari) atau checksum skema lokal berubah, server mengembalikan `requires_full_resync: true` sehingga client otomatis mengunduh ulang snapshot bersih.

### 2.2 Upstream Sync Queue (`POST /v1/pos/sync/push`)
Setiap aksi transaksi di POS saat offline maupun online ditulis **terlebih dahulu ke IndexedDB lokal** (*local-first write*) baru dikirim ke server agar UI kasir tidak pernah menunggu jaringan (*zero UI blocking* untuk pembayaran Tunai/Static QRIS/EDC):

- **Urutan FIFO Deterministik dalam 1 Batch:**
  1. `SHIFT_OPEN` (`pos_shifts`)
  2. `SALES_ORDER` (`sales_orders` + `items` + `payments`)
  3. `CASH_MOVEMENT` (`shift_cash_movements`)
  4. `SHIFT_CLOSE` (`pos_shifts`)
- **Idempotency Guarantee:** Setiap item antrean membawa `client_tx_id` (UUIDv7 yang di-generate di browser). Server memakai UUID tersebut sebagai Primary Key & `idempotency_keys` sehingga retry jaringan tidak akan pernah memotong stok dua kali.
- **Retry Policy:** Exponential backoff + jitter (`2s -> 4s -> 8s -> 16s -> max 60s`).
- **Partial Batch Handling:** Endpoint `push` memproses tiap item dalam transaksi DB-nya sendiri dan mengembalikan array status per `client_tx_id` (`ACCEPTED`, `DUPLICATE_IGNORED`, atau `REJECTED_PERMANENT`). Item yang sukses langsung dihapus dari `pending_sync_queue`; item `REJECTED_PERMANENT` dipindah ke `failed_sync_review` untuk ditinjau Supervisor tanpa memacetkan antrean berikutnya.

### 2.3 Sequence Diagram: Offline Checkout hingga Reconnect Sync

```mermaid
sequenceDiagram
    actor Cashier as Kasir
    participant POS as POS PWA (UI + Dexie)
    participant SW as Sync Worker (Browser)
    participant API as Go API (/v1/pos/sync/push)
    participant Ledger as Inventory Ledger + PostgreSQL

    Note over Cashier,POS: Koneksi Internet Putus (OFFLINE)
    Cashier->>POS: Scan Barcode & Bayar Tunai
    POS->>POS: Generate UUIDv7 + Simpan ke pending_sync_queue
    POS-->>Cashier: Cetak Struk ESC/POS (< 1 detik)

    SW->>API: Retry Push (Network Error)
    Note over SW: Exponential Backoff menunggu online

    Note over Cashier,API: Internet Kembali Tersambung (ONLINE)
    SW->>API: POST /v1/pos/sync/push (Batch FIFO + Idempotency Key)
    API->>Ledger: BEGIN TX + SET LOCAL tenant_id
    API->>Ledger: Cek idempotency_keys (belum ada)
    API->>Ledger: Lock stock_balances ORDER BY location_id, product_id
    API->>Ledger: Insert stock_ledger (-qty_base) + Update balance
    API->>Ledger: Insert sales_orders + outbox_events + idempotency_keys
    API->>Ledger: COMMIT TX
    API-->>SW: 200 OK (results: ACCEPTED per client_tx_id)
    SW->>POS: Hapus item dari pending_sync_queue
    SW->>API: GET /v1/pos/sync/pull?since_seq=...
    API-->>POS: Update stok & katalog lokal terbaru
```

---

## 3. Matriks Resolusi Konflik Offline

| Skenario Konflik | Penyebab Umum | Kebijakan Resolusi Stockvera | Jejak Audit & Tindak Lanjut |
| :--- | :--- | :--- | :--- |
| **Stok online ternyata habis/kurang saat sync** | 2 kasir offline menjual item tersisa 1 pcs bersamaan, atau WMS baru mengeluarkan barang | **TETAP TERIMA** transaksi POS (`has_stock_exception = true`). Jangan pernah menolak uang yang sudah diterima kasir. | Saldo sementara boleh minus; memicu item otomatis di *Inventory Exception Queue* untuk investigasi/opname Manager. |
| **Harga produk berubah di Backoffice saat kasir offline** | Admin menaikkan harga saat toko putus koneksi | **HORMATI HARGA STRUK FISIK** (`unit_price` dari klien). Hitung selisih harga vs harga server saat ini. | Simpan `has_price_variance = true` & catat selisih di `audit_logs` untuk transparansi margin. |
| **Produk diarsipkan/nonaktif saat offline** | SKU dinonaktifkan admin ketika POS belum pull delta | **TETAP TERIMA** transaksi historis agar laporan uang kasir cocok. | Tandai warning di audit log; delta pull berikutnya akan menghapus SKU dari katalog kasir. |
| **Kasir mencoba bayar Dynamic QRIS saat offline** | Gateway Midtrans/Xendit butuh komunikasi server real-time | **BLOKIR DI UI SECARA PROAKTIF:** tombol *Dynamic QRIS* otomatis nonaktif saat status navigator offline. | Kasir diarahkan memilih *Tunai*, *EDC*, atau *Static QRIS (verifikasi manual)*. |
| **Duplikasi push karena timeout jaringan** | Server sudah commit tapi respons HTTP putus sebelum sampai ke browser | **IDEMPOTENT RETURN:** Server mendeteksi `client_tx_id` sudah ada dan mengembalikan status `DUPLICATE_IGNORED` (200 OK). | Nol pemotongan stok ganda; browser membersihkan antrean dengan aman. |

---

## 4. Kontrak REST API (`/v1`)

### 4.1 Autentikasi & Header Standar
- **Backoffice & POS User:** `Authorization: Bearer <JWT_Access_Token>` (masa berlaku 15 menit) + `Refresh Token` via `HttpOnly; Secure; SameSite=Lax` cookie (atau device-bound token untuk PWA offline hingga 7 hari).
- **POS Register Context:** `X-Register-Id: <uuid>` untuk operasi kasir.
- **Public API Integrasi Eksternal:** `X-Api-Key: stockvera_live_<prefix>_<secret>` (disimpan hash SHA-256 di DB).
- **Localization:** `Accept-Language: en` (default) atau `id` — menentukan bahasa pesan error API (RFC 7807 `detail`).
- **Idempotency:** `Idempotency-Key: <uuidv7>` pada seluruh endpoint mutasi `POST`.

### 4.2 Standar Format Error — RFC 7807 (`application/problem+json`)

```json
{
  "type": "https://api.stockvera.com/errors/insufficient-stock",
  "title": "Insufficient Stock",
  "status": 422,
  "detail": "Stok lokasi Gudang Pusat untuk SKU 'MNY-1L' hanya tersisa 10 PCS, tidak cukup untuk mutasi 24 PCS.",
  "instance": "/v1/wms/transfers/019b12ab-1111-7000-8000-000000000001/dispatch",
  "request_id": "req_019b12ab99997000",
  "errors": [
    {
      "product_id": "019b12aa-0000-7000-8000-000000000101",
      "available_base_qty": "10.0000",
      "requested_base_qty": "24.0000"
    }
  ]
}
```

### 4.3 Daftar Endpoint Inti

| Domain | Method & Path | Deskripsi | Guard / Entitlement |
| :--- | :--- | :--- | :--- |
| **IAM & Auth** | `POST /v1/auth/login` | Login email + password, return JWT + tenant entitlements | Public |
| | `POST /v1/auth/verify-pin` | Verifikasi Supervisor PIN untuk override POS | Authenticated |
| **Core Catalog** | `GET/POST /v1/catalog/products` | Daftar & buat produk beserta UoM, barcode, tier price | Core |
| | `POST /v1/catalog/import` | Bulk import CSV/Excel produk & saldo awal | Core (`owner`/`wh_mgr`) |
| **Inventory** | `GET /v1/inventory/balances` | Cek stok real-time & WAC per lokasi | Core |
| | `GET /v1/inventory/ledger` | Kartu stok immutable per produk & lokasi | Core |
| **WMS** | `POST /v1/wms/purchase-orders` | Buat PO ke supplier | `wms_enabled` |
| | `POST /v1/wms/grns` | Terima barang (GRN parsial/penuh) -> update WAC & ledger | `wms_enabled` |
| | `POST /v1/wms/transfers/{id}/dispatch` | Kirim mutasi stok antar lokasi (`IN_TRANSIT`) | `wms_enabled` |
| | `POST /v1/wms/transfers/{id}/receive` | Terima barang mutasi di lokasi tujuan | `wms_enabled` |
| | `POST /v1/wms/opnames/{id}/approve` | Setujui selisih opname & post jurnal penyesuaian | `wms_enabled` |
| **POS & Sync** | `GET /v1/pos/sync/pull` | Delta sync katalog, harga bertingkat, stok ke POS PWA | `pos_enabled` |
| | `POST /v1/pos/sync/push` | Push batch shift & transaksi offline FIFO idempoten | `pos_enabled` |
| | `POST /v1/pos/payments/qris` | Generate Dynamic QRIS (Midtrans/Xendit) | `pos_enabled` |
| | `GET /v1/pos/payments/{id}/stream` | SSE stream status pembayaran QRIS real-time | `pos_enabled` |
| | `POST /v1/pos/orders/{id}/returns` | Retur/void transaksi (wajib `supervisor_pin_token`) | `pos_enabled` |
| **Reports** | `GET /v1/reports/sales-margin` | Penjualan, HPP, margin kotor | `pos_enabled` / Finance |
| | `GET /v1/reports/tax-ppn` | Ekspor rekap DPP, DPP 11/12 & PPN (siap Coretax) | Finance / Owner |
| **Integration** | `POST /v1/integrations/webhooks` | Daftarkan endpoint webhook keluar + secret HMAC | `public_api_enabled` |
| **Billing** | `POST /v1/billing/checkout` | Buat sesi checkout langganan (Stripe / Midtrans / Xendit) | Owner |
| | `POST /v1/billing/portal` | Buka portal manajemen langganan & faktur | Owner |
| | `POST /v1/billing/webhooks/{provider}` | Terima status pembayaran langganan & update entitlement | Signed Webhook |

### 4.4 Contoh Payload Request & Response

#### A. `POST /v1/pos/sync/push` (Request)
```json
{
  "register_id": "019b1200-1000-7000-8000-000000000010",
  "location_id": "019b1200-2000-7000-8000-000000000002",
  "items": [
    {
      "client_tx_id": "019b1250-aaaa-7000-8000-000000000501",
      "entity_type": "SALES_ORDER",
      "occurred_at": "2026-12-14T08:30:12+07:00",
      "payload": {
        "id": "019b1250-aaaa-7000-8000-000000000501",
        "shift_id": "019b1240-bbbb-7000-8000-000000000100",
        "receipt_number": "POS-TKA-20261214-0042",
        "is_offline_created": true,
        "items": [
          {
            "product_id": "019b12aa-0000-7000-8000-000000000101",
            "product_uom_id": "019b12aa-0000-7000-8000-000000000102",
            "qty_uom": "5.0000",
            "conversion_to_base": "1.0000",
            "unit_price": "14000.00",
            "discount_amount": "0.00",
            "tax_amount": "6936.94",
            "line_total": "70000.00"
          }
        ],
        "payments": [
          {
            "id": "019b1250-cccc-7000-8000-000000000502",
            "method": "CASH",
            "amount": "70000.00",
            "tendered_amount": "100000.00",
            "change_amount": "30000.00"
          }
        ],
        "grand_total": "70000.00"
      }
    }
  ]
}
```

#### B. `POST /v1/pos/sync/push` (Response `200 OK`)
```json
{
  "processed_at": "2026-12-14T08:35:01+07:00",
  "results": [
    {
      "client_tx_id": "019b1250-aaaa-7000-8000-000000000501",
      "status": "ACCEPTED",
      "flags": ["NEGATIVE_STOCK_EXCEPTION"]
    }
  ]
}
```

### 4.5 Outgoing Webhook Signature (HMAC-SHA256)
Setiap webhook keluar menyertakan header:
- `X-Stockvera-Event: inventory.stock_changed`
- `X-Stockvera-Delivery-Id: <uuid>`
- `X-Stockvera-Timestamp: 1797212101`
- `X-Stockvera-Signature: t=1797212101,v1=<hex_hmac_sha256>`

Formula verifikasi pada sistem penerima:
`expected = HMAC_SHA256(webhook_secret, timestamp + "." + raw_request_body)` (dengan toleransi *replay window* <= 5 menit).
