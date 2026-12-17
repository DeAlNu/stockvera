package tax

import "github.com/shopspring/decimal"

// Profile models a tenant tax configuration (e.g., PMK 131/2024 PPN 11/12).
type Profile struct {
	Code          string          `json:"code"`
	Name          string          `json:"name"`
	StatutoryRate decimal.Decimal `json:"statutory_rate"`
	DPPFactor     decimal.Decimal `json:"dpp_factor"`
	EffectiveRate decimal.Decimal `json:"effective_rate"`
	IsInclusive   bool            `json:"is_inclusive"`
}

// Breakdown holds exact 2dp monetary totals for invoices and Coretax e-Faktur export.
type Breakdown struct {
	BaseAmount    decimal.Decimal `json:"base_amount"`
	DPPOtherValue decimal.Decimal `json:"dpp_other_value"`
	TaxAmount     decimal.Decimal `json:"tax_amount"`
	TotalAmount   decimal.Decimal `json:"total_amount"`
}

// CalculateLineTax computes exact decimal tax breakdown with zero float usage.
func CalculateLineTax(amount decimal.Decimal, p Profile) Breakdown {
	if amount.LessThanOrEqual(decimal.Zero) || p.EffectiveRate.IsZero() {
		rounded := amount.Round(2)
		return Breakdown{
			BaseAmount:    rounded,
			DPPOtherValue: rounded.Mul(p.DPPFactor).Round(2),
			TaxAmount:     decimal.Zero.Round(2),
			TotalAmount:   rounded,
		}
	}

	if p.IsInclusive {
		total := amount.Round(2)
		base := total.Div(decimal.NewFromInt(1).Add(p.EffectiveRate)).Round(2)
		taxAmt := total.Sub(base).Round(2)
		dppOther := base.Mul(p.DPPFactor).Round(2)
		return Breakdown{
			BaseAmount:    base,
			DPPOtherValue: dppOther,
			TaxAmount:     taxAmt,
			TotalAmount:   total,
		}
	}

	base := amount.Round(2)
	dppOther := base.Mul(p.DPPFactor).Round(2)
	taxAmt := dppOther.Mul(p.StatutoryRate).Round(2)
	total := base.Add(taxAmt).Round(2)
	return Breakdown{
		BaseAmount:    base,
		DPPOtherValue: dppOther,
		TaxAmount:     taxAmt,
		TotalAmount:   total,
	}
}
