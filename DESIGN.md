# Stockvera Design System & Architecture Freeze (DESIGN.md)

**Status:** Locked (Phase 0A)
**Primary Visual Identity:** Spatial Glass (Two-Layer Material Architecture)
**Default Typography:** `Geist` (UI & Monetary Figures) + `JetBrains Mono` (SKU, Barcode, Receipts)

---

## 1. Non-Negotiable Spatial Glass Principles (Two-Layer Material Rule)

1. **Content Layer (100% Solid Opaque):**
   All operational data containers (product SKU cards, checkout carts, Stock Ledger tables, KPI cards, form inputs, and monetary totals) MUST use solid opaque surfaces (`var(--sv-surface)`). Never apply backdrop blur or low opacity to data tables or product cards.
2. **Control & Floating Layer (Frosted Spatial Glass):**
   Frosted translucent material (`backdrop-filter: blur(var(--sv-glass-blur)) saturate(var(--sv-glass-sat))` + `1px` specular rim highlight) is reserved strictly for floating navigation and overlays:
   - Detached **Floating Rail** (`78px` left dock, default navigation shell)
   - Floating **Top Context Capsule**
   - Floating **Checkout / Modal Sheets**
   Never stack glass on top of glass.
3. **Concentric Squircle Geometry (Locked):**
   - Outer floating capsules & rails: `--sv-radius-outer: 24px`
   - Inner solid content panels & product cards: `--sv-radius-card: 20px`
   - Action buttons, inputs & chips: `--sv-radius-btn: 14px`
   - Compact badges & keycaps: `--sv-radius-badge: 8px`
4. **Solid High-Urgency POS Actions:**
   Primary payment buttons (`Pay Now`), `OFFLINE MODE` alerts, and `Void / Delete` actions MUST remain solid semantic fills with `>= 4.5:1` contrast (never transparent glass).

---

## 2. Preset Palettes & Seasonal Packs

Users can switch presets anytime in **Appearance Settings** (`GET/PUT /v1/preferences/appearance`), with optional seasonal packs:

| Preset Key | Name | Canvas (`--sv-canvas`) | Surface (`--sv-surface`) | Subtle (`--sv-subtle`) | Accent (`--sv-accent`) | Verified Text/Canvas Contrast |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `pearl` *(default)* | Pearl Daylight | `#ECEFF5` | `#FFFFFF` | `#E2E8F0` | `#1D4ED8` | `#111827` (`15.40:1`), Accent (`6.70:1`) |
| `ceramic` | Ceramic Warm | `#F3F1EC` | `#FFFFFF` | `#E7E3DA` | `#1E40AF` | `#18181B` (`15.70:1`), Accent (`8.72:1`) |
| `arctic` | Arctic Mint | `#EAF1F2` | `#FFFFFF` | `#DCE8E8` | `#0F766E` | `#0F172A` (`15.61:1`), Accent (`5.47:1`) |
| `smoked` | Obsidian Smoked (Night) | `#0B101B` | `#131B2B` | `#1D2940` | `#2563EB` | `#F8FAFC` (`18.18:1`), Price `#60A5FA` (`6.77:1`) |
| `winter` *(seasonal)* | Winter Frost | `#EDF4FB` | `#FFFFFF` | `#DBEAFE` | `#1E3A8A` | `#0F172A` (`16.10:1`), Accent (`10.36:1`) |

---

## 3. Guardrailed User Appearance Customization

All tenant users can customize their workspace appearance in **Settings > Appearance** within strict engineering guardrails:

1. **`theme_preset`:** `pearl` | `ceramic` | `arctic` | `smoked` | `winter`
2. **`glass_intensity`:**
   - `subtle` (`blur(10px)`, high surface opacity `0.92`)
   - `balanced` *(default)* (`blur(16px)`, opacity `0.86` light / `0.80` smoked)
   - `deep` (`blur(22px)`, opacity `0.78` light / `0.72` smoked, brighter ambient glow)
   - `solid_eco` (`blur(0px)`, `opacity: 1`, disabled ambient gradient; automatically honored for `@media (prefers-reduced-transparency: reduce)`)
3. **`nav_shell`:**
   - `floating_rail` *(default)*: Detached frosted left icon dock (`78px`) + compact Top Context Capsule
   - `top_pill`: Traditional top horizontal pill navbar for operators preferring classic top navigation
4. **`pos_view_mode` (Per-User / Per-Cashier):**
   - `visual_grid` *(default)*: Image/icon cards optimized for speed and recognition
   - `compact_list`: Horizontal single-line SKU rows for wholesale/bulk items
   - `large_tiles`: Oversized `>= 56px` touch targets for rugged tablets / fast beverages
   - `dense_table`: High-density tabular catalog for 10,000+ SKU hardware/wholesale stores
5. **`font_family` (100% Commercial-Safe SIL OFL 1.1, Self-Hosted):**
   - `geist` *(default)*: Firm stroke clarity and strong bold numerals for prices (`tabular-nums`)
   - `inter`: Neutral high x-height table readability (`cv05`)
   - `plus_jakarta`: Friendly geometric warmth
   - `ibm_plex`: Technical precision and clear numeric distinction
   - Paired everywhere with `JetBrains Mono` for SKU codes, barcodes, and thermal receipts.
6. **Advanced Custom Accent Guardrail (`custom_accent_hex`):**
   - Optional 6-digit hex color (e.g. `#0F766E`).
   - Enforced simultaneously on frontend (`packages/design-tokens/wcag-guardrail.ts`) and backend (`apps/api/internal/core/preferences/wcag.go`):
     - Contrast of `#FFFFFF` text on `custom_accent_hex` MUST be `>= 4.5:1` (WCAG AA normal text on primary buttons).
     - Contrast of `custom_accent_hex` against the active theme `--sv-surface` MUST be `>= 3.0:1` (WCAG AA large/UI contrast).
     - Any accent failing either check is rejected before persistence with an explicit WCAG contrast diagnostic.
