package preferences_test

import (
	"testing"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/preferences"
)

func TestAppearanceGuardrailValidation(t *testing.T) {
	validAccent := "#0F766E"
	cfg := preferences.Appearance{
		ThemePreset:     "ceramic",
		GlassIntensity:  "deep",
		NavShell:        "floating_rail",
		PosViewMode:     "compact_list",
		FontFamily:      "geist",
		CustomAccentHex: &validAccent,
	}
	if err := preferences.Validate(&cfg); err != nil {
		t.Fatalf("expected valid config to pass, got error: %v", err)
	}

	// Low contrast accent (#E5E7EB against #FFFFFF white text) must be blocked.
	lowContrast := "#E5E7EB"
	cfg.CustomAccentHex = &lowContrast
	if err := preferences.Validate(&cfg); err == nil {
		t.Fatalf("expected low-contrast accent #E5E7EB to be rejected by WCAG guardrail")
	}

	// Invalid enum must be rejected.
	badEnum := preferences.Default()
	badEnum.FontFamily = "comic_sans"
	if err := preferences.Validate(&badEnum); err == nil {
		t.Fatalf("expected invalid font_family to be rejected")
	}

	// Winter seasonal preset + new glass template + custom glass clamping must pass.
	winter := preferences.Default()
	winter.ThemePreset = "winter"
	winter.GlassIntensity = "liquid_prism"
	winter.CompactNavMode = "burger"
	winter.GlassCustomConfig = []byte(`{"opacity":0.2,"blur_px":50,"saturation":300,"border_alpha":0.95,"ambient":3.0,"snow_enabled":true}`)
	if err := preferences.Validate(&winter); err != nil {
		t.Fatalf("expected winter seasonal preset with custom glass config to pass, got %v", err)
	}
	if winter.CompactNavMode != "burger" {
		t.Fatalf("expected compact_nav_mode burger, got %s", winter.CompactNavMode)
	}

	// All curated glass presets must validate.
	for _, g := range []string{
		"crystal_clear", "frosted_mist", "arctic_ice", "balanced",
		"milky_porcelain", "velvet_satin", "smoked_quartz", "liquid_prism",
		"deep", "subtle", "matte_paper", "solid_eco", "high_contrast", "custom",
	} {
		p := preferences.Default()
		p.GlassIntensity = g
		if err := preferences.Validate(&p); err != nil {
			t.Fatalf("expected glass template %q to pass, got %v", g, err)
		}
	}
}
