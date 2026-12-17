package catalog

import (
	"strings"
	"time"

	"github.com/shopspring/decimal"
)

// PriceTier defines a quantity and optional customer-group wholesale tier.
type PriceTier struct {
	ID                string          `json:"id"`
	CustomerGroupCode *string         `json:"customer_group_code"`
	MinQty            decimal.Decimal `json:"min_qty"`
	UnitPrice         decimal.Decimal `json:"unit_price"`
	ValidFrom         *time.Time      `json:"valid_from,omitempty"`
	ValidUntil        *time.Time      `json:"valid_until,omitempty"`
}

// ConvertToBase converts a document quantity into Base UoM quantity rounded to 4dp.
func ConvertToBase(docQty, conversionToBase decimal.Decimal) decimal.Decimal {
	return docQty.Mul(conversionToBase).Round(4)
}

// ResolveUnitPrice selects the lowest qualifying active tier price for qty and customerGroup.
func ResolveUnitPrice(baseSellingPrice, qty decimal.Decimal, customerGroup string, tiers []PriceTier, now time.Time) (unitPrice decimal.Decimal, savingsPerUnit decimal.Decimal, tierApplied bool) {
	bestPrice := baseSellingPrice
	groupUpper := strings.ToUpper(strings.TrimSpace(customerGroup))

	for _, t := range tiers {
		if qty.LessThan(t.MinQty) {
			continue
		}
		if t.ValidFrom != nil && now.Before(*t.ValidFrom) {
			continue
		}
		if t.ValidUntil != nil && now.After(*t.ValidUntil) {
			continue
		}
		if t.CustomerGroupCode != nil && *t.CustomerGroupCode != "" {
			if groupUpper == "" || !strings.EqualFold(*t.CustomerGroupCode, groupUpper) {
				continue
			}
		}
		if t.UnitPrice.LessThan(bestPrice) {
			bestPrice = t.UnitPrice
			tierApplied = true
		}
	}

	savingsPerUnit = baseSellingPrice.Sub(bestPrice)
	if savingsPerUnit.IsNegative() {
		savingsPerUnit = decimal.Zero
	}
	return bestPrice.Round(2), savingsPerUnit.Round(2), tierApplied
}
