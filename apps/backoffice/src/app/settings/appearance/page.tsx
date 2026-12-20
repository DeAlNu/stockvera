"use client";

import {
  GLASS_TEMPLATES,
  validateCustomAccent,
  type AppearancePreferences,
  type CompactNavMode,
  type FontFamilyKey,
  type GlassCustomConfig,
  type GlassIntensity,
  type NavShell,
  type PosViewMode,
  type ThemePreset,
} from "@stockvera/design-tokens/wcag-guardrail";
import React, { useEffect, useMemo, useState } from "react";
import { AccentColorStudio } from "@/components/AccentColorStudio";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { PosLayoutPreview } from "@/components/PosLayoutPreview";
import { SettingsTabs } from "@/components/SettingsTabs";
import { SvConfirmModal } from "@/components/ui/SvConfirmModal";
import { updateAppearance } from "@/lib/api";

const THEME_OPTIONS: Array<{ key: ThemePreset; label: string; descEN: string; descID: string; swatch: string }> = [
  { key: "pearl", label: "Pearl Daylight", descEN: "Crisp cool neutral", descID: "Netral terang bersih", swatch: "#E6ECF5" },
  { key: "ceramic", label: "Ceramic Warm", descEN: "8-10h shift comfort", descID: "Nyaman shift panjang", swatch: "#EFEAE0" },
  { key: "arctic", label: "Arctic Mint", descEN: "Precision teal logistics", descID: "Presisi teal gudang", swatch: "#E2EEEF" },
  { key: "smoked", label: "Obsidian Smoked", descEN: "Night-shift dark glass", descID: "Mode malam anti-silau", swatch: "#090E1A" },
  { key: "winter", label: "Winter Frost (Seasonal)", descEN: "Falling snow & rail drift", descID: "Efek salju & tumpukan di rail", swatch: "#DCEBFA" },
];

const SHELL_OPTIONS: Array<{ key: NavShell; labelEN: string; labelID: string; detailEN: string; detailID: string }> = [
  { key: "floating_rail", labelEN: "Floating Rail (Default)", labelID: "Floating Rail (Default)", detailEN: "Detached left frosted dock", detailID: "Dock kaca melayang di kiri" },
  { key: "top_pill", labelEN: "Top Pill Navbar", labelID: "Top Pill Navbar", detailEN: "Horizontal bar with Priority+ overflow", detailID: "Navbar horizontal dengan menu Lainnya" },
];

const COMPACT_NAV_OPTIONS: Array<{ key: CompactNavMode; labelEN: string; labelID: string; detailEN: string; detailID: string }> = [
  {
    key: "navbar_transform",
    labelEN: "Transform Into Sticky Navbar",
    labelID: "Menyatu ke Navbar (Sticky)",
    detailEN: "When screen is narrow, nav folds into the sticky top bar so it stays visible on scroll.",
    detailID: "Saat layar sempit, menu otomatis menyatu di navbar atas agar selalu ikut saat di-scroll.",
  },
  {
    key: "burger",
    labelEN: "3-Line Burger Menu Drawer",
    labelID: "Menu Burger 3 Garis (Drawer)",
    detailEN: "Collapses navigation into a clean hamburger button opening a slide-over drawer.",
    detailID: "Menyembunyikan menu ke tombol 3 garis di navbar untuk membuka panel samping.",
  },
];

const POS_VIEW_OPTIONS: Array<{ key: PosViewMode; labelEN: string; labelID: string; detailEN: string; detailID: string }> = [
  { key: "visual_grid", labelEN: "Visual Grid", labelID: "Grid Visual", detailEN: "Balanced SKU cards with thumbnails", detailID: "Kartu produk seimbang dengan gambar" },
  { key: "compact_list", labelEN: "Compact List", labelID: "Daftar Ringkas", detailEN: "Horizontal rows for wholesale speed", detailID: "Baris horizontal cepat untuk grosir" },
  { key: "large_tiles", labelEN: "Large Touch Tiles", labelID: "Ubin Sentuh Besar", detailEN: "Extra-large >= 56px touch targets", detailID: "Tombol ekstra besar layar sentuh" },
  { key: "dense_table", labelEN: "Dense Table", labelID: "Tabel Padat", detailEN: "High-density 10,000+ SKU mode", detailID: "Mode padat untuk ribuan SKU" },
];

const FONT_OPTIONS: Array<{ key: FontFamilyKey; label: string; noteEN: string; noteID: string }> = [
  { key: "geist", label: "Geist (Default)", noteEN: "Firm numerals for prices", noteID: "Angka harga tegas & jelas" },
  { key: "inter", label: "Inter", noteEN: "Neutral high x-height tables", noteID: "Netral nyaman untuk tabel" },
  { key: "plus_jakarta", label: "Plus Jakarta Sans", noteEN: "Warm geometric curves", noteID: "Geometris hangat & modern" },
  { key: "ibm_plex", label: "IBM Plex Sans", noteEN: "Technical ledger precision", noteID: "Presisi ala buku besar teknis" },
];

export default function AppearanceSettingsPage() {
  const { dict, locale, appearance, applyAppearanceLocal, session } = useAppearance();
  const isID = locale === "id";

  const [accentInput, setAccentInput] = useState<string>(appearance.custom_accent_hex || "");
  const [showAdvGlass, setShowAdvGlass] = useState<boolean>(appearance.glass_intensity === "custom");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setAccentInput(appearance.custom_accent_hex || "");
  }, [appearance.custom_accent_hex]);

  const customGlass: Required<GlassCustomConfig> = {
    opacity: appearance.glass_custom_config?.opacity ?? 0.78,
    blur_px: appearance.glass_custom_config?.blur_px ?? 18,
    saturation: appearance.glass_custom_config?.saturation ?? 175,
    border_alpha: appearance.glass_custom_config?.border_alpha ?? 0.5,
    ambient: appearance.glass_custom_config?.ambient ?? 1.2,
    snow_enabled: appearance.glass_custom_config?.snow_enabled ?? true,
  };

  const normalizedAccent = accentInput.trim();
  const guardrailCheck = useMemo(() => {
    if (!normalizedAccent) return null;
    return validateCustomAccent(normalizedAccent, appearance.theme_preset);
  }, [normalizedAccent, appearance.theme_preset]);

  function updateDraft(patch: Partial<AppearancePreferences>) {
    setErrorMsg(null);
    setStatusMsg(null);
    applyAppearanceLocal({ ...appearance, ...patch });
  }

  function updateCustomGlass(patch: Partial<GlassCustomConfig>, switchToCustom = true) {
    const nextCfg = { ...customGlass, ...patch };
    updateDraft({
      glass_intensity: switchToCustom ? "custom" : appearance.glass_intensity,
      glass_custom_config: nextCfg,
    });
  }

  function handleAccentChange(val: string) {
    setAccentInput(val);
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = val.trim();
    if (!trimmed) {
      applyAppearanceLocal({ ...appearance, custom_accent_hex: null });
      return;
    }
    if (validateCustomAccent(trimmed, appearance.theme_preset).valid) {
      applyAppearanceLocal({ ...appearance, custom_accent_hex: trimmed.toUpperCase() });
    }
  }

  function requestPersist() {
    setErrorMsg(null);
    setStatusMsg(null);
    if (normalizedAccent && guardrailCheck && !guardrailCheck.valid) {
      setErrorMsg(
        isID
          ? `Warna kustom ditolak oleh Guardrail WCAG: kontras putih ${guardrailCheck.ratioOnWhite}:1 (>= 4.5:1), kontras kartu ${guardrailCheck.ratioOnSurface}:1 (>= 3.0:1).`
          : `Custom accent blocked by WCAG Guardrail: white text contrast ${guardrailCheck.ratioOnWhite}:1 (need >= 4.5:1), surface contrast ${guardrailCheck.ratioOnSurface}:1 (need >= 3.0:1).`
      );
      return;
    }
    setConfirmOpen(true);
  }

  async function handlePersist() {
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmOpen(false);

    if (!session?.access_token) {
      setStatusMsg(
        isID
          ? "Preferensi diterapkan secara lokal. Masuk ke workspace untuk menyinkronkannya ke PostgreSQL."
          : "Preferences applied locally. Sign in to persist them to PostgreSQL."
      );
      return;
    }

    setSaving(true);
    try {
      const payload: AppearancePreferences = {
        ...appearance,
        compact_nav_mode: appearance.compact_nav_mode || "navbar_transform",
        custom_accent_hex: normalizedAccent ? normalizedAccent.toUpperCase() : null,
        glass_custom_config: customGlass,
      };
      const saved = await updateAppearance(session.access_token, payload, locale);
      applyAppearanceLocal(saved);
      setStatusMsg(dict.appearance.savedToast);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save preferences");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 800 }}>{dict.appearance.title}</h1>
            <p className="sv-muted" style={{ margin: "4px 0 0", maxWidth: 720 }}>{dict.appearance.subtitle}</p>
          </div>
          <button
            type="button"
            className="sv-btn sv-btn-primary"
            id="btn-save-appearance"
            onClick={requestPersist}
            disabled={saving}
          >
            {saving ? "..." : dict.appearance.saveBtn}
          </button>
        </section>

        <SettingsTabs />

        {errorMsg ? <div className="sv-error-box" role="alert" id="appearance-error-banner">{errorMsg}</div> : null}
        {statusMsg ? (
          <div className="sv-panel" role="status" id="appearance-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
            {statusMsg}
          </div>
        ) : null}

        {/* Live Monetary & Typography Preview */}
        <section className="sv-panel sv-pop-card" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div className="sv-muted">{isID ? "Pratinjau Ketegasan Angka Harga & SKU" : "Live Price Numerals & SKU Legibility Preview"}</div>
            <div className="numeric-cell" style={{ fontSize: 32, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 4 }} id="preview-price-figure">
              Rp1,798,000
            </div>
            <div className="sv-mono" style={{ fontSize: 13, color: "var(--sv-text-muted)", marginTop: 2 }}>
              SKU: IND-GRG | 240 PCS | WAC Rp2,725
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span className="sv-badge sv-badge-emerald">ONLINE | SYNCED</span>
            <button type="button" className="sv-btn sv-btn-primary" onClick={handlePersist}>
              {isID ? "Bayar Sekarang (F8)" : "Pay Now (F8)"}
            </button>
          </div>
        </section>

        {/* 1. Theme Presets + Winter Frost Seasonal */}
        <section className="sv-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
            <h2 style={{ fontSize: 17, fontWeight: 800 }}>{dict.appearance.themePreset}</h2>
            {appearance.theme_preset === "winter" ? (
              <button
                type="button"
                className={`sv-chip ${customGlass.snow_enabled ? "is-active" : ""}`}
                onClick={() => updateCustomGlass({ snow_enabled: !customGlass.snow_enabled }, false)}
              >
                {customGlass.snow_enabled
                  ? (isID ? "Efek Salju: AKTIF" : "Snowfall: ON")
                  : (isID ? "Efek Salju: NONAKTIF" : "Snowfall: OFF")}
              </button>
            ) : null}
          </div>
          <div className="sv-option-grid">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.key}
                type="button"
                id={`opt-theme-${t.key}`}
                className={`sv-option-card sv-pop-card ${appearance.theme_preset === t.key ? "is-active" : ""}`}
                onClick={() => updateDraft({ theme_preset: t.key })}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 16, height: 16, borderRadius: 5, background: t.swatch, border: "1px solid var(--sv-border-strong)" }} />
                  <strong>{t.label}</strong>
                </div>
                <span className="sv-muted">{isID ? t.descID : t.descEN}</span>
              </button>
            ))}
          </div>
        </section>

        {/* 2. 12 Curated Frosted Glass Templates + Advanced Custom Glass Tuning */}
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>{dict.appearance.glassIntensity}</h2>
              <p className="sv-muted" style={{ margin: "2px 0 0" }}>
                {isID
                  ? "Pilih dari 12 template kaca dengan kontras blur dan transparansi berbeda jelas, atau buka pengaturan lanjutan."
                  : "Choose from 12 distinct glass templates with unmistakable blur & transparency contrast, or tune sliders manually."}
              </p>
            </div>
            <button
              type="button"
              id="btn-toggle-adv-glass"
              className={`sv-btn ${showAdvGlass ? "sv-btn-primary" : "sv-btn-outline"}`}
              style={{ minHeight: 34, padding: "6px 12px", fontSize: 12 }}
              onClick={() => setShowAdvGlass((p) => !p)}
            >
              {showAdvGlass
                ? (isID ? "Tutup Pengaturan Lanjutan" : "Hide Advanced Sliders")
                : (isID ? "Pengaturan Kaca Lanjutan" : "Advanced Glass Tuning")}
            </button>
          </div>

          <div className="sv-glass-template-grid">
            {GLASS_TEMPLATES.map((g) => {
              const active = appearance.glass_intensity === g.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  id={`opt-glass-${g.key}`}
                  className={`sv-glass-card sv-pop-card ${active ? "is-active" : ""}`}
                  onClick={() => updateDraft({ glass_intensity: g.key as GlassIntensity })}
                >
                  <div className="sv-glass-swatch">
                    <span className="sv-glass-orb a" />
                    <span className="sv-glass-orb b" />
                    <div
                      className="sv-glass-pane"
                      style={{
                        background:
                          appearance.theme_preset === "smoked"
                            ? `rgba(19, 28, 46, ${g.opacity})`
                            : `rgba(255, 255, 255, ${g.opacity})`,
                        backdropFilter: g.blurPx === 0 ? "none" : `blur(${g.blurPx}px) saturate(${g.saturation}%)`,
                        borderColor: `rgba(100, 116, 139, ${g.borderAlpha})`,
                      }}
                    >
                      <span className="sv-mono" style={{ fontSize: 10, fontWeight: 700 }}>
                        {Math.round(g.opacity * 100)}% | {g.blurPx}px
                      </span>
                    </div>
                  </div>
                  <strong style={{ fontSize: 13 }}>{isID ? g.labelID : g.labelEN}</strong>
                  <span className="sv-muted" style={{ fontSize: 11.5 }}>{isID ? g.descID : g.descEN}</span>
                </button>
              );
            })}
          </div>

          {showAdvGlass ? (
            <div className="sv-adv-glass-box">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 14 }}>
                <div className="sv-field">
                  <label>{isID ? `Opasitas Kaca (${Math.round(customGlass.opacity * 100)}%)` : `Glass Opacity (${Math.round(customGlass.opacity * 100)}%)`}</label>
                  <input type="range" min={50} max={100} value={Math.round(customGlass.opacity * 100)} onChange={(e) => updateCustomGlass({ opacity: Number(e.target.value) / 100 })} />
                </div>
                <div className="sv-field">
                  <label>{isID ? `Kekaburan Blur (${customGlass.blur_px}px)` : `Backdrop Blur (${customGlass.blur_px}px)`}</label>
                  <input type="range" min={0} max={34} value={customGlass.blur_px} onChange={(e) => updateCustomGlass({ blur_px: Number(e.target.value) })} />
                </div>
                <div className="sv-field">
                  <label>{isID ? `Saturasi Warna (${customGlass.saturation}%)` : `Saturation (${customGlass.saturation}%)`}</label>
                  <input type="range" min={100} max={230} value={customGlass.saturation} onChange={(e) => updateCustomGlass({ saturation: Number(e.target.value) })} />
                </div>
                <div className="sv-field">
                  <label>{isID ? `Ketegasan Garis Tepi (${Math.round(customGlass.border_alpha * 100)}%)` : `Border Crispness (${Math.round(customGlass.border_alpha * 100)}%)`}</label>
                  <input type="range" min={15} max={90} value={Math.round(customGlass.border_alpha * 100)} onChange={(e) => updateCustomGlass({ border_alpha: Number(e.target.value) / 100 })} />
                </div>
                <div className="sv-field">
                  <label>{isID ? `Kedalaman Latar (${Math.round(customGlass.ambient * 100)}%)` : `Ambient Depth (${Math.round(customGlass.ambient * 100)}%)`}</label>
                  <input type="range" min={0} max={180} value={Math.round(customGlass.ambient * 100)} onChange={(e) => updateCustomGlass({ ambient: Number(e.target.value) / 100 })} />
                </div>
              </div>
            </div>
          ) : null}
        </section>

        {/* 3. Navigation Shell + Compact Narrow-Screen Mode + Font Family */}
        <div className="sv-grid-2">
          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.navShell}</h2>
            <div className="sv-option-grid">
              {SHELL_OPTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  id={`opt-shell-${s.key}`}
                  className={`sv-option-card sv-pop-card ${appearance.nav_shell === s.key ? "is-active" : ""}`}
                  onClick={() => updateDraft({ nav_shell: s.key })}
                >
                  <strong>{isID ? s.labelID : s.labelEN}</strong>
                  <span className="sv-muted">{isID ? s.detailID : s.detailEN}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>
              {isID ? "Mode Navigasi Layar Sempit & Saat Scroll" : "Compact Screen & Scroll Navigation"}
            </h2>
            <div className="sv-option-grid">
              {COMPACT_NAV_OPTIONS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  id={`opt-compact-${m.key}`}
                  className={`sv-option-card sv-pop-card ${(appearance.compact_nav_mode || "navbar_transform") === m.key ? "is-active" : ""}`}
                  onClick={() => updateDraft({ compact_nav_mode: m.key })}
                >
                  <strong>{isID ? m.labelID : m.labelEN}</strong>
                  <span className="sv-muted">{isID ? m.detailID : m.detailEN}</span>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* 4. Font Family */}
        <section className="sv-panel">
          <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.fontFamily}</h2>
          <div className="sv-option-grid">
            {FONT_OPTIONS.map((f) => (
              <button
                key={f.key}
                type="button"
                id={`opt-font-${f.key}`}
                className={`sv-option-card sv-pop-card ${appearance.font_family === f.key ? "is-active" : ""}`}
                onClick={() => updateDraft({ font_family: f.key })}
              >
                <strong>{f.label}</strong>
                <span className="sv-muted">{isID ? f.noteID : f.noteEN}</span>
              </button>
            ))}
          </div>
        </section>

        {/* 5. Default POS Product Layout with Live Animated Previews */}
        <section className="sv-panel">
          <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 4 }}>{dict.appearance.posViewMode}</h2>
          <p className="sv-muted" style={{ margin: "0 0 12px" }}>
            {isID
              ? "Simulasi animasi langsung menunjukkan tampilan kasir POS untuk setiap mode sebelum Anda memilih."
              : "Live animated miniature simulations show how each layout feels inside the POS terminal."}
          </p>
          <div className="sv-pos-preview-grid">
            {POS_VIEW_OPTIONS.map((p) => (
              <button
                key={p.key}
                type="button"
                id={`opt-pos-${p.key}`}
                className={`sv-option-card sv-pop-card ${appearance.pos_view_mode === p.key ? "is-active" : ""}`}
                onClick={() => updateDraft({ pos_view_mode: p.key })}
                style={{ gap: 10 }}
              >
                <PosLayoutPreview mode={p.key} />
                <div>
                  <strong>{isID ? p.labelID : p.labelEN}</strong>
                  <div className="sv-muted">{isID ? p.detailID : p.detailEN}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 6. Beginner-Friendly Accent Color Studio (Color Wheel + Curated Families) */}
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 800 }}>
              {isID ? "Studio Warna Aksen (Mudah Dipakai + Guardrail WCAG)" : "Accent Color Studio (Visual Picker + WCAG Guardrail)"}
            </h2>
            <p className="sv-muted" style={{ margin: "4px 0 0" }}>
              {isID
                ? "Putar/klik roda warna atau pilih langsung dari keluarga warna siap pakai di bawah. Sistem menjaga agar tulisan tombol selalu mudah dibaca."
                : "Click anywhere on the color wheel or pick a curated tone family below. Contrast stays automatically legible."}
            </p>
          </div>
          <AccentColorStudio
            value={accentInput}
            preset={appearance.theme_preset}
            isID={isID}
            onChange={handleAccentChange}
            onReset={() => handleAccentChange("")}
          />
        </section>
      </div>

      <SvConfirmModal
        open={confirmOpen}
        title={isID ? "Simpan Preferensi Tampilan?" : "Save Appearance Preferences?"}
        description={
          isID
            ? "Tema, intensitas kaca, font, dan tata letak navigasi akan disimpan permanen ke profil akun Anda."
            : "Your selected theme, glass intensity, font, and navigation shell will be saved to your profile."
        }
        changes={[
          { label: isID ? "Tema" : "Theme", before: session?.preferences.theme_preset || "pearl", after: appearance.theme_preset },
          { label: isID ? "Kaca" : "Glass", before: session?.preferences.glass_intensity || "balanced", after: appearance.glass_intensity },
          { label: "Font", before: session?.preferences.font_family || "geist", after: appearance.font_family },
          { label: isID ? "Navigasi" : "Nav Shell", before: session?.preferences.nav_shell || "floating_rail", after: appearance.nav_shell },
        ]}
        confirmLabel={isID ? "Ya, Simpan" : "Confirm & Save"}
        cancelLabel={isID ? "Batal" : "Cancel"}
        busy={saving}
        onConfirm={() => void handlePersist()}
        onCancel={() => setConfirmOpen(false)}
      />
    </AppShell>
  );
}
