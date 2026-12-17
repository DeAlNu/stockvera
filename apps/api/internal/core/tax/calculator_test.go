package tax_test

import (
	"testing"

	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/tax"
)

func TestCalculateLineTaxGolden(t *testing.T) {
	exempt := tax.Profile{
		Code:          "EXEMPT",
		StatutoryRate: decimal.Zero,
		DPPFactor:     decimal.NewFromInt(1),
		EffectiveRate: decimal.Zero,
		IsInclusive:   true,
	}
	ppnGeneralInc := tax.Profile{
		Code:          "PPN_GENERAL",
		StatutoryRate: decimal.RequireFromString("0.1200"),
		DPPFactor:     decimal.RequireFromString("0.916667"),
		EffectiveRate: decimal.RequireFromString("0.1100"),
		IsInclusive:   true,
	}
	ppnGeneralExc := ppnGeneralInc
	ppnGeneralExc.IsInclusive = false

	ppnLuxury := tax.Profile{
		Code:          "PPN_LUXURY",
		StatutoryRate: decimal.RequireFromString("0.1200"),
		DPPFactor:     decimal.RequireFromString("1.000000"),
		EffectiveRate: decimal.RequireFromString("0.1200"),
		IsInclusive:   false,
	}

	// 1. EXEMPT
	resEx := tax.CalculateLineTax(decimal.NewFromInt(100000), exempt)
	if !resEx.TaxAmount.IsZero() || !resEx.TotalAmount.Equal(decimal.NewFromInt(100000)) {
		t.Fatalf("unexpected EXEMPT result: %+v", resEx)
	}

	// 2. PMK 131/2024 PPN_GENERAL Inclusive (Rp111,000 gross -> Base 100,000, DPP Other 91,666.70, Tax 11,000)
	resInc := tax.CalculateLineTax(decimal.NewFromInt(111000), ppnGeneralInc)
	if !resInc.BaseAmount.Equal(decimal.NewFromInt(100000)) ||
		!resInc.TaxAmount.Equal(decimal.NewFromInt(11000)) ||
		!resInc.DPPOtherValue.Equal(decimal.RequireFromString("91666.70")) {
		t.Fatalf("unexpected PPN_GENERAL inclusive breakdown: %+v", resInc)
	}

	// 3. PMK 131/2024 PPN_GENERAL Exclusive (Rp100,000 net -> DPP Other 91,666.70 * 12% = 11,000, Total 111,000)
	resExc := tax.CalculateLineTax(decimal.NewFromInt(100000), ppnGeneralExc)
	if !resExc.TaxAmount.Equal(decimal.NewFromInt(11000)) || !resExc.TotalAmount.Equal(decimal.NewFromInt(111000)) {
		t.Fatalf("unexpected PPN_GENERAL exclusive breakdown: %+v", resExc)
	}

	// 4. PPN_LUXURY 12% Exclusive (Rp100,000 net -> Tax 12,000, Total 112,000)
	resLux := tax.CalculateLineTax(decimal.NewFromInt(100000), ppnLuxury)
	if !resLux.TaxAmount.Equal(decimal.NewFromInt(12000)) || !resLux.TotalAmount.Equal(decimal.NewFromInt(112000)) {
		t.Fatalf("unexpected PPN_LUXURY breakdown: %+v", resLux)
	}
}
