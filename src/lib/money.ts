import Decimal from "decimal.js";

// Exact decimal arithmetic for every monetary and quantity calculation.
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Numeric = string | number | Decimal | { toString(): string };

export function D(v: Numeric): Decimal {
  if (v instanceof Decimal) return v;
  return new Decimal(v.toString());
}

/** Round to currency/amount scale (2 dp for INR-style currencies). */
export function r2(v: Numeric): Decimal {
  return D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function r4(v: Numeric): Decimal {
  return D(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

/** Posted money string used in API responses and display: 2 dp. */
export function money2(v: Numeric): string {
  return r2(v).toFixed(2);
}

/** Storage format for numeric(20,4) columns. */
export function dbM(v: Numeric): string {
  return r4(v).toFixed(4);
}

/** Storage format for quantity numeric(18,6) columns. */
export function dbQ(v: Numeric): string {
  return D(v).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
}

/** Trim trailing zeros for user-facing quantity display. */
export function qtyText(v: Numeric, maxDp = 3): string {
  const s = D(v).toDecimalPlaces(maxDp, Decimal.ROUND_HALF_UP).toFixed(maxDp);
  return s.replace(/\.?0+$/, "") || "0";
}

export function pctText(v: Numeric): string {
  const s = D(v).toFixed(4).replace(/\.?0+$/, "");
  return s || "0";
}

export function sum(values: Iterable<Numeric>): Decimal {
  let total = new Decimal(0);
  for (const v of values) total = total.plus(D(v));
  return total;
}

const CURRENCY_LOCALE: Record<string, string> = {
  INR: "en-IN",
  USD: "en-US",
  GBP: "en-GB",
  EUR: "de-DE",
  AED: "en-AE",
  SGD: "en-SG",
  LKR: "en-LK",
  NPR: "en-IN",
  BDT: "en-IN",
};

export function formatMoney(v: Numeric, currency = "INR", opts?: { compact?: boolean }): string {
  const locale = CURRENCY_LOCALE[currency] ?? "en-IN";
  const n = Number(r2(v).toFixed(2));
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      notation: opts?.compact ? "compact" : "standard",
    }).format(n);
  } catch {
    return `${currency} ${r2(v).toFixed(2)}`;
  }
}

export function formatQty(v: Numeric): string {
  const n = D(v);
  return n.toFixed(Math.min(3, (n.decimalPlaces() ?? 0))).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o ? ` ${ONES[o]}` : ""}`;
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return `${h ? `${ONES[h]} Hundred` : ""}${h && rest ? " " : ""}${rest ? twoDigits(rest) : ""}`;
}

function indianWords(n: number): string {
  if (n === 0) return "Zero";
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const hundred = n % 1000;
  const parts: string[] = [];
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(threeDigits(hundred));
  return parts.join(" ");
}

/** Amount in words for receipts (Indian numbering). Presentation only. */
export function amountInWords(v: Numeric, currency = "INR"): string {
  const value = r2(v);
  const whole = value.abs().trunc().toNumber();
  const paise = value.abs().minus(whole).times(100).round().toNumber();
  const unitName: Record<string, [string, string]> = {
    INR: ["Rupees", "Paise"],
    USD: ["Dollars", "Cents"],
    GBP: ["Pounds", "Pence"],
    EUR: ["Euros", "Cents"],
    AED: ["Dirhams", "Fils"],
    SGD: ["Singapore Dollars", "Cents"],
  };
  const [major, minor] = unitName[currency] ?? [currency, "Cents"];
  const words = `${major} ${indianWords(whole)}${paise ? ` and ${twoDigits(paise)} ${minor}` : ""} Only`;
  return value.isNegative() ? `Minus ${words}` : words;
}

/** Strict decimal-string checks used by Zod schemas and services. */
export const DECIMAL_RE = /^-?\d+(\.\d+)?$/;
export const UNSIGNED_DECIMAL_RE = /^\d+(\.\d+)?$/;
