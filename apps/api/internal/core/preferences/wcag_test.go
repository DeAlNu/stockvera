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

	// Winter seasonal preset must pass.
	winter := preferences.Default()
	winter.ThemePreset = "winter"
	if err := preferences.Validate(&winter); err != nil {
		t.Fatalf("expected winter seasonal preset to pass, got %v", err)
	}
}
