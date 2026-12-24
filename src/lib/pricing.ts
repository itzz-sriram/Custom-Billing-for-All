import Decimal from "decimal.js";
import { ApiError } from "./errors";
import { canonicalHash } from "./hash";
import { D, r2, sum } from "./money";

/**
 * Universal Billing pricing engine (pure, deterministic, versioned).
 * Version: ub-pricing-1
 *
 * Order of operations per line:
 *   gross = round2(qty x unitPrice)
 *   invoice-level discount is allocated pro-rata by gross (paise remainders,
 *   largest remainder first, line index as stable tie-break)
 *   net = gross - allocated discount
 *   exclusive tax: taxable = net, tax = round2(net x rate/100)
 *   inclusive tax: taxable = round2(net / (1 + rate/100)), tax = net - taxable
 *   intra-state: CGST = round2(tax/2), SGST = tax - CGST; inter-state: IGST = tax
 * Totals: subtotal(gross) - discount = taxable + exempt bases; grand total =
 *   taxable + exempt + tax + explicit rounding adjustment.
 * No floats. Unknown price sources are never guessed by this module.
 */

export type TaxKind = "gst" | "exempt" | "nil" | "non_gst";
export type TaxTreatment = "taxable" | "exempt" | "nil" | "non_gst";
export type SupplyType = "intra" | "inter" | "none";
export type DocumentType = "tax_invoice" | "bill_of_supply";
export const PRICING_VERSION = "ub-pricing-1";

export interface PriceableLine {
  clientLineId: string;
  variantId: string;
  itemName: string;
  sku: string;
  hsnSac: string | null;
  unitCode: string;
  unitFractional: boolean;
  quantity: string;
  unitPrice: string;
  taxClassId: string;
  taxName: string;
  taxKind: TaxKind;
  taxRate: string;
  trackStock: boolean;
  unitCost: string;
  costKnown: boolean;
  itemType: "product" | "service";
}

export interface PricingPolicy {
  currency: string;
  pricesIncludeTax: boolean;
  registered: boolean;
  documentType: DocumentType;
  sellerStateCode: string;
  placeOfSupplyState: string;
  supplyType: SupplyType;
  rounding: "none" | "nearest";
}

export interface DiscountRequest {
  kind: "percent" | "amount";
  value: string;
  reason?: string | null;
}

export interface PricedLine extends PriceableLine {
  lineNo: number;
  grossAmount: string;
  allocatedDiscount: string;
  netAmount: string;
  taxTreatment: TaxTreatment;
  effectiveTaxName: string;
  effectiveTaxRate: string;
  taxableAmount: string;
  cgst: string;
  sgst: string;
  igst: string;
  taxAmount: string;
  lineTotal: string;
  costTotal: string;
}

export interface TaxBreakdownLine {
  taxName: string;
  taxTreatment: TaxTreatment;
  ratePercent: string;
  taxableBasis: string;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
}

export interface PricingTotals {
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  exemptTotal: string;
  taxTotal: string;
  roundingAdjustment: string;
  grandTotal: string;
  /** Inventory cost of stock-tracked lines (posted to COGS / Inventory). */
  cogsTotal: string;
  /** All line costs including untracked service cost estimates (memo for margin). */
  costOfSaleTotal: string;
  costComplete: boolean;
}

export interface PricingResult {
  pricingVersion: string;
  lines: PricedLine[];
  taxBreakdown: TaxBreakdownLine[];
  totals: PricingTotals;
  discountKind: "percent" | "amount" | null;
  discountValue: string | null;
  discountReason: string | null;
  hash: string;
}

const MAX_LINES = 200;
const UNSIGNED = /^\d+(\.\d+)?$/;

function roundCents(d: Decimal): Decimal {
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Allocate an invoice-level discount across lines by gross weight, in integer paise. */
export function allocateDiscount(gross: Decimal[], discount: Decimal): Decimal[] {
  const total = gross.reduce((a, b) => a.plus(b), new Decimal(0));
  const out = gross.map(() => new Decimal(0));
  const discountCents = roundCents(discount).times(100).toNumber();
  if (discountCents <= 0 || total.lte(0)) return out;

  const raw = gross.map((g) => (total.gt(0) ? discount.times(g).div(total).times(100) : new Decimal(0)));
  const lots = raw.map((r) => Math.floor(r.toNumber() + 1e-9));
  const caps = gross.map((g) => Math.round(g.times(100).toNumber()));
  let remaining = discountCents - lots.reduce((a, b) => a + b, 0);
  if (remaining < 0) remaining = 0;

  const order = raw
    .map((r, i) => ({ i, rem: r.minus(lots[i]).toNumber() }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);

  let progressed = true;
  while (remaining > 0 && progressed) {
    progressed = false;
    for (const { i } of order) {
      if (remaining <= 0) break;
      if (lots[i] < caps[i]) {
        lots[i] += 1;
        remaining -= 1;
        progressed = true;
      }
    }
  }
  for (let i = 0; i < lots.length; i += 1) out[i] = new Decimal(lots[i]).div(100);
  return out;
}

function treatmentFor(
  line: PriceableLine,
  policy: PricingPolicy,
): { treatment: TaxTreatment; taxName: string; rate: Decimal } {
  const taxApplicable = policy.registered && policy.documentType === "tax_invoice";
  if (!taxApplicable) {
    return { treatment: "non_gst", taxName: "Non-GST supply", rate: new Decimal(0) };
  }
  if (line.taxKind === "gst") {
    return { treatment: "taxable", taxName: line.taxName || "GST", rate: D(line.taxRate) };
  }
  if (line.taxKind === "exempt") {
    return { treatment: "exempt", taxName: line.taxName || "Exempt supply", rate: new Decimal(0) };
  }
  if (line.taxKind === "nil") {
    return { treatment: "nil", taxName: line.taxName || "Nil rated supply", rate: new Decimal(0) };
  }
  return { treatment: "non_gst", taxName: line.taxName || "Non-GST supply", rate: new Decimal(0) };
}

export function computePricing(input: {
  lines: PriceableLine[];
  policy: PricingPolicy;
  discount?: DiscountRequest | null;
}): PricingResult {
  const { lines, policy } = input;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new ApiError("VALIDATION_ERROR", "Add at least one item to price");
  }
  if (lines.length > MAX_LINES) {
    throw new ApiError("VALIDATION_ERROR", `A bill can carry at most ${MAX_LINES} lines`);
  }

  const grossList: Decimal[] = [];
  const seenClientIds = new Set<string>();
  lines.forEach((line, index) => {
    if (!line.clientLineId) line.clientLineId = `line-${index + 1}`;
    if (seenClientIds.has(line.clientLineId)) {
      throw new ApiError("VALIDATION_ERROR", "Duplicate clientLineId in pricing request");
    }
    seenClientIds.add(line.clientLineId);
    if (!UNSIGNED.test(String(line.quantity)) || !UNSIGNED.test(String(line.unitPrice))) {
      throw new ApiError("VALIDATION_ERROR", "Quantity and price must be unsigned decimal strings");
    }
    const q = D(line.quantity);
    if (q.lte(0)) throw new ApiError("VALIDATION_ERROR", "Quantity must be greater than zero", { sku: line.sku });
    if (q.gt(1_000_000)) throw new ApiError("VALIDATION_ERROR", "Quantity is too large", { sku: line.sku });
    if (q.decimalPlaces() > 6) throw new ApiError("VALIDATION_ERROR", "Quantity supports at most 6 decimals");
    if (!line.unitFractional && !q.isInteger()) {
      throw new ApiError("VALIDATION_ERROR", `Unit ${line.unitCode} does not allow fractional quantity`, {
        sku: line.sku,
      });
    }
    const price = D(line.unitPrice);
    if (price.lt(0) || price.gt(1_000_000_000)) {
      throw new ApiError("VALIDATION_ERROR", "Price is outside the supported range", { sku: line.sku });
    }
    if (D(line.unitCost).lt(0)) {
      throw new ApiError("VALIDATION_ERROR", "Cost cannot be negative", { sku: line.sku });
    }
    grossList.push(roundCents(q.times(price)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
  });

  const subtotal = sum(grossList);
  let discountKind: "percent" | "amount" | null = null;
  let discountValue: string | null = null;
  let discountReason: string | null = null;
  let discountTotal = new Decimal(0);

  if (input.discount && D(input.discount.value).gt(0)) {
    if (!UNSIGNED.test(String(input.discount.value))) {
      throw new ApiError("VALIDATION_ERROR", "Discount value must be an unsigned decimal string");
    }
    discountKind = input.discount.kind;
    discountValue = D(input.discount.value).toFixed(2);
    discountReason = input.discount.reason?.trim() || null;
    if (discountKind === "percent") {
      const pct = D(input.discount.value);
      if (pct.gt(100)) throw new ApiError("VALIDATION_ERROR", "Discount percent cannot exceed 100");
      discountTotal = roundCents(subtotal.times(pct).div(100));
    } else {
      discountTotal = roundCents(D(input.discount.value));
    }
    if (discountTotal.lte(0)) {
      discountKind = null;
      discountValue = null;
      discountReason = null;
      discountTotal = new Decimal(0);
    }
    if (discountTotal.gt(subtotal)) {
      throw new ApiError("VALIDATION_ERROR", "Discount cannot exceed the bill value");
    }
  }

  const discounts = allocateDiscount(grossList, discountTotal);
  const priced: PricedLine[] = [];
  const breakdownMap = new Map<string, TaxBreakdownLine>();
  let taxableTotal = new Decimal(0);
  let exemptTotal = new Decimal(0);
  let taxTotal = new Decimal(0);
  let cogsTotal = new Decimal(0);
  let costOfSaleTotal = new Decimal(0);
  let costComplete = true;

  lines.forEach((line, index) => {
    const gross = grossList[index];
    const allocated = discounts[index];
    const net = gross.minus(allocated);
    const { treatment, taxName, rate } = treatmentFor(line, policy);
    let taxable = net;
    let tax = new Decimal(0);
    if (treatment === "taxable") {
      if (policy.pricesIncludeTax) {
        taxable = roundCents(net.div(new Decimal(1).plus(rate.div(100))));
        tax = net.minus(taxable);
      } else {
        taxable = net;
        tax = roundCents(net.times(rate).div(100));
      }
    }
    const lineTotal = net.plus(treatment === "taxable" && !policy.pricesIncludeTax ? tax : 0);

    let cgst = new Decimal(0);
    let sgst = new Decimal(0);
    let igst = new Decimal(0);
    if (tax.gt(0)) {
      if (policy.supplyType === "inter") {
        igst = tax;
      } else {
        cgst = roundCents(tax.div(2));
        sgst = tax.minus(cgst);
      }
    }

    const qty = D(line.quantity);
    const costTotal = roundCents(qty.times(D(line.unitCost)));
    let cogsAmount = new Decimal(0);
    if (line.trackStock) cogsAmount = costTotal;
    if (!line.costKnown) costComplete = false;

    if (treatment === "taxable") taxableTotal = taxableTotal.plus(taxable);
    else exemptTotal = exemptTotal.plus(taxable);
    taxTotal = taxTotal.plus(tax);
    cogsTotal = cogsTotal.plus(cogsAmount);
    costOfSaleTotal = costOfSaleTotal.plus(costTotal);

    const rateOut = rate.toFixed(4).replace(/\.?0+$/, "") || "0";
    const key = `${taxName}|${rateOut}|${treatment}`;
    const existing = breakdownMap.get(key);
    if (existing) {
      existing.taxableBasis = r2(D(existing.taxableBasis).plus(taxable)).toFixed(2);
      existing.cgst = r2(D(existing.cgst).plus(cgst)).toFixed(2);
      existing.sgst = r2(D(existing.sgst).plus(sgst)).toFixed(2);
      existing.igst = r2(D(existing.igst).plus(igst)).toFixed(2);
      existing.total = r2(D(existing.total).plus(tax)).toFixed(2);
    } else {
      breakdownMap.set(key, {
        taxName,
        taxTreatment: treatment,
        ratePercent: rateOut,
        taxableBasis: r2(taxable).toFixed(2),
        cgst: cgst.toFixed(2),
        sgst: sgst.toFixed(2),
        igst: igst.toFixed(2),
        total: tax.toFixed(2),
      });
    }

    priced.push({
      ...line,
      lineNo: index + 1,
      grossAmount: gross.toFixed(2),
      allocatedDiscount: allocated.toFixed(2),
      netAmount: net.toFixed(2),
      taxTreatment: treatment,
      effectiveTaxName: taxName,
      effectiveTaxRate: rateOut,
      taxableAmount: r2(taxable).toFixed(2),
      cgst: cgst.toFixed(2),
      sgst: sgst.toFixed(2),
      igst: igst.toFixed(2),
      taxAmount: r2(tax).toFixed(2),
      lineTotal: r2(lineTotal).toFixed(2),
      costTotal: costTotal.toFixed(2),
    });
  });

  const beforeRounding = sum([taxableTotal, exemptTotal, taxTotal]);
  let roundingAdjustment = new Decimal(0);
  let grandTotal = beforeRounding;
  if (policy.rounding === "nearest" && beforeRounding.gt(0)) {
    grandTotal = beforeRounding.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    roundingAdjustment = grandTotal.minus(beforeRounding);
  }

  const totals: PricingTotals = {
    subtotal: subtotal.toFixed(2),
    discountTotal: r2(discountTotal).toFixed(2),
    taxableTotal: r2(taxableTotal).toFixed(2),
    exemptTotal: r2(exemptTotal).toFixed(2),
    taxTotal: r2(taxTotal).toFixed(2),
    roundingAdjustment: r2(roundingAdjustment).toFixed(2),
    grandTotal: r2(grandTotal).toFixed(2),
    cogsTotal: r2(cogsTotal).toFixed(2),
    costOfSaleTotal: r2(costOfSaleTotal).toFixed(2),
    costComplete,
  };

  const taxBreakdown = Array.from(breakdownMap.values());
  const hash = canonicalHash({
    v: PRICING_VERSION,
    currency: policy.currency,
    documentType: policy.documentType,
    pricesIncludeTax: policy.pricesIncludeTax,
    supplyType: policy.supplyType,
    sellerStateCode: policy.sellerStateCode,
    placeOfSupplyState: policy.placeOfSupplyState,
    lines: priced.map((l) => ({
      variantId: l.variantId,
      quantity: D(l.quantity).toString(),
      unitPrice: D(l.unitPrice).toString(),
      discount: l.allocatedDiscount,
      taxable: l.taxableAmount,
      treatment: l.taxTreatment,
      rate: l.effectiveTaxRate,
      cgst: l.cgst,
      sgst: l.sgst,
      igst: l.igst,
      total: l.lineTotal,
    })),
    totals,
    discountKind,
    discountValue,
  });

  return {
    pricingVersion: PRICING_VERSION,
    lines: priced,
    taxBreakdown,
    totals,
    discountKind,
    discountValue,
    discountReason,
    hash,
  };
}

/** Compute the document type and supply type from seller/customer facts (never trusted input). */
export function resolveTaxContext(input: {
  registered: boolean;
  sellerStateCode: string;
  customerStateCode?: string | null;
  customerHasGstin?: boolean;
}): { documentType: DocumentType; supplyType: SupplyType; placeOfSupplyState: string; reason: string } {
  const placeOfSupplyState = input.customerStateCode || input.sellerStateCode;
  if (!input.registered) {
    return {
      documentType: "bill_of_supply",
      supplyType: "none",
      placeOfSupplyState,
      reason: "Seller has no GST registration: bill of supply, no GST charged.",
    };
  }
  if (input.customerStateCode && input.customerStateCode !== input.sellerStateCode) {
    return {
      documentType: "tax_invoice",
      supplyType: "inter",
      placeOfSupplyState,
      reason: "Place of supply is outside the seller's state: IGST.",
    };
  }
  return {
    documentType: "tax_invoice",
    supplyType: "intra",
    placeOfSupplyState,
    reason: input.customerStateCode
      ? "Place of supply is in the seller's state: CGST + SGST."
      : "Buyer state not recorded; place of supply defaults to the seller's state (CGST + SGST) for counter B2C sales.",
  };
}
