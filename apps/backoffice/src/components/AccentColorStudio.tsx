"use client";

import {
  CURATED_ACCENT_FAMILIES,
  THEME_PRESET_SURFACES,
  findNearestWcagHex,
  hexToHsl,
  hslToHex,
  validateCustomAccent,
  type ThemePreset,
} from "@stockvera/design-tokens/wcag-guardrail";
import React, { useEffect, useMemo, useRef, useState } from "react";

interface AccentColorStudioProps {
  value: string;
  preset: ThemePreset;
  isID: boolean;
  onChange: (nextHex: string) => void;
  onReset: () => void;
}

export function AccentColorStudio({ value, preset, isID, onChange, onReset }: AccentColorStudioProps) {
  const wheelRef = useRef<HTMLCanvasElement>(null);
  const presetInfo = THEME_PRESET_SURFACES[preset];
  const activeHex = value && /^#[0-9A-Fa-f]{6}$/.test(value) ? value.toUpperCase() : presetInfo.defaultAccent;
  const hsl = useMemo(() => hexToHsl(activeHex), [activeHex]);
  const [lightness, setLightness] = useState<number>(hsl.l);
  const [showHex, setShowHex] = useState(false);

  useEffect(() => {
    setLightness(hsl.l);
  }, [hsl.l]);

  // Draw smooth HSL color wheel onto canvas whenever lightness changes.
  useEffect(() => {
    const canvas = wheelRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = canvas.width;
    const r = size / 2;
    ctx.clearRect(0, 0, size, size);

    for (let angle = 0; angle < 360; angle += 1) {
      const start = ((angle - 1) * Math.PI) / 180;
      const end = ((angle + 1.5) * Math.PI) / 180;
      const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, hslToHex(angle, 0, Math.min(82, Math.max(18, lightness))));
      grad.addColorStop(1, hslToHex(angle, 95, Math.min(60, Math.max(18, lightness))));
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.arc(r, r, r - 2, start, end);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Center marker dot showing active hue/sat
    const rad = (hsl.h * Math.PI) / 180;
    const dist = (hsl.s / 100) * (r - 6);
    const mx = r + Math.cos(rad) * dist;
    const my = r + Math.sin(rad) * dist;
    ctx.beginPath();
    ctx.arc(mx, my, 7, 0, Math.PI * 2);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx, my, 7, 0, Math.PI * 2);
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }, [lightness, hsl.h, hsl.s]);

  const check = useMemo(() => validateCustomAccent(activeHex, preset), [activeHex, preset]);

  function handleWheelPick(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = wheelRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const r = rect.width / 2;
    const dx = e.clientX - rect.left - r;
    const dy = e.clientY - rect.top - r;
    const dist = Math.min(r, Math.hypot(dx, dy));
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    const sat = Math.round((dist / r) * 100);
    const picked = hslToHex(deg, Math.max(25, sat), Math.min(48, Math.max(18, lightness)));
    onChange(picked);
  }

  function handleLightnessChange(nextL: number) {
    setLightness(nextL);
    onChange(hslToHex(hsl.h, hsl.s, nextL));
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        {/* 1. Interactive Color Wheel */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <canvas
            ref={wheelRef}
            width={168}
            height={168}
            onClick={handleWheelPick}
            aria-label={isID ? "Roda warna aksen interaktif" : "Interactive accent color wheel"}
            style={{
              width: 168,
              height: 168,
              borderRadius: "999px",
              cursor: "crosshair",
              border: "2px solid var(--sv-border-strong)",
              boxShadow: "var(--sv-shadow-card)",
            }}
          />
          <div style={{ width: 168, display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
              <span className="sv-muted">{isID ? "Kecerahan" : "Lightness"}</span>
              <span className="sv-mono">{lightness}%</span>
            </div>
            <input
              type="range"
              min={15}
              max={62}
              value={lightness}
              onChange={(e) => handleLightnessChange(Number(e.target.value))}
              aria-label={isID ? "Slider kecerahan warna" : "Accent lightness slider"}
            />
          </div>
        </div>

        {/* 2. Curated Visual Families & Tone Ramps */}
        <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>
            {isID ? "Pilih Cepat Keluarga Warna (Gradasi Lembut hingga Pekat):" : "Curated Color Families (Balanced to Deep Ramps):"}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 }}>
            {CURATED_ACCENT_FAMILIES.map((fam) => (
              <div
                key={fam.id}
                style={{
                  padding: "8px 10px",
                  borderRadius: "var(--sv-radius-btn)",
                  border: "1px solid var(--sv-border)",
                  background: "var(--sv-surface)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700 }}>{isID ? fam.labelID : fam.labelEN}</span>
                <div style={{ display: "flex", gap: 5 }}>
                  {fam.shades.map((hex) => {
                    const isPicked = activeHex.toUpperCase() === hex.toUpperCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        title={hex}
                        aria-label={`${isID ? fam.labelID : fam.labelEN} ${hex}`}
                        onClick={() => onChange(hex)}
                        style={{
                          flex: 1,
                          height: 26,
                          borderRadius: 7,
                          background: hex,
                          border: isPicked ? "2.5px solid var(--sv-text-primary)" : "1px solid rgba(15,23,42,0.18)",
                          transform: isPicked ? "scale(1.08)" : "none",
                          transition: "transform 130ms ease",
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Live Readability & Action Bar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          padding: "12px 14px",
          borderRadius: "var(--sv-radius-btn)",
          border: "1px solid var(--sv-border)",
          background: "var(--sv-subtle)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: activeHex,
              border: "1.5px solid rgba(255,255,255,0.8)",
              boxShadow: "0 2px 6px rgba(0,0,0,0.16)",
            }}
          />
          <button
            type="button"
            className="sv-btn"
            style={{ background: activeHex, color: "#FFFFFF", minHeight: 34, padding: "6px 14px" }}
          >
            {isID ? "Contoh Tombol" : "Sample Button"}
          </button>
          <span className={`sv-badge ${check.valid ? "sv-badge-emerald" : "sv-badge-crimson"} numeric-cell`}>
            {check.valid
              ? `WCAG ${check.ratioOnWhite >= 7 ? "AAA" : "AA"} (${check.ratioOnWhite}:1)`
              : `${isID ? "Kurang Gelap" : "Too Bright"} (${check.ratioOnWhite}:1)`}
          </span>
          {!check.valid ? (
            <button
              type="button"
              className="sv-btn sv-btn-outline"
              style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
              onClick={() => onChange(findNearestWcagHex(activeHex, preset))}
            >
              {isID ? "Sesuaikan Otomatis" : "Auto-Fix Contrast"}
            </button>
          ) : null}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="sv-btn sv-btn-outline"
            style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
            onClick={() => setShowHex((s) => !s)}
          >
            {showHex ? (isID ? "Sembunyikan Kode Hex" : "Hide Hex") : (isID ? "Input Kode Hex" : "Enter Hex")}
          </button>
          <button
            type="button"
            className="sv-btn sv-btn-outline"
            style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
            onClick={onReset}
          >
            {isID ? "Reset Default" : "Reset Default"}
          </button>
        </div>
      </div>

      {showHex ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: 260 }}>
          <input
            type="text"
            id="input-custom-accent"
            className="sv-input sv-mono"
            placeholder="#1D4ED8"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      ) : null}
    </div>
  );
}
