package preferences

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// GlassCustomConfig defines bounded parameters when glass_intensity is "custom" or seasonal overrides apply.
type GlassCustomConfig struct {
	Opacity     float64 `json:"opacity"`
	BlurPX      int     `json:"blur_px"`
	Saturation  int     `json:"saturation"`
	BorderAlpha float64 `json:"border_alpha"`
	Ambient     float64 `json:"ambient"`
	SnowEnabled bool    `json:"snow_enabled"`
}

// Appearance represents a user's guardrailed Spatial Glass settings.
type Appearance struct {
	ThemePreset       string          `json:"theme_preset"`
	GlassIntensity    string          `json:"glass_intensity"`
	NavShell          string          `json:"nav_shell"`
	CompactNavMode    string          `json:"compact_nav_mode"`
	PosViewMode       string          `json:"pos_view_mode"`
	FontFamily        string          `json:"font_family"`
	CustomAccentHex   *string         `json:"custom_accent_hex"`
	GlassCustomConfig json.RawMessage `json:"glass_custom_config,omitempty"`
}

var (
	hexPattern  = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
	validThemes = map[string]string{
		"pearl":   "#FFFFFF",
		"ceramic": "#FFFFFF",
		"arctic":  "#FFFFFF",
		"smoked":  "#131B2B",
		"winter":  "#FFFFFF",
	}
	validGlass = map[string]bool{
		"crystal_clear":   true,
		"frosted_mist":    true,
		"arctic_ice":      true,
		"balanced":        true,
		"milky_porcelain": true,
		"velvet_satin":    true,
		"smoked_quartz":   true,
		"liquid_prism":    true,
		"deep":            true,
		"subtle":          true,
		"matte_paper":     true,
		"solid_eco":       true,
		"high_contrast":   true,
		"custom":          true,
	}
	validShell = map[string]bool{
		"floating_rail": true,
		"top_pill":      true,
	}
	validCompactNav = map[string]bool{
		"navbar_transform": true,
		"burger":           true,
	}
	validPosView = map[string]bool{
		"visual_grid":  true,
		"compact_list": true,
		"large_tiles":  true,
		"dense_table":  true,
	}
	validFonts = map[string]bool{
		"geist":        true,
		"inter":        true,
		"plus_jakarta": true,
		"ibm_plex":     true,
	}
)

// Default returns Stockvera's frozen default Spatial Glass settings.
func Default() Appearance {
	return Appearance{
		ThemePreset:       "pearl",
		GlassIntensity:    "balanced",
		NavShell:          "floating_rail",
		CompactNavMode:    "navbar_transform",
		PosViewMode:       "visual_grid",
		FontFamily:        "geist",
		CustomAccentHex:   nil,
		GlassCustomConfig: json.RawMessage(`{}`),
	}
}

func clampFloat(v, minV, maxV float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return minV
	}
	if v < minV {
		return minV
	}
	if v > maxV {
		return maxV
	}
	return v
}

// Validate enforces enum bounds, custom glass bounds, and WCAG 2.x contrast guardrails for custom_accent_hex.
func Validate(a *Appearance) error {
	surfaceHex, ok := validThemes[a.ThemePreset]
	if !ok {
		return fmt.Errorf("invalid theme_preset: %q", a.ThemePreset)
	}
	if !validGlass[a.GlassIntensity] {
		return fmt.Errorf("invalid glass_intensity: %q", a.GlassIntensity)
	}
	if !validShell[a.NavShell] {
		return fmt.Errorf("invalid nav_shell: %q", a.NavShell)
	}
	if a.CompactNavMode == "" {
		a.CompactNavMode = "navbar_transform"
	}
	if !validCompactNav[a.CompactNavMode] {
		return fmt.Errorf("invalid compact_nav_mode: %q", a.CompactNavMode)
	}
	if !validPosView[a.PosViewMode] {
		return fmt.Errorf("invalid pos_view_mode: %q", a.PosViewMode)
	}
	if !validFonts[a.FontFamily] {
		return fmt.Errorf("invalid font_family: %q", a.FontFamily)
	}

	if len(a.GlassCustomConfig) == 0 {
		a.GlassCustomConfig = json.RawMessage(`{}`)
	} else {
		if !json.Valid(a.GlassCustomConfig) {
			return fmt.Errorf("glass_custom_config must be valid JSON")
		}
		trimmed := strings.TrimSpace(string(a.GlassCustomConfig))
		if trimmed != "{}" && trimmed != "null" {
			var cfg GlassCustomConfig
			if err := json.Unmarshal(a.GlassCustomConfig, &cfg); err != nil {
				return fmt.Errorf("invalid glass_custom_config structure: %w", err)
			}
			cfg.Opacity = clampFloat(cfg.Opacity, 0.45, 1.0)
			if cfg.BlurPX < 0 {
				cfg.BlurPX = 0
			} else if cfg.BlurPX > 36 {
				cfg.BlurPX = 36
			}
			if cfg.Saturation < 100 {
				cfg.Saturation = 100
			} else if cfg.Saturation > 240 {
				cfg.Saturation = 240
			}
			cfg.BorderAlpha = clampFloat(cfg.BorderAlpha, 0.1, 0.9)
			cfg.Ambient = clampFloat(cfg.Ambient, 0.0, 2.0)
			norm, err := json.Marshal(cfg)
			if err != nil {
				return err
			}
			a.GlassCustomConfig = norm
		} else {
			a.GlassCustomConfig = json.RawMessage(`{}`)
		}
	}

	if a.CustomAccentHex == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*a.CustomAccentHex)
	if trimmed == "" {
		a.CustomAccentHex = nil
		return nil
	}
	if !hexPattern.MatchString(trimmed) {
		return fmt.Errorf("custom_accent_hex must be a 6-digit hex color like #1D4ED8")
	}
	upper := strings.ToUpper(trimmed)
	a.CustomAccentHex = &upper

	whiteRatio, err := ContrastRatio("#FFFFFF", upper)
	if err != nil {
		return err
	}
	if whiteRatio < 4.5 {
		return fmt.Errorf("custom_accent_hex %s fails WCAG AA white text contrast (got %.2f:1, need >= 4.50:1)", upper, whiteRatio)
	}

	surfaceRatio, err := ContrastRatio(upper, surfaceHex)
	if err != nil {
		return err
	}
	if surfaceRatio < 3.0 {
		return fmt.Errorf("custom_accent_hex %s fails WCAG surface separation against %s (got %.2f:1, need >= 3.00:1)", upper, surfaceHex, surfaceRatio)
	}

	return nil
}

// ContrastRatio computes the WCAG 2.x contrast ratio between two #RRGGBB hex colors.
func ContrastRatio(hexA, hexB string) (float64, error) {
	l1, err := relativeLuminance(hexA)
	if err != nil {
		return 0, err
	}
	l2, err := relativeLuminance(hexB)
	if err != nil {
		return 0, err
	}
	if l1 < l2 {
		l1, l2 = l2, l1
	}
	return (l1 + 0.05) / (l2 + 0.05), nil
}

func relativeLuminance(hex string) (float64, error) {
	clean := strings.TrimPrefix(hex, "#")
	if len(clean) != 6 {
		return 0, fmt.Errorf("invalid hex color %q", hex)
	}
	r, err := strconv.ParseInt(clean[0:2], 16, 64)
	if err != nil {
		return 0, err
	}
	g, err := strconv.ParseInt(clean[2:4], 16, 64)
	if err != nil {
		return 0, err
	}
	b, err := strconv.ParseInt(clean[4:6], 16, 64)
	if err != nil {
		return 0, err
	}
	return 0.2126*linearize(float64(r)) + 0.7152*linearize(float64(g)) + 0.0722*linearize(float64(b)), nil
}

func linearize(channel float64) float64 {
	s := channel / 255.0
	if s <= 0.04045 {
		return s / 12.92
	}
	return math.Pow((s+0.055)/1.055, 2.4)
}
