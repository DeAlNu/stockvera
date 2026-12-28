export function fmtMoney(raw: string | number, currencyCode: string): string {
  const num = typeof raw === "number" ? raw : Number.parseFloat(raw || "0");
  if (!Number.isFinite(num)) return String(raw);
  const abs = Math.abs(num);
  const cents = Math.round(abs * 100);
  const neg = num < 0 && cents > 0;
  const hasFraction = cents % 100 !== 0;
  const fractionDigits = currencyCode === "IDR" ? (hasFraction ? 2 : 0) : 2;
  const formatted = (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return `${neg ? "-" : ""}${currencyCode === "IDR" ? "Rp" : `${currencyCode} `}${formatted}`;
}
