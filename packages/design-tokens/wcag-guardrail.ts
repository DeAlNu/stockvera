export type ThemePreset = "pearl" | "ceramic" | "arctic" | "smoked" | "winter";
export type GlassIntensity = "subtle" | "balanced" | "deep" | "solid_eco";
export type NavShell = "floating_rail" | "top_pill";
export type PosViewMode = "visual_grid" | "compact_list" | "large_tiles" | "dense_table";
export type FontFamilyKey = "geist" | "inter" | "plus_jakarta" | "ibm_plex";

export interface AppearancePreferences {
  theme_preset: ThemePreset;
  glass_intensity: GlassIntensity;
  nav_shell: NavShell;
  pos_view_mode: PosViewMode;
  font_family: FontFamilyKey;
  custom_accent_hex?: string | null;
}

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  theme_preset: "pearl",
  glass_intensity: "balanced",
  nav_shell: "floating_rail",
  pos_view_mode: "visual_grid",
  font_family: "geist",
  custom_accent_hex: null,
};

export const THEME_PRESET_SURFACES: Record<ThemePreset, { canvas: string; surface: string; defaultAccent: string }> = {
  pearl: { canvas: "#ECEFF5", surface: "#FFFFFF", defaultAccent: "#1D4ED8" },
  ceramic: { canvas: "#F3F1EC", surface: "#FFFFFF", defaultAccent: "#1E40AF" },
  arctic: { canvas: "#EAF1F2", surface: "#FFFFFF", defaultAccent: "#0F766E" },
  smoked: { canvas: "#0B101B", surface: "#131B2B", defaultAccent: "#2563EB" },
  winter: { canvas: "#EDF4FB", surface: "#FFFFFF", defaultAccent: "#1E3A8A" },
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export interface AccentValidationResult {
  valid: boolean;
  ratioOnWhite: number;
  ratioOnSurface: number;
  reason?: "INVALID_HEX" | "LOW_WHITE_TEXT_CONTRAST" | "LOW_SURFACE_CONTRAST";
}

/**
 * Guardrail enforcing WCAG AA contrast on custom accent overrides:
 * 1) White button text (#FFFFFF) on custom accent must be >= 4.5:1.
 * 2) Custom accent against the active theme surface must be >= 3.0:1.
 */
export function validateCustomAccent(hex: string, preset: ThemePreset): AccentValidationResult {
  if (!HEX_RE.test(hex)) {
    return { valid: false, ratioOnWhite: 0, ratioOnSurface: 0, reason: "INVALID_HEX" };
  }
  const ratioOnWhite = contrastRatio("#FFFFFF", hex);
  const surfaceHex = THEME_PRESET_SURFACES[preset].surface;
  const ratioOnSurface = contrastRatio(hex, surfaceHex);

  if (ratioOnWhite < 4.5) {
    return { valid: false, ratioOnWhite, ratioOnSurface, reason: "LOW_WHITE_TEXT_CONTRAST" };
  }
  if (ratioOnSurface < 3.0) {
    return { valid: false, ratioOnWhite, ratioOnSurface, reason: "LOW_SURFACE_CONTRAST" };
  }
  return { valid: true, ratioOnWhite, ratioOnSurface };
}
