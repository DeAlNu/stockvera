# 09 - Riset UI/UX Mendalam, Referensi Industri & 3 Arah Visual Baru Stockvera

**Tanggal:** 17 Desember 2026  
**Tujuan:** Mengangkat standar desain UI/UX Stockvera dari tampilan fungsional datar (*wireframey*) menuju kualitas produk komersial berkarakter tinggi (setara Square, Shopify POS, Katana, Ramp, dan Mercury), dipandu oleh metodologi desain 4 lapis.

---

## 1. Audit Jujur Desain v1 ("Sterile Default" Post-Mortem)

Desain v1 (`docs/ui-designs/01`–`05`) telah bebas dari pelanggaran aksesibilitas dan lolos audit kebersihan dasar, namun secara pengalaman visual masih jatuh ke kategori **"Sterile Default"**:

| Kelemahan Spesifik di v1 | Dampak pada Persepsi Produk | Solusi Terarah untuk v2 |
| :--- | :--- | :--- |
| **1. Terlalu Datar (Flat Wireframe)** | Kartu putih dengan border abu tipis di atas `#F8FAFC` tanpa depth taktil membuat layar terasa seperti mockup admin generik. | Terapkan *micro-elevation* terukur (border hangat + diffused shadow halus 1–2 lapis fokus) dan pemisahan kedalaman zona kerja vs panel aksi. |
| **2. Kartu Produk POS Tanpa Kode Visual** | Kasir membaca 8 kotak identik yang semuanya tampak sama, sehingga pemindaian mata melambat di jam ramai. | Adopsi pola **Square / Shopify Smart Grid**: strip kode warna kategori fungsional (`Groceries`, `Beverages`, `Wholesale`), ikon kategori kustom, dan penekanan visual pada item *fast-moving* vs *low stock*. |
| **3. Shortcut Keyboard Hanya Teks Polos** | Baris shortcut di bawah layar kurang mengundang interaksi cepat kasir. | Tampilkan **Tactile Keycap Badges** (`[F1]`, `[F3]`, `[F8]`) langsung menempel pada kontrol terkait agar memori otot kasir terbentuk cepat. |
| **4. Kurang Visualisasi Alokasi Stok di WMS** | Tabel ledger & kartu KPI hanya menampilkan angka mentah tanpa indikasi proporsi lokasi/ambang batas. | Tambahkan **Stock Allocation Micro-Bars** (Gudang Pusat vs Toko vs In-Transit vs Reorder Point) terinspirasi dari **Katana**. |
| **5. Ikonografi & Ruang Kosong Belum Berkarakter** | Kurangnya ikon vektor kustom spesifik ritel/gudang membuat identitas produk belum terasa kuat jika logo ditutup. | Gunakan ikon vektor kustom non-generik serta pasangan tipografi berkarakter. |
| **6. Filter Kebersihan Saja Belum Cukup** | Audit aksesibilitas dan kerapian berfungsi sebagai pagar kualitas, bukan sumber *creative direction*. | Lengkapi dengan 3 tahap arah desain: riset pola UX industri, arah estetika & komposisi spasial, serta review tipografi dan polesan akhir. |

---

## 2. Teardown 7 Referensi UI/UX Kelas Dunia

### 2.1 Kategori Point of Sale (POS) & Retail
1. **Square POS & Square for Retail:**
   - *Kekuatan Utama:* Standar emas kesederhanaan di konter kasir. Grid item cepat memakai blok warna kategori dan ukuran target sentuh besar, status koneksi/periferal (printer, cash drawer) terlihat jelas dalam satu lirikan tanpa membuka pengaturan.
   - *Pola yang Diadopsi:* Smart Grid kategori berkode warna, keypad angka besar pada checkout tunai, serta pemisahan tegas antara area input (kiri) dan ringkasan pembayaran (kanan).
2. **Shopify POS:**
   - *Kekuatan Utama:* Menggabungkan UI konter yang bersih dengan visibilitas stok lintas cabang secara langsung di halaman item, serta *smart grid* yang bisa diatur kasir/manajer.
   - *Pola yang Diadopsi:* Badge stok cabang pada kartu produk, switcher UoM/diskon kontekstual langsung di dalam baris keranjang, dan modal shift yang rapi.
3. **Lightspeed Retail:**
   - *Kekuatan Utama:* Cepat menangani produk dengan variasi satuan atau varian tanpa memunculkan popup berlapis yang menghambat antrean.
   - *Pola yang Diadopsi:* Pemilihan satuan (`PCS` / `PACK` / `DUS`) langsung *inline* di keranjang maupun modal satu klik.

### 2.2 Kategori Warehouse & Inventory Management (WMS)
4. **Katana Cloud Inventory:**
   - *Kekuatan Utama:* Mengubah data stok & pemesanan yang rumit menjadi status visual yang langsung terbaca (*In Stock*, *Expected*, *Missing*, *Committed*) lewat pill status dan bar alokasi, ditambah *split-pane drawer* untuk detail dokumen tanpa berpindah halaman.
   - *Pola yang Diadopsi:* Bar proporsi stok per lokasi, alur visual `PO -> GRN -> Transfer -> Store`, serta inspeksi detail mutasi lewat *slide-over drawer*.
5. **Odoo 18 Inventory & Barcode App:**
   - *Kekuatan Utama:* Menggunakan *progressive disclosure* (informasi ringkas di permukaan, detail teknis di tab/drawer) dan mode *Barcode PDA* layar penuh untuk staf gudang yang memegang scanner di tangan.
   - *Pola yang Diadopsi:* Filter chip pintar (`[Location: All] [Status: Discrepancy]`), serta antarmuka PDA/Mobile gudang berfokus 1 tugas per layar (*Blind Count*, *Scan Receive*).

### 2.3 Kategori Data-Dense Financial & Operational SaaS
6. **Ramp:**
   - *Kekuatan Utama:* Tabel data padat transaksi dengan kebisingan border seminimal mungkin, hierarki tipografi sangat tajam (angka tabular menonjol, metadata sekunder tenang), dan filter bawaan cerdas.
   - *Pola yang Diadopsi:* Desain tabel `stock_ledger` berketebalan baris optimal, kolom angka rata kanan sempurna (`tabular-nums`), dan filter cepat satu klik.
7. **Mercury:**
   - *Kekuatan Utama:* Estetika editorial tenang namun sangat modern, bilah pencarian global berfungsi sebagai pusat perintah (`Cmd+K`), dan taksonomi status transaksi (`Settled`, `Pending`, `Flagged`) yang elegan.
   - *Pola yang Diadopsi:* Bilah pencarian/perintah terpadu, kartu saldo bersih tanpa dekorasi berlebih, serta *audit trail* kontekstual di panel samping.

---

## 3. Metodologi Desain 4 Lapis

Untuk memastikan UI/UX v2 (maupun implementasi frontend Next.js di Phase 1–3) memiliki kualitas estetika tinggi sekaligus konsisten secara aksesibilitas, proses desain Stockvera melewati 4 tahap berurutan:

1. **Tahap 1: Riset Pola UX Industri:** Memetakan pola antarmuka ritel & pergudangan (POS, dashboard inventori, tabel data padat, alur onboarding) serta kombinasi palet dan tipografi yang teruji.
2. **Tahap 2: Arah Visual & Komposisi:** Menetapkan keputusan estetika, hierarki spasial, ritme layout, dan karakter visual agar antarmuka tidak terasa generik.
3. **Tahap 3: Critique, Tipografi & Polesan:** Melakukan peninjauan ukuran asli layar terhadap spasi, keterbacaan angka tabular, bobot font, dan kejelasan state interaksi.
4. **Tahap 4: Audit Kepatuhan WCAG 2.2:** Memverifikasi rasio kontras warna secara matematis (`>= 4.5:1` teks normal, `>= 3:1` teks besar/batas UI), larangan data fiktif, serta reflow mobile `>= 44px` target sentuh.

**Pipeline Produksi Aset Lokal:** Ikon kustom dan komponen antarmuka dirakit bersama variabel warna dan token desain dalam paket UI kit lokal (`docs/ui-designs/`, disertai ekspor `.fig` dan pratinjau PNG).

---

## 4. Tiga Usulan Arah Visual Baru untuk Stockvera

Semua pasangan warna di bawah ini telah diuji langsung menggunakan `contrast-check.py` (WCAG 2.x AA/AAA).

### Direction A: "Tactile Swiss Industrial" *(Inspirasi: Braun x Square x Ramp)*
- **Karakter:** Presisi instrumen kerja modern. Hangat namun teknikal, menonjolkan kontrol fisik seperti tombol keycap (`F1`–`F8`) dan strip kategori fungsional pada kartu kasir.
- **Palet Warna (Verified WCAG):**
  - Canvas: Warm Alabaster `#F4F3EE` | Surface: Matte White `#FFFFFF` | Border: Warm Stone `#E5E2DC`
  - Primary Text: Deep Graphite `#141518` (rasio **16.43:1** di `#F4F3EE`) | Muted Text: `#44403C` (**10.27:1** di `#FFFFFF`)
  - Primary Accent: Ledger Cobalt `#1D4ED8` (**6.70:1** teks putih)
  - Secondary Tactile Accent: Signal Vermilion `#C2410C` (**5.18:1** teks putih) untuk qty aktif / alert penting
- **Tipografi:** `Plus Jakarta Sans` (display tegas) + `Inter` (UI) + `JetBrains Mono` (keycap shortcut, SKU, angka tabular).
- **Cocok jika:** Ingin nuansa **tool kerja super presisi, cepat, dan modern** bagi kasir ritel maupun staf gudang.

### Direction B: "Warm Editorial Commerce" *(Inspirasi: Shopify POS x Mercury x Retail Modern)*
- **Karakter:** Tenang, premium, tidak melelahkan mata selama shift 8–10 jam, dan tampil sangat berbeda dari mayoritas SaaS B2B berwarna biru standar.
- **Palet Warna (Verified WCAG):**
  - Canvas: Warm Bone `#F7F5F0` | Surface: Soft Ivory `#FFFFFF` | Anchor Sidebar/Topbar: Deep Forest `#0F3D33` (rasio **11.11:1** dengan teks `#F7F5F0`)
  - Primary Text: Espresso Ink `#1F1D1B` (**15.42:1** di `#F7F5F0`)
  - Accents: Sync Mint `#047857` (**5.48:1** teks putih) & Deep Terracotta `#9A3412` (**7.31:1** teks putih) untuk status offline/in-transit
- **Tipografi:** `Instrument Serif` / `Fraunces` (khusus headline & angka valuasi besar) + `Plus Jakarta Sans` / `Inter` + `JetBrains Mono`.
- **Cocok jika:** Ingin positioning brand yang **terlihat mahal, berwibawa, hangat, dan langsung menonjol** dibanding kompetitor lokal (Majoo, Olsera, Moka, Jubelio).

### Direction C: "Obsidian Terminal + Daylight Backoffice" *(Inspirasi: Katana x Raycast x Night-Shift POS)*
- **Karakter:** Dual-environment adaptif berdasarkan pencahayaan nyata tempat kerja:
  - **POS Terminal (Dark Obsidian):** Mengurangi silau layar di konter kasir dan membuat tombol bayar, badge stok menipis, serta barcode scan memantul tajam.
  - **WMS Backoffice (Daylight Crisp):** Latar terang berdensitas tinggi untuk kerja tabel akuntansi, PO, dan opname.
- **Palet Warna (Verified WCAG):**
  - POS Obsidian Canvas: `#0E1117` | Elevated Surface: `#161B22` | Text: `#F0F6FC` (**17.36:1**) | Muted: `#8B949E` (**5.62:1** di `#161B22`)
  - Backoffice Daylight Canvas: `#F6F7F9` | Ink: `#0F172A` (**16.65:1**)
  - Primary Action: Electric Cobalt `#2563EB` (**5.17:1** teks putih) + Crisp Emerald `#047857`
- **Cocok jika:** Ingin **kasir terasa seperti perangkat keras POS modern berkecepatan tinggi** sementara manajer/akuntan tetap nyaman di mode terang.

---

## 5. Pratinjau Konsep Visual

Ketiga papan konsep visual disimpan di `docs/ui-designs/directions/`:
1. `direction-a-swiss-industrial.png` (Tactile Swiss Industrial)
2. `direction-b-warm-editorial.png` (Warm Editorial Commerce)
3. `direction-c-obsidian-daylight.png` (Obsidian POS + Daylight WMS)

Setelah arah desain dipilih, aturan visualnya akan dikunci dalam file `DESIGN.md` di root repo dan seluruh layar UI kit (`stockvera-uiux.figcraft`, `.fig`, dan pratinjau PNG) akan diselaraskan mengikuti arah tersebut.
