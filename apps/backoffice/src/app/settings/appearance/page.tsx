"use client";

import {
  THEME_PRESET_SURFACES,
  validateCustomAccent,
  type AppearancePreferences,
  type FontFamilyKey,
  type GlassIntensity,
  type NavShell,
  type PosViewMode,
  type ThemePreset,
} from "@stockvera/design-tokens/wcag-guardrail";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAppearance } from "@/components/AppearanceProvider";
import { SettingsTabs } from "@/components/SettingsTabs";
import { updateAppearance } from "@/lib/api";

const THEME_OPTIONS: Array<{ key: ThemePreset; label: string; descEN: string; descID: string; swatch: string }> = [
  { key: "pearl", label: "Pearl Daylight", descEN: "Crisp cool neutral", descID: "Netral terang bersih", swatch: "#ECEFF5" },
  { key: "ceramic", label: "Ceramic Warm", descEN: "8-10h shift comfort", descID: "Nyaman shift panjang", swatch: "#F3F1EC" },
  { key: "arctic", label: "Arctic Mint", descEN: "Precision teal logistics", descID: "Presisi teal gudang", swatch: "#EAF1F2" },
  { key: "smoked", label: "Obsidian Smoked", descEN: "Night-shift dark glass", descID: "Mode malam anti-silau", swatch: "#0B101B" },
  { key: "winter", label: "Winter Frost (Seasonal)", descEN: "Crisp winter frost edition", descID: "Edisi musiman Winter Frost", swatch: "#EDF4FB" },
];

const GLASS_OPTIONS: Array<{ key: GlassIntensity; label: string; detail: string }> = [
  { key: "subtle", label: "Subtle Frost", detail: "10px blur, 93% opacity" },
  { key: "balanced", label: "Balanced (Default)", detail: "16px blur, 86% opacity" },
  { key: "deep", label: "Deep Frosted", detail: "22px blur, 76% opacity" },
  { key: "solid_eco", label: "Solid Eco", detail: "0px blur, 100% solid fallback" },
];

const SHELL_OPTIONS: Array<{ key: NavShell; label: string; detail: string }> = [
  { key: "floating_rail", label: "Floating Rail (Default)", detail: "Detached left frosted dock" },
  { key: "top_pill", label: "Top Pill Navbar", detail: "Classic horizontal pill bar" },
];

const POS_VIEW_OPTIONS: Array<{ key: PosViewMode; label: string; detail: string }> = [
  { key: "visual_grid", label: "Visual Grid", detail: "Balanced SKU cards with icons" },
  { key: "compact_list", label: "Compact List", detail: "Horizontal rows for wholesale" },
  { key: "large_tiles", label: "Large Touch Tiles", detail: "Extra-large >= 56px targets" },
  { key: "dense_table", label: "Dense Table", detail: "High-density 10,000+ SKU mode" },
];

const FONT_OPTIONS: Array<{ key: FontFamilyKey; label: string; note: string }> = [
  { key: "geist", label: "Geist (Default)", note: "Firm numerals for prices" },
  { key: "inter", label: "Inter", note: "Neutral high x-height tables" },
  { key: "plus_jakarta", label: "Plus Jakarta Sans", note: "Warm geometric curves" },
  { key: "ibm_plex", label: "IBM Plex Sans", note: "Technical ledger precision" },
];

export default function AppearanceSettingsPage() {
  const { dict, locale, appearance, applyAppearanceLocal, session } = useAppearance();
  const isID = locale === "id";

  const [accentInput, setAccentInput] = useState<string>(appearance.custom_accent_hex || "");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setAccentInput(appearance.custom_accent_hex || "");
  }, [appearance.custom_accent_hex]);

  const normalizedAccent = accentInput.trim();
  const guardrailCheck = useMemo(() => {
    if (!normalizedAccent) return null;
    return validateCustomAccent(normalizedAccent, appearance.theme_preset);
  }, [normalizedAccent, appearance.theme_preset]);

  function updateDraft(patch: Partial<AppearancePreferences>) {
    setErrorMsg(null);
    setStatusMsg(null);
    const next: AppearancePreferences = { ...appearance, ...patch };
    applyAppearanceLocal(next);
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
    const check = validateCustomAccent(trimmed, appearance.theme_preset);
    if (check.valid) {
      applyAppearanceLocal({ ...appearance, custom_accent_hex: trimmed.toUpperCase() });
    }
  }

  async function handlePersist() {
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
        custom_accent_hex: normalizedAccent ? normalizedAccent.toUpperCase() : null,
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
            onClick={handlePersist}
            disabled={saving}
          >
            {saving ? "..." : dict.appearance.saveBtn}
          </button>
        </section>

        <SettingsTabs />

        {errorMsg ? (
          <div className="sv-error-box" role="alert" id="appearance-error-banner">
            {errorMsg}
          </div>
        ) : null}

        {statusMsg ? (
          <div className="sv-panel" role="status" id="appearance-status-banner" style={{ borderColor: "var(--sv-emerald)", background: "var(--sv-emerald-bg)", color: "var(--sv-emerald-text)", fontWeight: 700 }}>
            {statusMsg}
          </div>
        ) : null}

        {/* Live Monetary & Typography Preview */}
        <section className="sv-panel" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div className="sv-muted">{isID ? "Pratinjau Ketegasan Angka Harga & SKU" : "Live Price Numerals & SKU Legibility Preview"}</div>
            <div className="numeric-cell" style={{ fontSize: 32, fontWeight: 800, color: "var(--sv-price-accent)", marginTop: 4 }} id="preview-price-figure">
              Rp1,798,000
            </div>
            <div className="sv-mono" style={{ fontSize: 13, color: "var(--sv-text-muted)", marginTop: 2 }}>
              SKU: MNY-1L | 174 PCS | WAC Rp10,333.33
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span className="sv-badge sv-badge-emerald">ONLINE | SYNCED</span>
            <button type="button" className="sv-btn sv-btn-primary" onClick={handlePersist}>
              Pay Now (F8)
            </button>
          </div>
        </section>

        {/* 1. Theme Presets + Winter Seasonal */}
        <section className="sv-panel">
          <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.themePreset}</h2>
          <div className="sv-option-grid">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.key}
                type="button"
                id={`opt-theme-${t.key}`}
                className={`sv-option-card ${appearance.theme_preset === t.key ? "is-active" : ""}`}
                onClick={() => updateDraft({ theme_preset: t.key })}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 14, height: 14, borderRadius: 4, background: t.swatch, border: "1px solid var(--sv-border-strong)" }} />
                  <strong>{t.label}</strong>
                </div>
                <span className="sv-muted">{isID ? t.descID : t.descEN}</span>
              </button>
            ))}
          </div>
        </section>

        <div className="sv-grid-2">
          {/* 2. Glass Intensity */}
          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.glassIntensity}</h2>
            <div className="sv-option-grid">
              {GLASS_OPTIONS.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  id={`opt-glass-${g.key}`}
                  className={`sv-option-card ${appearance.glass_intensity === g.key ? "is-active" : ""}`}
                  onClick={() => updateDraft({ glass_intensity: g.key })}
                >
                  <strong>{g.label}</strong>
                  <span className="sv-muted">{g.detail}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 3. Font Family */}
          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.fontFamily}</h2>
            <div className="sv-option-grid">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  id={`opt-font-${f.key}`}
                  className={`sv-option-card ${appearance.font_family === f.key ? "is-active" : ""}`}
                  onClick={() => updateDraft({ font_family: f.key })}
                >
                  <strong>{f.label}</strong>
                  <span className="sv-muted">{f.note}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 4. Navigation Shell */}
          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.navShell}</h2>
            <div className="sv-option-grid">
              {SHELL_OPTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  id={`opt-shell-${s.key}`}
                  className={`sv-option-card ${appearance.nav_shell === s.key ? "is-active" : ""}`}
                  onClick={() => updateDraft({ nav_shell: s.key })}
                >
                  <strong>{s.label}</strong>
                  <span className="sv-muted">{s.detail}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 5. POS View Preference */}
          <section className="sv-panel">
            <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>{dict.appearance.posViewMode}</h2>
            <div className="sv-option-grid">
              {POS_VIEW_OPTIONS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  id={`opt-pos-${p.key}`}
                  className={`sv-option-card ${appearance.pos_view_mode === p.key ? "is-active" : ""}`}
                  onClick={() => updateDraft({ pos_view_mode: p.key })}
                >
                  <strong>{p.label}</strong>
                  <span className="sv-muted">{p.detail}</span>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* 6. Advanced Guardrailed Custom Accent */}
        <section className="sv-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 800 }}>{dict.appearance.customAccent}</h2>
              <p className="sv-muted" style={{ margin: "4px 0 0" }}>
                Default preset accent: <span className="sv-mono">{THEME_PRESET_SURFACES[appearance.theme_preset].defaultAccent}</span> |
                WCAG rule: White text &gt;= 4.5:1 &amp; Surface &gt;= 3.0:1
              </p>
            </div>
            <button
              type="button"
              className="sv-btn sv-btn-outline"
              id="btn-reset-accent"
              onClick={() => handleAccentChange("")}
            >
              {dict.appearance.resetAccent}
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
            <input
              id="input-custom-accent"
              className="sv-input sv-mono"
              style={{ maxWidth: 220 }}
              value={accentInput}
              onChange={(e) => handleAccentChange(e.target.value)}
              placeholder="#0F766E"
              aria-label="Custom accent hex color"
            />
            {guardrailCheck ? (
              <span
                id="guardrail-status-pill"
                className={`sv-badge ${guardrailCheck.valid ? "sv-badge-emerald" : "sv-badge-crimson"}`}
              >
                {guardrailCheck.valid ? "WCAG PASS" : `WCAG FAIL (${guardrailCheck.reason})`} | White: {guardrailCheck.ratioOnWhite}:1 | Surface: {guardrailCheck.ratioOnSurface}:1
              </span>
            ) : (
              <span className="sv-badge sv-badge-accent">
                {isID ? "Menggunakan warna aksen standar preset" : "Using preset default accent"}
              </span>
            )}
          </div>

          {!session ? (
            <div>
              <Link href="/login" className="sv-muted" style={{ textDecoration: "underline" }}>
                {isID ? "Masuk ke akun agar pengaturan tersimpan di server." : "Sign in to persist these preferences to PostgreSQL."}
              </Link>
            </div>
          ) : null}
        </section>
      </div>
    </AppShell>
  );
}
