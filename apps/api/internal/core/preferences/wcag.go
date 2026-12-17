package preferences

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Appearance represents a user's guardrailed Spatial Glass settings.
type Appearance struct {
	ThemePreset     string  `json:"theme_preset"`
	GlassIntensity  string  `json:"glass_intensity"`
	NavShell        string  `json:"nav_shell"`
	PosViewMode     string  `json:"pos_view_mode"`
	FontFamily      string  `json:"font_family"`
	CustomAccentHex *string `json:"custom_accent_hex"`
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
		"subtle":    true,
		"balanced":  true,
		"deep":      true,
		"solid_eco": true,
	}
	validShell = map[string]bool{
		"floating_rail": true,
		"top_pill":      true,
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

// Default returns Stockvera's frozen Phase 0A default Spatial Glass settings.
func Default() Appearance {
	return Appearance{
		ThemePreset:     "pearl",
		GlassIntensity:  "balanced",
		NavShell:        "floating_rail",
		PosViewMode:     "visual_grid",
		FontFamily:      "geist",
		CustomAccentHex: nil,
	}
}

// Validate enforces enum bounds and WCAG 2.x contrast guardrails for custom_accent_hex.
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
	if !validPosView[a.PosViewMode] {
		return fmt.Errorf("invalid pos_view_mode: %q", a.PosViewMode)
	}
	if !validFonts[a.FontFamily] {
		return fmt.Errorf("invalid font_family: %q", a.FontFamily)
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
