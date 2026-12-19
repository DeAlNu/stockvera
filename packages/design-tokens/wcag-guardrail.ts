export type ThemePreset = "pearl" | "ceramic" | "arctic" | "smoked" | "winter";
export type GlassIntensity =
  | "crystal_clear"
  | "frosted_mist"
  | "arctic_ice"
  | "balanced"
  | "milky_porcelain"
  | "velvet_satin"
  | "smoked_quartz"
  | "liquid_prism"
  | "deep"
  | "subtle"
  | "matte_paper"
  | "solid_eco"
  | "high_contrast"
  | "custom";
export type NavShell = "floating_rail" | "top_pill";
export type CompactNavMode = "navbar_transform" | "burger";
export type PosViewMode = "visual_grid" | "compact_list" | "large_tiles" | "dense_table";
export type FontFamilyKey = "geist" | "inter" | "plus_jakarta" | "ibm_plex";

export interface GlassCustomConfig {
  opacity?: number;
  blur_px?: number;
  saturation?: number;
  border_alpha?: number;
  ambient?: number;
  snow_enabled?: boolean;
}

export interface AppearancePreferences {
  theme_preset: ThemePreset;
  glass_intensity: GlassIntensity;
  nav_shell: NavShell;
  compact_nav_mode?: CompactNavMode;
  pos_view_mode: PosViewMode;
  font_family: FontFamilyKey;
  custom_accent_hex?: string | null;
  glass_custom_config?: GlassCustomConfig;
}

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  theme_preset: "pearl",
  glass_intensity: "balanced",
  nav_shell: "floating_rail",
  compact_nav_mode: "navbar_transform",
  pos_view_mode: "visual_grid",
  font_family: "geist",
  custom_accent_hex: null,
  glass_custom_config: {
    opacity: 0.82,
    blur_px: 18,
    saturation: 165,
    border_alpha: 0.45,
    ambient: 1.0,
    snow_enabled: true,
  },
};

export interface GlassTemplateSpec {
  key: Exclude<GlassIntensity, "subtle" | "custom">;
  labelEN: string;
  labelID: string;
  descEN: string;
  descID: string;
  opacity: number;
  blurPx: number;
  saturation: number;
  borderAlpha: number;
  ambientScale: number;
}

export const GLASS_TEMPLATES: GlassTemplateSpec[] = [
  {
    key: "crystal_clear",
    labelEN: "Crystal Clear",
    labelID: "Kaca Bening",
    descEN: "58% opacity, 14px blur, vivid backdrop",
    descID: "Opasitas 58%, blur 14px, latar terlihat jelas",
    opacity: 0.58,
    blurPx: 14,
    saturation: 210,
    borderAlpha: 0.65,
    ambientScale: 1.75,
  },
  {
    key: "frosted_mist",
    labelEN: "Frosted Mist",
    labelID: "Kabut Buram",
    descEN: "68% opacity, 22px blur, airy frost",
    descID: "Opasitas 68%, blur 22px, efek embun ringan",
    opacity: 0.68,
    blurPx: 22,
    saturation: 190,
    borderAlpha: 0.55,
    ambientScale: 1.45,
  },
  {
    key: "arctic_ice",
    labelEN: "Arctic Ice",
    labelID: "Es Arktik",
    descEN: "72% opacity, 26px blur, crisp glacial rim",
    descID: "Opasitas 72%, blur 26px, bingkai dingin tegas",
    opacity: 0.72,
    blurPx: 26,
    saturation: 200,
    borderAlpha: 0.72,
    ambientScale: 1.5,
  },
  {
    key: "liquid_prism",
    labelEN: "Liquid Prism",
    labelID: "Prisma Cair",
    descEN: "64% opacity, 30px blur, high refraction",
    descID: "Opasitas 64%, blur 30px, kilau refraksi tinggi",
    opacity: 0.64,
    blurPx: 30,
    saturation: 225,
    borderAlpha: 0.8,
    ambientScale: 1.8,
  },
  {
    key: "balanced",
    labelEN: "Balanced (Default)",
    labelID: "Seimbang (Default)",
    descEN: "82% opacity, 16px blur, daily comfort",
    descID: "Opasitas 82%, blur 16px, seimbang harian",
    opacity: 0.82,
    blurPx: 16,
    saturation: 160,
    borderAlpha: 0.48,
    ambientScale: 1.15,
  },
  {
    key: "deep",
    labelEN: "Deep Frosted",
    labelID: "Buram Dalam",
    descEN: "70% opacity, 24px blur, rich glass depth",
    descID: "Opasitas 70%, blur 24px, kedalaman kaca pekat",
    opacity: 0.7,
    blurPx: 24,
    saturation: 195,
    borderAlpha: 0.6,
    ambientScale: 1.55,
  },
  {
    key: "smoked_quartz",
    labelEN: "Smoked Quartz",
    labelID: "Kuarsa Asap",
    descEN: "74% opacity, 20px blur, tinted sheen",
    descID: "Opasitas 74%, blur 20px, kilap kaca gelap",
    opacity: 0.74,
    blurPx: 20,
    saturation: 175,
    borderAlpha: 0.58,
    ambientScale: 1.4,
  },
  {
    key: "velvet_satin",
    labelEN: "Velvet Satin",
    labelID: "Satin Halus",
    descEN: "84% opacity, 28px blur, silky diffusion",
    descID: "Opasitas 84%, blur 28px, difusi sangat lembut",
    opacity: 0.84,
    blurPx: 28,
    saturation: 145,
    borderAlpha: 0.4,
    ambientScale: 1.1,
  },
  {
    key: "milky_porcelain",
    labelEN: "Milky Porcelain",
    labelID: "Porselen Susu",
    descEN: "90% opacity, 14px blur, calm translucent",
    descID: "Opasitas 90%, blur 14px, semi-pekat tenang",
    opacity: 0.9,
    blurPx: 14,
    saturation: 130,
    borderAlpha: 0.38,
    ambientScale: 0.85,
  },
  {
    key: "matte_paper",
    labelEN: "Matte Paper",
    labelID: "Kertas Matte",
    descEN: "95% opacity, 4px blur, subtle surface",
    descID: "Opasitas 95%, blur 4px, tekstur kertas bersih",
    opacity: 0.95,
    blurPx: 4,
    saturation: 110,
    borderAlpha: 0.35,
    ambientScale: 0.45,
  },
  {
    key: "solid_eco",
    labelEN: "Solid Eco",
    labelID: "Solid Hemat GPU",
    descEN: "100% solid, 0px blur, zero GPU load",
    descID: "100% solid, tanpa blur, paling ringan",
    opacity: 1,
    blurPx: 0,
    saturation: 100,
    borderAlpha: 0.45,
    ambientScale: 0,
  },
  {
    key: "high_contrast",
    labelEN: "High Contrast AAA",
    labelID: "Kontras Tinggi AAA",
    descEN: "100% solid with sharp dark borders",
    descID: "100% solid dengan garis tepi sangat tegas",
    opacity: 1,
    blurPx: 0,
    saturation: 100,
    borderAlpha: 0.9,
    ambientScale: 0,
  },
];

export const THEME_PRESET_SURFACES: Record<ThemePreset, { canvas: string; surface: string; defaultAccent: string }> = {
  pearl: { canvas: "#ECEFF5", surface: "#FFFFFF", defaultAccent: "#1D4ED8" },
  ceramic: { canvas: "#F3F1EC", surface: "#FFFFFF", defaultAccent: "#1E40AF" },
  arctic: { canvas: "#EAF1F2", surface: "#FFFFFF", defaultAccent: "#0F766E" },
  smoked: { canvas: "#0B101B", surface: "#131B2B", defaultAccent: "#2563EB" },
  winter: { canvas: "#E7F1FC", surface: "#FFFFFF", defaultAccent: "#1E3A8A" },
};

export interface AccentFamily {
  id: string;
  labelEN: string;
  labelID: string;
  shades: string[];
}

export const CURATED_ACCENT_FAMILIES: AccentFamily[] = [
  { id: "cobalt", labelEN: "Cobalt Blue", labelID: "Biru Kobalt", shades: ["#2563EB", "#1D4ED8", "#1E40AF", "#1E3A8A", "#172554"] },
  { id: "teal", labelEN: "Emerald Teal", labelID: "Toska Gudang", shades: ["#0D9488", "#0F766E", "#115E59", "#134E4A", "#064E3B"] },
  { id: "emerald", labelEN: "Forest Green", labelID: "Hijau Zamrud", shades: ["#059669", "#047857", "#065F46", "#166534", "#14532D"] },
  { id: "indigo", labelEN: "Royal Indigo", labelID: "Indigo Elegan", shades: ["#4F46E5", "#4338CA", "#3730A3", "#312E81", "#1E1B4B"] },
  { id: "violet", labelEN: "Deep Plum", labelID: "Ungu Plum", shades: ["#7C3AED", "#6D28D9", "#5B21B6", "#4C1D95", "#581C87"] },
  { id: "crimson", labelEN: "Ruby Red", labelID: "Merah Rubi", shades: ["#DC2626", "#B91C1C", "#991B1B", "#BE123C", "#881337"] },
  { id: "amber", labelEN: "Warm Bronze", labelID: "Perunggu Hangat", shades: ["#B45309", "#92400E", "#78350F", "#9A3412", "#7C2D12"] },
  { id: "slate", labelEN: "Graphite Slate", labelID: "Abu Grafit", shades: ["#475569", "#334155", "#1E293B", "#0F172A", "#18181B"] },
];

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
  return 0.2126 * srgbChannelToLinear(r) + 0.7152 * srgbChannelToLinear(g) + 0.0722 * srgbChannelToLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function hslToHex(h: number, s: number, l: number): string {
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  if (!HEX_RE.test(hex)) return { h: 220, s: 75, l: 45 };
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function findNearestWcagHex(hex: string, preset: ThemePreset): string {
  const { h, s, l } = hexToHsl(hex);
  for (let nextL = l; nextL >= 12; nextL -= 2) {
    const candidate = hslToHex(h, Math.max(35, s), nextL);
    if (validateCustomAccent(candidate, preset).valid) {
      return candidate;
    }
  }
  return THEME_PRESET_SURFACES[preset].defaultAccent;
}

export interface AccentValidationResult {
  valid: boolean;
  ratioOnWhite: number;
  ratioOnSurface: number;
  reason?: "INVALID_HEX" | "LOW_WHITE_TEXT_CONTRAST" | "LOW_SURFACE_CONTRAST";
}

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
