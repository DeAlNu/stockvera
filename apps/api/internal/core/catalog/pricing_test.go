package catalog_test

import (
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/catalog"
)

func TestUoMConversionAndTierPricing(t *testing.T) {
	now := time.Now().UTC()
	baseQty := catalog.ConvertToBase(decimal.NewFromInt(2), decimal.NewFromInt(12))
	if !baseQty.Equal(decimal.NewFromInt(24)) {
		t.Fatalf("expected 24 base units, got %s", baseQty.String())
	}

	vip := "VIP"
	tiers := []catalog.PriceTier{
		{MinQty: decimal.NewFromInt(6), UnitPrice: decimal.NewFromInt(13500)},
		{CustomerGroupCode: &vip, MinQty: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(13000)},
	}

	// Walk-in buying 5 PCS -> regular price 14000
	p1, s1, applied1 := catalog.ResolveUnitPrice(decimal.NewFromInt(14000), decimal.NewFromInt(5), "", tiers, now)
	if applied1 || !p1.Equal(decimal.NewFromInt(14000)) || !s1.IsZero() {
		t.Fatalf("expected regular price 14000, got %s savings %s", p1, s1)
	}

	// Walk-in buying 6 PCS -> wholesale tier 13500 (saves 500/unit)
	p2, s2, applied2 := catalog.ResolveUnitPrice(decimal.NewFromInt(14000), decimal.NewFromInt(6), "", tiers, now)
	if !applied2 || !p2.Equal(decimal.NewFromInt(13500)) || !s2.Equal(decimal.NewFromInt(500)) {
		t.Fatalf("expected wholesale tier 13500, got %s savings %s", p2, s2)
	}

	// VIP customer buying 2 PCS -> VIP tier 13000 (saves 1000/unit)
	p3, s3, applied3 := catalog.ResolveUnitPrice(decimal.NewFromInt(14000), decimal.NewFromInt(2), "vip", tiers, now)
	if !applied3 || !p3.Equal(decimal.NewFromInt(13000)) || !s3.Equal(decimal.NewFromInt(1000)) {
		t.Fatalf("expected VIP tier 13000, got %s savings %s", p3, s3)
	}
}
