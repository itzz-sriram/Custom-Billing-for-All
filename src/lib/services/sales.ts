import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  creditNoteLines,
  creditNotes,
  customers,
  heldCarts,
  invoiceLines,
  invoiceTaxLines,
  invoices,
  paymentAllocations,
  payments,
  registers,
  salesQuotes,
  shifts,
  stockBalances,
  tenants,
} from "@/db/schema";
import { ApiError } from "@/lib/errors";
import { can, isRegistered, type Actor } from "@/lib/actor";
import { requireModule, requirePermission } from "@/lib/guards";
import { addDays, isValidDateString, fiscalYearFor, todayInTz } from "@/lib/dates";
import { canonicalHash } from "@/lib/hash";
import { D, dbM, dbQ, money2, r2, qtyText } from "@/lib/money";
import {
  computePricing,
  resolveTaxContext,
  PRICING_VERSION,
  type DiscountRequest,
  type DocumentType,
  type PriceableLine,
  type PricingPolicy,
  type PricingResult,
  type SupplyType,
} from "@/lib/pricing";
import { stateName } from "@/lib/india";
import { requireUuid } from "@/lib/ids";
import {
  enqueueOutbox,
  nextDocumentNumber,
  openPeriodFor,
  postJournal,
  writeAudit,
  type Tx,
} from "@/lib/services/core";
import { customerOutstanding, loadPriceableLines, type RequestLineInput } from "@/lib/services/catalog";
import { runIdempotent } from "@/lib/services/idempotency";
import { lockStockBalance, receiveStock, issueStock } from "@/lib/services/stock";

export type TenderMethod = "cash" | "upi" | "card" | "bank";
const TENDER_METHODS: TenderMethod[] = ["cash", "upi", "card", "bank"];
const UNSIGNED = /^\d+(\.\d+)?$/;
export type Disposition = "restock" | "quarantine" | "damaged" | "not_returned";
const DISPOSITIONS: Disposition[] = ["restock", "quarantine", "damaged", "not_returned"];

type CustomerRow = typeof customers.$inferSelect;

export function paymentStatusFor(total: string, paid: string): "Unpaid" | "PartiallyPaid" | "Paid" {
  const t = D(total);
  const p = D(paid);
  if (p.lte(0)) return "Unpaid";
  if (p.gte(t)) return "Paid";
  return "PartiallyPaid";
}

/* ------------------------------------------------------------------ helpers */

function normalizeLines(lines: RequestLineInput[]): { clientLineId: string; variantId: string; quantity: string }[] {
  return lines.map((l, i) => ({
    clientLineId: l.clientLineId ?? `line-${i + 1}`,
    variantId: l.variantId,
    quantity: D(l.quantity).toString(),
  }));
}

function normalizeDiscount(discount?: DiscountRequest | null): { kind: "percent" | "amount"; value: string; reason: string | null } | null {
  if (!discount) return null;
  const value = D(discount.value);
  if (value.lte(0)) return null;
  return {
    kind: discount.kind === "amount" ? "amount" : "percent",
    value: value.toFixed(2),
    reason: discount.reason?.trim() || null,
  };
}

function policyFor(
  actor: Actor,
  customer: { stateCode: string | null } | null,
): { policy: PricingPolicy; context: ReturnType<typeof resolveTaxContext> } {
  const registered = isRegistered(actor);
  const context = resolveTaxContext({
    registered,
    sellerStateCode: actor.branchStateCode,
    customerStateCode: customer?.stateCode ?? null,
  });
  return {
    context,
    policy: {
      currency: actor.currency,
      pricesIncludeTax: actor.pricesIncludeTax,
      registered,
      documentType: context.documentType,
      sellerStateCode: actor.branchStateCode,
      placeOfSupplyState: context.placeOfSupplyState,
      supplyType: context.supplyType,
      rounding: actor.invoiceRounding,
    },
  };
}

function validateDiscountPolicy(actor: Actor, pricing: PricingResult): void {
  const discountTotal = D(pricing.totals.discountTotal);
  if (discountTotal.lte(0)) return;
  if (!pricing.discountReason) {
    throw new ApiError("VALIDATION_ERROR", "Add a reason for the discount", { field: "discount.reason" });
  }
  const subtotal = D(pricing.totals.subtotal);
  const pctEquivalent =
    pricing.discountKind === "percent"
      ? D(pricing.discountValue ?? "0")
      : subtotal.gt(0)
        ? discountTotal.times(100).div(subtotal)
        : D(0);
  if (pctEquivalent.gt(D(actor.discountApprovalPercent)) && !can(actor, "sales.discount.override")) {
    throw new ApiError(
      "APPROVAL_REQUIRED",
      `Discounts above ${actor.discountApprovalPercent}% need a manager with override rights`,
      {
        thresholdPercent: actor.discountApprovalPercent,
        discountPercent: money2(pctEquivalent),
        discountTotal: pricing.totals.discountTotal,
      },
    );
  }
}

async function priceRequestTx(
  c: Tx,
  actor: Actor,
  p: { lines: RequestLineInput[]; discount?: DiscountRequest | null; customerId?: string | null; branchId: string },
): Promise<{
  pricing: PricingResult;
  policy: PricingPolicy;
  customer: CustomerRow | null;
  context: ReturnType<typeof resolveTaxContext>;
}> {
  let customer: CustomerRow | null = null;
  if (p.customerId) {
    requireUuid(p.customerId, "customerId");
    const rows = await c
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, actor.tenantId), eq(customers.id, p.customerId)))
      .limit(1);
    customer = rows[0] ?? null;
    if (!customer) throw new ApiError("VALIDATION_ERROR", "Customer not found for this business", { customerId: p.customerId });
    if (customer.status !== "active") throw new ApiError("VALIDATION_ERROR", "Customer is archived");
  }
  const { policy, context } = policyFor(actor, customer);
  const priceable = await loadPriceableLines(c, {
    tenantId: actor.tenantId,
    branchId: p.branchId,
    lines: p.lines,
  });
  const pricing = computePricing({ lines: priceable, policy, discount: normalizeDiscount(p.discount) });
  return { pricing, policy, customer, context };
}

async function buildSellerSnapshot(
  c: Tx,
  actor: Actor,
  branchId: string,
  policy: PricingPolicy,
  context: ReturnType<typeof resolveTaxContext>,
): Promise<{ sellerSnapshot: Record<string, unknown>; branchId: string; stateCode: string }> {
  const tRows = await c.select().from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1);
  const tenant = tRows[0];
  const bRows = await c
    .select()
    .from(branches)
    .where(and(eq(branches.tenantId, actor.tenantId), eq(branches.id, branchId), eq(branches.status, "active")))
    .limit(1);
  const branch = bRows[0];
  if (!tenant || !branch) throw new ApiError("NOT_FOUND", "Branch not found");
  return {
    branchId: branch.id,
    stateCode: branch.stateCode,
    sellerSnapshot: {
      name: tenant.legalName || tenant.name,
      tradeName: tenant.name,
      gstin: tenant.gstin,
      stateCode: branch.stateCode,
      stateName: stateName(branch.stateCode),
      addressLine: tenant.addressLine,
      city: tenant.city,
      pincode: tenant.pincode,
      country: tenant.country,
      documentType: policy.documentType,
      supplyType: policy.supplyType,
      placeOfSupplyState: policy.placeOfSupplyState,
      pricesIncludeTax: policy.pricesIncludeTax,
      taxReason: context.reason,
      currency: policy.currency,
    },
  };
}

function buildCustomerSnapshot(customer: CustomerRow | null): Record<string, unknown> {
  if (!customer) return { name: "Walk-in customer", gstin: null, stateCode: null, billingAddress: null };
  return {
    id: customer.id,
    name: customer.name,
    gstin: customer.gstin,
    stateCode: customer.stateCode,
    stateName: customer.stateCode ? stateName(customer.stateCode) : null,
    billingAddress: customer.billingAddress,
  };
}

/* -------------------------------------------------------------- idempotency */

/* -------------------------------------------------------------------- quotes */

export interface CalculateQuoteInput {
  lines: RequestLineInput[];
  discount?: DiscountRequest | null;
  customerId?: string | null;
}

function quoteHashFor(
  tenantId: string,
  branchId: string,
  customerId: string | null,
  lines: ReturnType<typeof normalizeLines>,
  discount: ReturnType<typeof normalizeDiscount>,
  pricingHash: string,
): string {
  return canonicalHash({
    pricingHash,
    tenantId,
    branchId,
    customerId,
    lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
    discount,
  });
}

export async function calculateQuote(actor: Actor, input: CalculateQuoteInput) {
  requirePermission(actor, "sales.quote");
  requireModule(actor, "pos");
  const normalizedLines = normalizeLines(input.lines ?? []);
  const normalizedDiscount = normalizeDiscount(input.discount);

  return db.transaction(async (tx) => {
    const priced = await priceRequestTx(tx, actor, {
      lines: input.lines,
      discount: input.discount,
      customerId: input.customerId ?? null,
      branchId: actor.branchId,
    });
    validateDiscountPolicy(actor, priced.pricing);

    const quoteId = randomUUID();
    const quoteHash = quoteHashFor(
      actor.tenantId,
      actor.branchId,
      priced.customer?.id ?? null,
      normalizedLines,
      normalizedDiscount,
      priced.pricing.hash,
    );
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await tx.insert(salesQuotes).values({
      id: quoteId,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      createdBy: actor.userId,
      inputHash: canonicalHash({ lines: normalizedLines, discount: normalizedDiscount }),
      quoteHash,
      payload: {
        request: { lines: normalizedLines, discount: normalizedDiscount, customerId: priced.customer?.id ?? null },
        pricing: priced.pricing,
        context: priced.context,
      },
      expiresAt,
    });

    // Stock availability is advisory at quote time; finalisation locks rows and re-checks.
    const tracked = priced.pricing.lines.filter((l) => l.trackStock);
    const warnings: string[] = [];
    if (tracked.length > 0) {
      const variantIds = Array.from(new Set(tracked.map((l) => l.variantId)));
      const balances = await tx
        .select({ variantId: stockBalances.variantId, quantity: stockBalances.quantity, reserved: stockBalances.reserved })
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.tenantId, actor.tenantId),
            eq(stockBalances.branchId, actor.branchId),
            inArray(stockBalances.variantId, variantIds),
          ),
        );
      const avail = new Map(balances.map((b) => [b.variantId, D(b.quantity).minus(D(b.reserved))]));
      const requested = new Map<string, ReturnType<typeof D>>();
      for (const line of tracked) {
        requested.set(line.variantId, (requested.get(line.variantId) ?? D(0)).plus(D(line.quantity)));
      }
      for (const [variantId, need] of requested) {
        const have = avail.get(variantId) ?? D(0);
        if (have.lt(need)) {
          const line = tracked.find((l) => l.variantId === variantId);
          warnings.push(
            have.lte(0)
              ? `${line?.itemName ?? "Item"} is out of stock`
              : `Only ${qtyText(have)} ${line?.unitCode ?? ""} of ${line?.itemName ?? "item"} is sellable; ${qtyText(need)} requested`,
          );
        }
      }
    }
    if (!priced.context.supplyType || priced.policy.documentType === "bill_of_supply") {
      warnings.push("No active GST registration: this will be issued as a bill of supply without GST.");
    }

    return {
      quoteId,
      quoteHash,
      currency: priced.policy.currency,
      expiresAt: expiresAt.toISOString(),
      pricingVersion: PRICING_VERSION,
      lines: priced.pricing.lines.map((l) => ({
        clientLineId: l.clientLineId,
        variantId: l.variantId,
        itemName: l.itemName,
        sku: l.sku,
        hsnSac: l.hsnSac,
        unitCode: l.unitCode,
        quantity: qtyText(l.quantity, 3),
        unitPrice: money2(l.unitPrice),
        grossAmount: l.grossAmount,
        allocatedDiscount: l.allocatedDiscount,
        taxableAmount: l.taxableAmount,
        taxName: l.effectiveTaxName,
        taxRate: l.effectiveTaxRate,
        taxTreatment: l.taxTreatment,
        taxAmount: l.taxAmount,
        lineTotal: l.lineTotal,
      })),
      // Cost fields are deliberately not part of the quote response: cashiers must not see COGS.
      totals: {
        subtotal: priced.pricing.totals.subtotal,
        discountTotal: priced.pricing.totals.discountTotal,
        taxableTotal: priced.pricing.totals.taxableTotal,
        exemptTotal: priced.pricing.totals.exemptTotal,
        taxTotal: priced.pricing.totals.taxTotal,
        roundingAdjustment: priced.pricing.totals.roundingAdjustment,
        grandTotal: priced.pricing.totals.grandTotal,
      },
      taxBreakdown: priced.pricing.taxBreakdown,
      discount: priced.pricing.totals.discountTotal !== "0.00"
        ? { kind: priced.pricing.discountKind, value: priced.pricing.discountValue, reason: priced.pricing.discountReason }
        : null,
      taxContext: {
        documentType: priced.policy.documentType,
        supplyType: priced.policy.supplyType,
        placeOfSupplyState: priced.policy.placeOfSupplyState,
        pricesIncludeTax: priced.policy.pricesIncludeTax,
        reason: priced.context.reason,
      },
      customerId: priced.customer?.id ?? null,
      warnings,
    };
  });
}

/* ---------------------------------------------------------------- finalizing */

export interface TenderInput {
  method: string;
  amount: string;
  reference?: string | null;
}

export interface FinalizeSaleInput {
  branchId: string;
  registerId: string;
  customerId?: string | null;
  lines: RequestLineInput[];
  discount?: DiscountRequest | null;
  tenders: TenderInput[];
  creditApproved?: boolean;
  notes?: string | null;
  quoteId: string;
  quoteHash: string;
}

export interface FinalizeResult {
  operationId: string;
  state: "Issued";
  invoiceId: string;
  invoiceNumber: string;
  commercialStatus: "Issued";
  regulatoryStatus: "NotApplicable" | "ManualReview";
  paymentStatus: "Unpaid" | "PartiallyPaid" | "Paid";
  total: string;
  paid: string;
  balance: string;
  currency: string;
  change: string;
  docType: DocumentType;
  supplyType: SupplyType;
  receiptUrl: string;
  replayed?: boolean;
}

interface SettlementRow {
  method: TenderMethod;
  amount: string;
  applied: string;
  change: string;
  reference: string | null;
}

interface IssueSaleParams {
  actor: Actor;
  source: "pos" | "manual";
  branchId: string;
  registerId: string | null;
  customerId: string | null;
  customer: CustomerRow | null;
  pricing: PricingResult;
  policy: PricingPolicy;
  context: ReturnType<typeof resolveTaxContext>;
  notes: string | null;
  tenders: TenderInput[];
  creditApproved: boolean;
  invoiceDate: string;
  operationId: string;
  draft?: { id: string; pricingHash: string | null };
}

interface IssueSaleCore {
  invoiceId: string;
  invoiceNumber: string;
  grandTotal: string;
  paid: string;
  balance: string;
  cogsTotal: string;
  paymentStatus: "Unpaid" | "PartiallyPaid" | "Paid";
  docType: DocumentType;
  supplyType: SupplyType;
  regulatoryStatus: "NotApplicable" | "ManualReview";
  change: string;
  settlement: SettlementRow[];
  shiftId: string | null;
}

async function issueSaleTx(tx: Tx, p: IssueSaleParams): Promise<IssueSaleCore> {
  const { actor, pricing, policy } = p;
  if (p.branchId !== actor.branchId) {
    throw new ApiError("BRANCH_FORBIDDEN", "You can only bill from your active branch", { branch: actor.branchId });
  }
  const totals = pricing.totals;
  const grandTotal = D(totals.grandTotal);

  // 1. Register + shift (POS) or branch check (manual draft).
  let registerId: string | null = null;
  let shiftId: string | null = null;
  if (p.source === "pos") {
    if (!p.registerId) throw new ApiError("VALIDATION_ERROR", "registerId is required for counter sales");
    const regRows = await tx
      .select()
      .from(registers)
      .where(
        and(
          eq(registers.tenantId, actor.tenantId),
          eq(registers.id, p.registerId),
          eq(registers.branchId, p.branchId),
          eq(registers.isActive, true),
        ),
      )
      .limit(1);
    if (!regRows[0]) throw new ApiError("BRANCH_FORBIDDEN", "Register is not active for your branch");
    registerId = regRows[0].id;
    const shiftRows = await tx
      .select()
      .from(shifts)
      .where(and(eq(shifts.tenantId, actor.tenantId), eq(shifts.registerId, registerId), eq(shifts.status, "open")))
      .limit(1)
      .for("update");
    if (!shiftRows[0]) {
      throw new ApiError("SHIFT_REQUIRED", "Open a register shift before taking a sale", { registerId });
    }
    shiftId = shiftRows[0].id;
  }

  // 2. Tender arithmetic (server-side). Change is never revenue; non-cash over-tender is rejected.
  let remaining = grandTotal;
  const settlement: SettlementRow[] = [];
  let changeTotal = D(0);
  for (const raw of p.tenders) {
    const method = raw.method as TenderMethod;
    if (!TENDER_METHODS.includes(method)) throw new ApiError("VALIDATION_ERROR", `Unknown tender method '${raw.method}'`);
    if (!UNSIGNED.test(String(raw.amount))) throw new ApiError("TENDER_INVALID", "Tender amount must be a number");
    const amount = r2(raw.amount);
    if (amount.lte(0)) throw new ApiError("TENDER_INVALID", "Tender amount must be greater than zero");
    if (remaining.lte(0)) throw new ApiError("TENDER_INVALID", "Tenders exceed the amount due");
    let applied = amount;
    let change = D(0);
    if (method === "cash") {
      if (amount.gt(remaining)) {
        applied = remaining;
        change = amount.minus(applied);
        changeTotal = changeTotal.plus(change);
      }
    } else if (amount.gt(remaining)) {
      throw new ApiError("TENDER_INVALID", "A UPI / card / bank tender cannot exceed the amount due", {
        method,
        remaining: money2(remaining),
        tendered: money2(amount),
      });
    }
    settlement.push({
      method,
      amount: amount.toFixed(2),
      applied: applied.toFixed(2),
      change: change.toFixed(2),
      reference: raw.reference?.trim() || null,
    });
    remaining = remaining.minus(applied);
  }
  const paidTotal = grandTotal.minus(remaining);
  const balance = remaining;
  if (balance.lt(0)) throw new ApiError("TENDER_INVALID", "Tenders exceed the amount due");

  // 3. Credit gate (permission + explicit approval + credit limit).
  if (balance.gt(0)) {
    if (!p.customer) {
      throw new ApiError("CUSTOMER_REQUIRED", "Select a customer and approve credit for the unpaid balance", {
        balance: money2(balance),
      });
    }
    if (!can(actor, "sales.credit.approve")) {
      throw new ApiError("APPROVAL_REQUIRED", "Credit sales need a user with credit approval rights", {
        balance: money2(balance),
        permission: "sales.credit.approve",
      });
    }
    if (!p.creditApproved) {
      throw new ApiError("APPROVAL_REQUIRED", "Confirm credit approval for the unpaid balance", {
        balance: money2(balance),
      });
    }
    const outstanding = await customerOutstanding(tx, actor.tenantId, p.customer.id);
    const projected = D(outstanding.outstanding).plus(balance);
    if (projected.gt(D(p.customer.creditLimit))) {
      throw new ApiError("CREDIT_LIMIT_EXCEEDED", "This sale would exceed the customer's credit limit", {
        creditLimit: money2(p.customer.creditLimit),
        outstanding: outstanding.outstanding,
        invoiceBalance: money2(balance),
        projected: money2(projected),
      });
    }
  }

  // 4. Open period + fiscal year + document number.
  await openPeriodFor(tx, actor.tenantId, p.invoiceDate, actor.fiscalYearStartMonth);
  const fy = fiscalYearFor(p.invoiceDate, actor.fiscalYearStartMonth).label;
  const series = policy.documentType === "tax_invoice" ? actor.invoiceSeries : "BOS";
  const number = await nextDocumentNumber(tx, {
    tenantId: actor.tenantId,
    docType: policy.documentType,
    series,
    fiscalYear: fy,
  });

  // 5. Resolve invoice + line identity before touching stock (effect keys need stable ids).
  const invoiceId = p.draft?.id ?? randomUUID();
  let lineIds: string[];
  if (p.draft) {
    const existing = await tx
      .select({ id: invoiceLines.id, lineNo: invoiceLines.lineNo })
      .from(invoiceLines)
      .where(and(eq(invoiceLines.tenantId, actor.tenantId), eq(invoiceLines.invoiceId, invoiceId)))
      .orderBy(asc(invoiceLines.lineNo));
    if (existing.length !== pricing.lines.length) {
      throw new ApiError("INTERNAL_ERROR", "Draft lines do not match the repriced basket");
    }
    lineIds = pricing.lines.map((l) => {
      const id = existing.find((row) => row.lineNo === l.lineNo)?.id;
      if (!id) throw new ApiError("INTERNAL_ERROR", "Draft line numbering is inconsistent");
      return id;
    });
  } else {
    lineIds = pricing.lines.map(() => randomUUID());
  }

  // 6. Deterministic stock locks (sorted by variant), then issue stock at the locked average cost.
  const trackedNeeds = new Map<string, { quantity: ReturnType<typeof D>; sku: string }>();
  for (const line of pricing.lines) {
    if (!line.trackStock) continue;
    const entry = trackedNeeds.get(line.variantId) ?? { quantity: D(0), sku: line.sku };
    entry.quantity = entry.quantity.plus(D(line.quantity));
    trackedNeeds.set(line.variantId, entry);
  }
  for (const variantId of Array.from(trackedNeeds.keys()).sort()) {
    const need = trackedNeeds.get(variantId)!;
    const balance = await lockStockBalance(tx, { tenantId: actor.tenantId, branchId: p.branchId, variantId });
    const available = balance.quantity.minus(balance.reserved);
    if (available.lt(need.quantity)) {
      throw new ApiError("STOCK_UNAVAILABLE", `Not enough sellable stock for ${need.sku}`, {
        variantId,
        sku: need.sku,
        available: qtyText(available),
        requested: qtyText(need.quantity),
      });
    }
  }

  let cogsActual = D(0);
  const lineCosts = new Map<number, { unitCost: string; costTotal: string }>();
  for (let i = 0; i < pricing.lines.length; i += 1) {
    const line = pricing.lines[i];
    if (!line.trackStock) continue;
    const issued = await issueStock(tx, {
      tenantId: actor.tenantId,
      branchId: p.branchId,
      variantId: line.variantId,
      quantity: line.quantity,
      movementType: "sale",
      sourceType: "invoice",
      sourceId: invoiceId,
      sourceLineId: lineIds[i],
      effectKey: `invoice:${invoiceId}:line:${lineIds[i]}`,
      reference: number,
      createdBy: actor.userId,
      sku: line.sku,
    });
    cogsActual = cogsActual.plus(issued.value);
    lineCosts.set(i, { unitCost: issued.unitCost, costTotal: issued.value });
  }

  // 7. Snapshots + header.
  const seller = await buildSellerSnapshot(tx, actor, p.branchId, policy, p.context);
  const customerSnapshot = buildCustomerSnapshot(p.customer);
  const dueDate = balance.gt(0) && p.customer ? addDays(p.invoiceDate, p.customer.creditDays) : null;
  const regulatoryStatus: "NotApplicable" | "ManualReview" =
    policy.documentType === "tax_invoice" && p.customer?.gstin ? "ManualReview" : "NotApplicable";

  const lineCostFor = (i: number): { unitCost: string; costTotal: string } => {
    const line = pricing.lines[i];
    const actual = lineCosts.get(i);
    if (actual) return actual;
    return { unitCost: dbM(line.unitCost), costTotal: dbM(line.costTotal) };
  };

  if (p.draft) {
    // Cost snapshot refresh happens while the parent is still a draft (posted history stays immutable).
    for (let i = 0; i < pricing.lines.length; i += 1) {
      const cost = lineCostFor(i);
      await tx
        .update(invoiceLines)
        .set({
          unitCost: cost.unitCost,
          costTotal: cost.costTotal,
          costKnown: pricing.lines[i].costKnown,
        })
        .where(and(eq(invoiceLines.tenantId, actor.tenantId), eq(invoiceLines.id, lineIds[i])));
    }
    const updated = await tx
      .update(invoices)
      .set({
        status: "issued",
        number,
        issuedAt: new Date(),
        finalizedBy: actor.userId,
        docType: policy.documentType,
        customerId: p.customerId,
        customerName: p.customer?.name ?? "Walk-in customer",
        customerGstin: p.customer?.gstin ?? null,
        customerSnapshot,
        sellerSnapshot: seller.sellerSnapshot,
        placeOfSupplyState: policy.placeOfSupplyState,
        supplyType: policy.supplyType,
        fiscalYear: fy,
        dueDate,
        currency: policy.currency,
        cogsTotal: dbM(cogsActual),
        costComplete: totals.costComplete,
        pricingHash: pricing.hash,
        pricingVersion: PRICING_VERSION,
        discountKind: pricing.discountKind,
        discountValue: pricing.discountValue,
        discountReason: pricing.discountReason,
        notes: p.notes,
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, invoiceId), eq(invoices.status, "draft")))
      .returning({ id: invoices.id });
    if (!updated[0]) throw new ApiError("DOCUMENT_ALREADY_ISSUED", "Invoice is not a draft any more");
  } else {
    await tx.insert(invoices).values({
      id: invoiceId,
      tenantId: actor.tenantId,
      branchId: p.branchId,
      registerId,
      shiftId,
      number,
      docType: policy.documentType,
      status: "issued",
      customerId: p.customer?.id ?? null,
      customerName: p.customer?.name ?? "Walk-in customer",
      customerGstin: p.customer?.gstin ?? null,
      customerSnapshot,
      sellerSnapshot: seller.sellerSnapshot,
      placeOfSupplyState: policy.placeOfSupplyState,
      supplyType: policy.supplyType,
      currency: policy.currency,
      invoiceDate: p.invoiceDate,
      dueDate,
      fiscalYear: fy,
      issuedAt: new Date(),
      subtotal: dbM(totals.subtotal),
      discountTotal: dbM(totals.discountTotal),
      discountKind: pricing.discountKind,
      discountValue: pricing.discountValue,
      discountReason: pricing.discountReason,
      taxableTotal: dbM(totals.taxableTotal),
      exemptTotal: dbM(totals.exemptTotal),
      taxTotal: dbM(totals.taxTotal),
      roundingAdjustment: dbM(totals.roundingAdjustment),
      grandTotal: dbM(totals.grandTotal),
      cogsTotal: dbM(cogsActual),
      costComplete: totals.costComplete,
      notes: p.notes,
      source: "pos",
      pricingVersion: PRICING_VERSION,
      pricingHash: pricing.hash,
      createdBy: actor.userId,
      finalizedBy: actor.userId,
    });

    await tx.insert(invoiceLines).values(
      pricing.lines.map((l, i) => {
        const cost = lineCostFor(i);
        return {
          id: lineIds[i],
          tenantId: actor.tenantId,
          invoiceId,
          lineNo: l.lineNo,
          variantId: l.variantId,
          itemName: l.itemName,
          sku: l.sku,
          hsnSac: l.hsnSac,
          unitCode: l.unitCode,
          quantity: dbQ(l.quantity),
          unitPrice: dbM(l.unitPrice),
          grossAmount: dbM(l.grossAmount),
          allocatedDiscount: dbM(l.allocatedDiscount),
          netAmount: dbM(l.netAmount),
          taxableAmount: dbM(l.taxableAmount),
          taxTreatment: l.taxTreatment,
          taxName: l.effectiveTaxName,
          taxRate: l.effectiveTaxRate,
          cgst: dbM(l.cgst),
          sgst: dbM(l.sgst),
          igst: dbM(l.igst),
          taxAmount: dbM(l.taxAmount),
          lineTotal: dbM(l.lineTotal),
          unitCost: cost.unitCost,
          costTotal: cost.costTotal,
          costKnown: l.costKnown,
          trackStock: l.trackStock,
        };
      }),
    );
    await tx.insert(invoiceTaxLines).values(
      pricing.taxBreakdown.map((t) => ({
        tenantId: actor.tenantId,
        invoiceId,
        taxName: t.taxName,
        taxTreatment: t.taxTreatment,
        ratePercent: t.ratePercent,
        taxableBasis: dbM(t.taxableBasis),
        cgst: dbM(t.cgst),
        sgst: dbM(t.sgst),
        igst: dbM(t.igst),
        total: dbM(t.total),
      })),
    );
  }

  // 8. Tenders → payments, allocations and receipt journals.
  for (const s of settlement) {
    const applied = D(s.applied);
    if (applied.lte(0)) continue;
    const paymentId = randomUUID();
    await tx.insert(payments).values({
      id: paymentId,
      tenantId: actor.tenantId,
      branchId: p.branchId,
      shiftId,
      type: "customer_receipt",
      direction: "in",
      method: s.method,
      amount: dbM(applied),
      currency: policy.currency,
      status: "confirmed",
      confirmationSource: "manual",
      reference: s.reference,
      customerId: p.customer?.id ?? null,
      tenderedAmount: s.method === "cash" ? dbM(s.amount) : null,
      changeAmount: s.method === "cash" ? dbM(s.change) : null,
      recordedBy: actor.userId,
      note: `Counter receipt for ${number} (manually recorded tender)`,
    });
    await tx.insert(paymentAllocations).values({
      tenantId: actor.tenantId,
      paymentId,
      invoiceId,
      amount: dbM(applied),
    });
    await postJournal(tx, {
      tenantId: actor.tenantId,
      branchId: p.branchId,
      entryDate: p.invoiceDate,
      sourceType: "payment",
      sourceId: paymentId,
      effectKey: `payment:${paymentId}`,
      memo: `Receipt ${s.method} for ${number}`,
      createdBy: actor.userId,
      fiscalStartMonth: actor.fiscalYearStartMonth,
      lines: [
        {
          accountSys: s.method === "cash" ? "cash" : "bank",
          debit: applied.toFixed(2),
          customerId: p.customer?.id ?? null,
          description: `${s.method.toUpperCase()} received on ${number}`,
        },
        { accountSys: "ar", credit: applied.toFixed(2), customerId: p.customer?.id ?? null, description: `Receipt on ${number}` },
      ],
    });
    await enqueueOutbox(tx, {
      tenantId: actor.tenantId,
      eventType: "payment.confirmed",
      payload: { paymentId, invoiceId, amount: applied.toFixed(2), currency: policy.currency, method: s.method },
    });
  }

  // 9. Sale journal: AR → revenue + output tax (+ rounding); COGS → inventory.
  const revenue = D(totals.taxableTotal).plus(totals.exemptTotal);
  const rounding = D(totals.roundingAdjustment);
  const saleLines: { accountSys: string; debit?: string; credit?: string; customerId?: string | null; description?: string }[] = [
    { accountSys: "ar", debit: grandTotal.toFixed(2), customerId: p.customer?.id ?? null, description: `Invoice ${number}` },
  ];
  if (revenue.gt(0)) saleLines.push({ accountSys: "revenue", credit: revenue.toFixed(2), description: `Sales ${number}` });
  if (D(totals.taxTotal).gt(0)) saleLines.push({ accountSys: "output_tax", credit: totals.taxTotal, description: `Output GST ${number}` });
  if (rounding.gt(0)) saleLines.push({ accountSys: "rounding", credit: rounding.toFixed(2), description: `Rounding ${number}` });
  if (rounding.lt(0)) saleLines.push({ accountSys: "rounding", debit: rounding.abs().toFixed(2), description: `Rounding ${number}` });
  if (cogsActual.gt(0)) {
    saleLines.push({ accountSys: "cogs", debit: cogsActual.toFixed(2), description: `Cost of goods sold ${number}` });
    saleLines.push({ accountSys: "inventory", credit: cogsActual.toFixed(2), description: `Stock issued ${number}` });
  }
  await postJournal(tx, {
    tenantId: actor.tenantId,
    branchId: p.branchId,
    entryDate: p.invoiceDate,
    sourceType: "sales_invoice",
    sourceId: invoiceId,
    effectKey: `invoice:${invoiceId}`,
    memo: `${policy.documentType === "tax_invoice" ? "Tax invoice" : "Bill of supply"} ${number}`,
    createdBy: actor.userId,
    fiscalStartMonth: actor.fiscalYearStartMonth,
    lines: saleLines,
  });

  // 10. Audit + outbox.
  const paymentStatus = paymentStatusFor(grandTotal.toFixed(2), paidTotal.toFixed(2));
  await writeAudit(tx, {
    tenantId: actor.tenantId,
    branchId: p.branchId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    action: p.source === "pos" ? "sale.finalized" : "invoice.finalized",
    entityType: "invoice",
    entityId: invoiceId,
    summary: `${number} issued for ${money2(grandTotal)} ${policy.currency} (${p.customer ? p.customer.name : "walk-in"})`,
    metadata: {
      invoiceId,
      number,
      grandTotal: grandTotal.toFixed(2),
      paid: paidTotal.toFixed(2),
      balance: balance.toFixed(2),
      docType: policy.documentType,
      supplyType: policy.supplyType,
      tenders: settlement
        .filter((s) => D(s.applied).gt(0))
        .map((s) => ({ method: s.method, applied: s.applied })),
      creditApproved: balance.gt(0) ? true : undefined,
      regulatoryStatus,
      operationId: p.operationId,
    },
  });
  await enqueueOutbox(tx, {
    tenantId: actor.tenantId,
    eventType: "invoice.issued",
    payload: {
      invoiceId,
      number,
      docType: policy.documentType,
      grandTotal: grandTotal.toFixed(2),
      balance: balance.toFixed(2),
      currency: policy.currency,
      customerId: p.customer?.id ?? null,
      regulatoryStatus,
    },
  });

  return {
    invoiceId,
    invoiceNumber: number,
    grandTotal: grandTotal.toFixed(2),
    paid: paidTotal.toFixed(2),
    balance: balance.toFixed(2),
    cogsTotal: cogsActual.toFixed(2),
    paymentStatus,
    docType: policy.documentType,
    supplyType: policy.supplyType,
    regulatoryStatus,
    change: changeTotal.toFixed(2),
    settlement,
    shiftId,
  };
}

export async function finalizeSale(
  actor: Actor,
  input: FinalizeSaleInput,
  operationKey: string,
): Promise<FinalizeResult> {
  requirePermission(actor, "sales.finalize");
  if (input.branchId && input.branchId !== actor.branchId) {
    throw new ApiError("BRANCH_FORBIDDEN", "You can only bill from your active branch");
  }
  const normalizedLines = normalizeLines(input.lines ?? []);
  const normalizedDiscount = normalizeDiscount(input.discount);
  const normalizedTenders = (input.tenders ?? []).map((t) => ({
    method: String(t.method),
    amount: D(t.amount ?? "0").toFixed(2),
    reference: t.reference?.trim() || null,
  }));
  requireUuid(input.registerId, "registerId");
  const requestHash = canonicalHash({
    branchId: actor.branchId,
    registerId: input.registerId,
    customerId: input.customerId ?? null,
    lines: normalizedLines,
    discount: normalizedDiscount,
    tenders: normalizedTenders,
    creditApproved: Boolean(input.creditApproved),
    notes: input.notes?.trim() || null,
    quoteId: input.quoteId,
    quoteHash: input.quoteHash,
  });

  return runIdempotent<FinalizeResult>(actor.tenantId, "pos.sale.finalize", operationKey, requestHash, async (tx) => {
    if (!input.quoteId || !input.quoteHash) {
      throw new ApiError("VALIDATION_ERROR", "quoteId and quoteHash are required; price the basket first");
    }
    requireUuid(input.quoteId, "quoteId");
    const quoteRows = await tx
      .select()
      .from(salesQuotes)
      .where(and(eq(salesQuotes.tenantId, actor.tenantId), eq(salesQuotes.id, input.quoteId)))
      .limit(1);
    const quote = quoteRows[0];
    if (!quote) throw new ApiError("QUOTE_EXPIRED", "The quote no longer exists; re-price the basket");
    if (quote.expiresAt.getTime() < Date.now()) {
      throw new ApiError("QUOTE_EXPIRED", "The quote has expired; re-price the basket");
    }
    if (quote.createdBy && quote.createdBy !== actor.userId) {
      throw new ApiError("FORBIDDEN", "This quote belongs to a different user; re-price the basket");
    }

    const priced = await priceRequestTx(tx, actor, {
      lines: input.lines,
      discount: input.discount,
      customerId: input.customerId ?? null,
      branchId: actor.branchId,
    });
    validateDiscountPolicy(actor, priced.pricing);

    const expectedHash = quoteHashFor(
      actor.tenantId,
      actor.branchId,
      priced.customer?.id ?? null,
      normalizedLines,
      normalizedDiscount,
      priced.pricing.hash,
    );
    const quotePayload = quote.payload as { pricing?: { totals?: { grandTotal?: string } } };
    if (expectedHash !== quote.quoteHash || expectedHash !== input.quoteHash) {
      throw new ApiError("PRICE_CHANGED", "Prices or taxes changed since the basket was quoted", {
        previousTotal: quotePayload.pricing?.totals?.grandTotal ?? null,
        currentTotal: priced.pricing.totals.grandTotal,
        currency: priced.policy.currency,
      });
    }

    const registerRows = await tx
      .select({ branchId: registers.branchId })
      .from(registers)
      .where(and(eq(registers.tenantId, actor.tenantId), eq(registers.id, input.registerId)))
      .limit(1);
    if (!registerRows[0] || registerRows[0].branchId !== actor.branchId) {
      throw new ApiError("BRANCH_FORBIDDEN", "Register does not belong to your active branch");
    }

    const core = await issueSaleTx(tx, {
      actor,
      source: "pos",
      branchId: actor.branchId,
      registerId: input.registerId,
      customerId: priced.customer?.id ?? null,
      customer: priced.customer,
      pricing: priced.pricing,
      policy: priced.policy,
      context: priced.context,
      notes: input.notes?.trim() || null,
      tenders: input.tenders,
      creditApproved: Boolean(input.creditApproved),
      invoiceDate: actor.businessDate,
      operationId: operationKey,
    });

    return {
      operationId: operationKey,
      state: "Issued",
      invoiceId: core.invoiceId,
      invoiceNumber: core.invoiceNumber,
      commercialStatus: "Issued",
      regulatoryStatus: core.regulatoryStatus,
      paymentStatus: core.paymentStatus,
      total: core.grandTotal,
      paid: core.paid,
      balance: core.balance,
      currency: priced.policy.currency,
      change: core.change,
      docType: core.docType,
      supplyType: core.supplyType,
      receiptUrl: `/app/${actor.tenantSlug}/invoices/${core.invoiceId}`,
    };
  });
}

/* -------------------------------------------------------------- draft invoices */

export interface DraftInvoiceInput {
  customerId: string;
  lines: RequestLineInput[];
  discount?: DiscountRequest | null;
  notes?: string | null;
  invoiceDate?: string | null;
}

export async function createDraftInvoice(actor: Actor, input: DraftInvoiceInput): Promise<{ invoiceId: string }> {
  requirePermission(actor, "sales.draft.create");
  requireModule(actor, "invoices");
  if (!input.customerId) throw new ApiError("CUSTOMER_REQUIRED", "Choose a customer for this invoice");
  const invoiceDate = input.invoiceDate?.trim() || actor.businessDate;
  if (!isValidDateString(invoiceDate)) throw new ApiError("VALIDATION_ERROR", "Invoice date must be YYYY-MM-DD");

  return db.transaction(async (tx) => {
    const priced = await priceRequestTx(tx, actor, {
      lines: input.lines,
      discount: input.discount,
      customerId: input.customerId,
      branchId: actor.branchId,
    });
    validateDiscountPolicy(actor, priced.pricing);
    const customer = priced.customer as CustomerRow;
    const { policy, context, pricing } = priced;
    const totals = pricing.totals;
    const seller = await buildSellerSnapshot(tx, actor, actor.branchId, policy, context);
    const fy = fiscalYearFor(invoiceDate, actor.fiscalYearStartMonth).label;
    const invoiceId = randomUUID();

    await tx.insert(invoices).values({
      id: invoiceId,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      registerId: null,
      shiftId: null,
      number: null,
      docType: policy.documentType,
      status: "draft",
      customerId: customer.id,
      customerName: customer.name,
      customerGstin: customer.gstin,
      customerSnapshot: buildCustomerSnapshot(customer),
      sellerSnapshot: seller.sellerSnapshot,
      placeOfSupplyState: policy.placeOfSupplyState,
      supplyType: policy.supplyType,
      currency: policy.currency,
      invoiceDate,
      dueDate: addDays(invoiceDate, customer.creditDays),
      fiscalYear: fy,
      subtotal: dbM(totals.subtotal),
      discountTotal: dbM(totals.discountTotal),
      discountKind: pricing.discountKind,
      discountValue: pricing.discountValue,
      discountReason: pricing.discountReason,
      taxableTotal: dbM(totals.taxableTotal),
      exemptTotal: dbM(totals.exemptTotal),
      taxTotal: dbM(totals.taxTotal),
      roundingAdjustment: dbM(totals.roundingAdjustment),
      grandTotal: dbM(totals.grandTotal),
      cogsTotal: dbM(totals.cogsTotal),
      costComplete: totals.costComplete,
      notes: input.notes?.trim() || null,
      source: "manual",
      pricingVersion: PRICING_VERSION,
      pricingHash: pricing.hash,
      createdBy: actor.userId,
    });

    const lineIds = pricing.lines.map(() => randomUUID());
    await tx.insert(invoiceLines).values(
      pricing.lines.map((l, i) => ({
        id: lineIds[i],
        tenantId: actor.tenantId,
        invoiceId,
        lineNo: l.lineNo,
        variantId: l.variantId,
        itemName: l.itemName,
        sku: l.sku,
        hsnSac: l.hsnSac,
        unitCode: l.unitCode,
        quantity: dbQ(l.quantity),
        unitPrice: dbM(l.unitPrice),
        grossAmount: dbM(l.grossAmount),
        allocatedDiscount: dbM(l.allocatedDiscount),
        netAmount: dbM(l.netAmount),
        taxableAmount: dbM(l.taxableAmount),
        taxTreatment: l.taxTreatment,
        taxName: l.effectiveTaxName,
        taxRate: l.effectiveTaxRate,
        cgst: dbM(l.cgst),
        sgst: dbM(l.sgst),
        igst: dbM(l.igst),
        taxAmount: dbM(l.taxAmount),
        lineTotal: dbM(l.lineTotal),
        unitCost: dbM(l.unitCost),
        costTotal: dbM(l.costTotal),
        costKnown: l.costKnown,
        trackStock: l.trackStock,
      })),
    );
    await tx.insert(invoiceTaxLines).values(
      pricing.taxBreakdown.map((t) => ({
        tenantId: actor.tenantId,
        invoiceId,
        taxName: t.taxName,
        taxTreatment: t.taxTreatment,
        ratePercent: t.ratePercent,
        taxableBasis: dbM(t.taxableBasis),
        cgst: dbM(t.cgst),
        sgst: dbM(t.sgst),
        igst: dbM(t.igst),
        total: dbM(t.total),
      })),
    );

    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "invoice.draft.created",
      entityType: "invoice",
      entityId: invoiceId,
      summary: `Draft invoice for ${customer.name} prepared for ${money2(totals.grandTotal)} ${policy.currency}`,
      metadata: { invoiceId, grandTotal: totals.grandTotal, docType: policy.documentType, lines: pricing.lines.length },
    });
    return { invoiceId };
  });
}

export async function finalizeDraftInvoice(
  actor: Actor,
  invoiceId: string,
  operationKey: string,
): Promise<FinalizeResult> {
  requirePermission(actor, "sales.finalize");
  requireModule(actor, "invoices");
  requireUuid(invoiceId, "invoiceId");
  const requestHash = canonicalHash({ invoiceId });
  return runIdempotent<FinalizeResult>(actor.tenantId, "invoice.finalize", operationKey, requestHash, async (tx) => {
    const rows = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, invoiceId)))
      .limit(1)
      .for("update");
    const draft = rows[0];
    if (!draft) throw new ApiError("NOT_FOUND", "Invoice not found");
    if (draft.status !== "draft") throw new ApiError("DOCUMENT_ALREADY_ISSUED", "Invoice is already issued");
    if (!draft.customerId) throw new ApiError("CUSTOMER_REQUIRED", "Draft has no customer");
    if (draft.branchId !== actor.branchId) {
      throw new ApiError("BRANCH_FORBIDDEN", "Switch to the branch that owns this draft");
    }

    const draftLines = await tx
      .select({
        lineNo: invoiceLines.lineNo,
        variantId: invoiceLines.variantId,
        quantity: invoiceLines.quantity,
        unitPrice: invoiceLines.unitPrice,
        allocatedDiscount: invoiceLines.allocatedDiscount,
      })
      .from(invoiceLines)
      .where(and(eq(invoiceLines.tenantId, actor.tenantId), eq(invoiceLines.invoiceId, invoiceId)))
      .orderBy(asc(invoiceLines.lineNo));
    if (draftLines.length === 0) throw new ApiError("VALIDATION_ERROR", "Draft has no lines");

    // Guard: this endpoint re-prices from the catalogue. A draft whose stored unit
    // prices / discounts no longer match the catalogue is rejected, never silently re-priced.
    const lines = draftLines.map((l, i, arr) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      clientLineId: `line-${i + 1}-of-${arr.length}`,
    }));
    const discount =
      draft.discountKind && draft.discountValue && D(draft.discountValue).gt(0)
        ? ({ kind: draft.discountKind, value: draft.discountValue, reason: draft.discountReason } as DiscountRequest)
        : null;
    const priced = await priceRequestTx(tx, actor, {
      lines,
      discount,
      customerId: draft.customerId,
      branchId: actor.branchId,
    });
    validateDiscountPolicy(actor, priced.pricing);

    const storedHash = draft.pricingHash;
    if (priced.pricing.hash !== storedHash) {
      throw new ApiError("PRICE_CHANGED", "Catalogue prices or tax rules changed after this draft was prepared", {
        previousTotal: draft.grandTotal,
        currentTotal: priced.pricing.totals.grandTotal,
        currency: draft.currency,
        previousPricingHash: storedHash,
        currentPricingHash: priced.pricing.hash,
      });
    }
    for (let i = 0; i < draftLines.length; i += 1) {
      if (D(priced.pricing.lines[i].unitPrice).toString() !== D(draftLines[i].unitPrice).toString()) {
        throw new ApiError("PRICE_CHANGED", "Catalogue prices changed after this draft was prepared", {
          previousTotal: draft.grandTotal,
          currentTotal: priced.pricing.totals.grandTotal,
          currency: draft.currency,
        });
      }
    }

    const core = await issueSaleTx(tx, {
      actor,
      source: "manual",
      branchId: actor.branchId,
      registerId: null,
      customerId: draft.customerId,
      customer: priced.customer,
      pricing: priced.pricing,
      policy: priced.policy,
      context: priced.context,
      notes: draft.notes,
      tenders: [],
      creditApproved: true,
      invoiceDate: draft.invoiceDate,
      operationId: operationKey,
      draft: { id: invoiceId, pricingHash: storedHash },
    });

    return {
      operationId: operationKey,
      state: "Issued",
      invoiceId: core.invoiceId,
      invoiceNumber: core.invoiceNumber,
      commercialStatus: "Issued",
      regulatoryStatus: core.regulatoryStatus,
      paymentStatus: core.paymentStatus,
      total: core.grandTotal,
      paid: core.paid,
      balance: core.balance,
      currency: priced.policy.currency,
      change: core.change,
      docType: core.docType,
      supplyType: core.supplyType,
      receiptUrl: `/app/${actor.tenantSlug}/invoices/${core.invoiceId}`,
    };
  });
}

export async function deleteDraftInvoice(actor: Actor, invoiceId: string): Promise<void> {
  requirePermission(actor, "sales.draft.create");
  requireUuid(invoiceId, "invoiceId");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: invoices.id, number: invoices.number, status: invoices.status, createdBy: invoices.createdBy })
      .from(invoices)
      .where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, invoiceId)))
      .limit(1)
      .for("update");
    const draft = rows[0];
    if (!draft) throw new ApiError("NOT_FOUND", "Invoice not found");
    if (draft.status !== "draft") throw new ApiError("DOCUMENT_ALREADY_ISSUED", "Issued invoices cannot be deleted");
    await tx.delete(invoiceTaxLines).where(and(eq(invoiceTaxLines.tenantId, actor.tenantId), eq(invoiceTaxLines.invoiceId, invoiceId)));
    await tx.delete(invoiceLines).where(and(eq(invoiceLines.tenantId, actor.tenantId), eq(invoiceLines.invoiceId, invoiceId)));
    await tx.delete(invoices).where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, invoiceId)));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "invoice.draft.discarded",
      entityType: "invoice",
      entityId: invoiceId,
      summary: "Draft invoice discarded (never issued)",
    });
  });
}

/* ---------------------------------------------------------------- returns & CN */

export interface ReturnInput {
  lines: { invoiceLineId: string; quantity: string; disposition: Disposition }[];
  reason: string;
  refundMethod: "none" | "cash" | "bank";
}

export async function createReturn(
  actor: Actor,
  invoiceId: string,
  input: ReturnInput,
  operationKey: string,
): Promise<{
  creditNoteId: string;
  creditNoteNumber: string;
  invoiceId: string;
  taxableTotal: string;
  taxTotal: string;
  grandTotal: string;
  appliedToInvoice: string;
  refundAmount: string;
  refundMethod: string;
  customerCreditRemaining: string;
  invoiceBalanceAfter: string;
  cogsReversed: string;
  lines: { sku: string; quantity: string; disposition: string; lineTotal: string }[];
  replayed?: boolean;
}> {
  requirePermission(actor, "returns.create");
  requireModule(actor, "invoices");
  requireUuid(invoiceId, "invoiceId");
  if (!input.reason || input.reason.trim().length < 3) {
    throw new ApiError("VALIDATION_ERROR", "A return reason is required");
  }
  if (!["none", "cash", "bank"].includes(input.refundMethod)) {
    throw new ApiError("VALIDATION_ERROR", "refundMethod must be none, cash or bank");
  }
  if (input.refundMethod !== "none") requirePermission(actor, "refunds.approve");
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new ApiError("VALIDATION_ERROR", "Select at least one line to return");
  }
  for (const line of input.lines) {
    if (!UNSIGNED.test(String(line.quantity)) || D(line.quantity).lte(0)) {
      throw new ApiError("VALIDATION_ERROR", "Return quantity must be greater than zero");
    }
    if (!DISPOSITIONS.includes(line.disposition)) throw new ApiError("VALIDATION_ERROR", "Unknown stock disposition");
  }

  const normalized = input.lines.map((l) => ({
    invoiceLineId: l.invoiceLineId,
    quantity: D(l.quantity).toString(),
    disposition: l.disposition,
  }));
  const requestHash = canonicalHash({
    invoiceId,
    lines: normalized,
    reason: input.reason.trim(),
    refundMethod: input.refundMethod,
  });

  return runIdempotent(
    actor.tenantId,
    "invoice.return",
    operationKey,
    requestHash,
    async (tx) => {
      const invRows = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, invoiceId)))
        .limit(1)
        .for("update");
      const invoice = invRows[0];
      if (!invoice) throw new ApiError("NOT_FOUND", "Invoice not found");
      if (invoice.status !== "issued") throw new ApiError("DOCUMENT_ALREADY_ISSUED", "Only issued invoices can be returned");

      const noteDate = actor.businessDate;
      await openPeriodFor(tx, actor.tenantId, noteDate, actor.fiscalYearStartMonth);
      const fy = fiscalYearFor(noteDate, actor.fiscalYearStartMonth).label;

      const originalLines = await tx
        .select()
        .from(invoiceLines)
        .where(and(eq(invoiceLines.tenantId, actor.tenantId), eq(invoiceLines.invoiceId, invoiceId)))
        .orderBy(asc(invoiceLines.lineNo));
      const origById = new Map(originalLines.map((l) => [l.id, l]));

      const priorAgg = await tx.execute(sql`
        select invoice_line_id,
               coalesce(sum(quantity), 0)::text as qty,
               coalesce(sum(taxable_amount), 0)::text as taxable,
               coalesce(sum(tax_amount), 0)::text as tax,
               coalesce(sum(line_total), 0)::text as total,
               coalesce(sum(gross_amount), 0)::text as gross,
               coalesce(sum(discount_reversed), 0)::text as discount,
               coalesce(sum(case when restock then cost_total else 0 end), 0)::text as cost
        from credit_note_lines
        where tenant_id = ${actor.tenantId}
        group by invoice_line_id
      `);
      const prior = new Map(
        (priorAgg.rows as { invoice_line_id: string; qty: string; taxable: string; tax: string; total: string; gross: string; discount: string; cost: string }[]).map(
          (r) => [r.invoice_line_id, r],
        ),
      );

      // Aggregate requested quantities per invoice line.
      const requested = new Map<string, { qty: ReturnType<typeof D>; disposition: Disposition }>();
      for (const line of input.lines) {
        const existing = requested.get(line.invoiceLineId);
        if (existing && existing.disposition !== line.disposition) {
          throw new ApiError("VALIDATION_ERROR", "Use one stock disposition per invoice line");
        }
        requested.set(line.invoiceLineId, {
          qty: (existing?.qty ?? D(0)).plus(D(line.quantity)),
          disposition: line.disposition,
        });
      }

      interface ReturnPlan {
        orig: typeof originalLines[number];
        quantity: ReturnType<typeof D>;
        disposition: Disposition;
        restock: boolean;
        grossAmount: ReturnType<typeof D>;
        discountReversed: ReturnType<typeof D>;
        taxableAmount: ReturnType<typeof D>;
        taxAmount: ReturnType<typeof D>;
        cgst: ReturnType<typeof D>;
        sgst: ReturnType<typeof D>;
        igst: ReturnType<typeof D>;
        lineTotal: ReturnType<typeof D>;
        unitCost: ReturnType<typeof D>;
        costTotal: ReturnType<typeof D>;
      }
      const plans: ReturnPlan[] = [];
      for (const [invoiceLineId, req] of requested) {
        const orig = origById.get(invoiceLineId);
        if (!orig) throw new ApiError("VALIDATION_ERROR", "Return line does not belong to this invoice");
        const already = prior.get(invoiceLineId);
        const priorQty = D(already?.qty ?? "0");
        const remainingQty = D(orig.quantity).minus(priorQty);
        if (req.qty.gt(remainingQty) || remainingQty.lte(0)) {
          throw new ApiError("RETURN_LIMIT_EXCEEDED", `Only ${qtyText(remainingQty)} ${orig.unitCode} of ${orig.itemName} can be returned`, {
            invoiceLineId,
            sku: orig.sku,
            returnable: qtyText(remainingQty),
            requested: qtyText(req.qty),
          });
        }
        const fullRemaining = req.qty.eq(remainingQty);
        const origQty = D(orig.quantity);
        // Prorate each component: multiply before dividing so exact fractions (1500 × 1/3)
        // stay exact, round half-up at paise, and never exceed what remains on the line.
        const share = (amount: ReturnType<typeof D>, remaining: ReturnType<typeof D>): ReturnType<typeof D> => {
          if (remaining.lte(0)) return D(0);
          const value = r2(amount.times(req.qty).div(origQty));
          return value.gt(remaining) ? remaining : value;
        };
        const isTaxable = orig.taxTreatment === "taxable";
        const origTaxable = D(orig.taxableAmount);
        const origTax = D(orig.taxAmount);
        const origCost = D(orig.costTotal);
        const remainingTaxable = origTaxable.minus(D(already?.taxable ?? "0"));
        const remainingTax = origTax.minus(D(already?.tax ?? "0"));
        const remainingCost = origCost.minus(D(already?.cost ?? "0"));
        const remainingGross = D(orig.grossAmount).minus(D(already?.gross ?? "0"));
        const remainingDiscount = D(orig.allocatedDiscount).minus(D(already?.discount ?? "0"));

        const taxableAmount = fullRemaining ? remainingTaxable : share(origTaxable, remainingTaxable);
        const taxAmount = !isTaxable ? D(0) : fullRemaining ? remainingTax : share(origTax, remainingTax);
        const restock = req.disposition === "restock" && orig.trackStock;
        const unitCost = D(orig.unitCost);
        const costTotal = restock ? (fullRemaining ? remainingCost : share(origCost, remainingCost)) : D(0);

        let grossAmount: ReturnType<typeof D>;
        if (fullRemaining) {
          grossAmount = remainingGross;
        } else {
          const proportionalGross = r2(req.qty.times(D(orig.unitPrice)));
          grossAmount = proportionalGross.gt(remainingGross) ? remainingGross : proportionalGross;
        }
        const discountReversed = fullRemaining ? remainingDiscount : share(D(orig.allocatedDiscount), remainingDiscount);
        const lineTotal = taxableAmount.plus(taxAmount);

        let igst = D(0);
        let cgst = D(0);
        let sgst = D(0);
        if (taxAmount.gt(0)) {
          if (D(orig.igst).gt(0)) igst = taxAmount;
          else {
            cgst = r2(taxAmount.div(2));
            sgst = taxAmount.minus(cgst);
          }
        }

        plans.push({
          orig,
          quantity: req.qty,
          disposition: req.disposition,
          restock,
          grossAmount,
          discountReversed,
          taxableAmount,
          taxAmount,
          cgst,
          sgst,
          igst,
          lineTotal,
          unitCost,
          costTotal,
        });
      }

      const creditNoteTotal = plans.reduce((acc, p) => acc.plus(p.lineTotal), D(0));
      const taxableTotal = plans.reduce((acc, p) => acc.plus(p.taxableAmount), D(0));
      const taxTotal = plans.reduce((acc, p) => acc.plus(p.taxAmount), D(0));
      const grossTotal = plans.reduce((acc, p) => acc.plus(p.grossAmount), D(0));
      const discountTotal = plans.reduce((acc, p) => acc.plus(p.discountReversed), D(0));

      // How much of this credit offsets an open invoice balance vs. becomes customer credit / refund.
      const paidRes = await tx.execute(sql`
        select coalesce(sum(amount), 0)::text as paid
        from payment_allocations
        where tenant_id = ${actor.tenantId} and invoice_id = ${invoiceId}
      `);
      const paidOnInvoice = D((paidRes.rows as { paid: string }[])[0]?.paid ?? "0");
      const cnRes = await tx.execute(sql`
        select coalesce(sum(grand_total), 0)::text as total, coalesce(sum(refund_amount), 0)::text as refunded
        from credit_notes
        where tenant_id = ${actor.tenantId} and invoice_id = ${invoiceId}
      `);
      const priorCn = D((cnRes.rows as { total: string; refunded: string }[])[0]?.total ?? "0");
      const priorRefunds = D((cnRes.rows as { total: string; refunded: string }[])[0]?.refunded ?? "0");
      const outstandingBefore = D(invoice.grandTotal).minus(paidOnInvoice).minus(priorCn);
      const positiveOutstanding = outstandingBefore.gt(0) ? outstandingBefore : D(0);
      const appliedToInvoice = creditNoteTotal.lt(positiveOutstanding) ? creditNoteTotal : positiveOutstanding;
      const remainingCredit = creditNoteTotal.minus(appliedToInvoice);
      if (input.refundMethod === "none" && remainingCredit.gt(0) && !invoice.customerId) {
        throw new ApiError(
          "VALIDATION_ERROR",
          "Walk-in returns must be refunded in cash or bank; there is no customer account to credit",
        );
      }
      let refundAmount = D(0);
      if (input.refundMethod !== "none") {
        const refundableCap = paidOnInvoice.minus(priorRefunds);
        refundAmount = remainingCredit.lt(refundableCap) ? remainingCredit : refundableCap.gt(0) ? refundableCap : D(0);
        if (refundAmount.lte(0)) {
          throw new ApiError("VALIDATION_ERROR", "Nothing is refundable on this invoice; credit the customer account instead");
        }
      }

      // Refund needs the drawer when it is cash.
      let refundShiftId: string | null = null;
      if (refundAmount.gt(0) && input.refundMethod === "cash") {
        const shiftRows = await tx
          .select({ id: shifts.id })
          .from(shifts)
          .where(and(eq(shifts.tenantId, actor.tenantId), eq(shifts.branchId, invoice.branchId), eq(shifts.status, "open")))
          .orderBy(asc(shifts.openedAt))
          .limit(1)
          .for("update");
        if (!shiftRows[0]) throw new ApiError("SHIFT_REQUIRED", "Open a shift in this branch before a cash refund");
        refundShiftId = shiftRows[0].id;
      }

      const cnId = randomUUID();
      const cnNumber = await nextDocumentNumber(tx, {
        tenantId: actor.tenantId,
        docType: "credit_note",
        series: "CN",
        fiscalYear: fy,
      });
      const refundPaymentId = refundAmount.gt(0) ? randomUUID() : null;
      const cnLineIds = plans.map(() => randomUUID());

      // Restock first: the credit note is issued with the actual restock value and is
      // never updated afterwards (posted documents are immutable).
      let cogsReversed = D(0);
      const restockCosts = new Map<number, ReturnType<typeof D>>();
      for (let i = 0; i < plans.length; i += 1) {
        const plan = plans[i];
        if (!plan.restock) continue;
        const received = await receiveStock(tx, {
          tenantId: actor.tenantId,
          branchId: invoice.branchId,
          variantId: plan.orig.variantId,
          quantity: plan.quantity.toString(),
          unitCost: plan.orig.unitCost,
          movementType: "sale_return",
          sourceType: "credit_note",
          sourceId: cnId,
          sourceLineId: cnLineIds[i],
          effectKey: `credit_note:${cnId}:line:${cnLineIds[i]}`,
          reference: cnNumber,
          createdBy: actor.userId,
        });
        restockCosts.set(i, D(received.value));
        cogsReversed = cogsReversed.plus(received.value);
      }

      if (refundPaymentId && refundAmount.gt(0)) {
        // The credit note references this payment, so the payment row must exist first.
        const method = input.refundMethod === "cash" ? "cash" : "bank";
        await tx.insert(payments).values({
          id: refundPaymentId,
          tenantId: actor.tenantId,
          branchId: invoice.branchId,
          shiftId: refundShiftId,
          type: "refund",
          direction: "out",
          method,
          amount: dbM(refundAmount),
          currency: invoice.currency,
          status: "confirmed",
          confirmationSource: "manual",
          reference: cnNumber,
          customerId: invoice.customerId,
          recordedBy: actor.userId,
          note: `Refund against credit note ${cnNumber} (manually recorded)`,
        });
      }

      await tx.insert(creditNotes).values({
        id: cnId,
        tenantId: actor.tenantId,
        branchId: invoice.branchId,
        invoiceId,
        number: cnNumber,
        noteDate,
        fiscalYear: fy,
        reason: input.reason.trim(),
        subtotal: dbM(grossTotal),
        taxableTotal: dbM(taxableTotal),
        taxTotal: dbM(taxTotal),
        grandTotal: dbM(creditNoteTotal),
        cogsReversed: dbM(cogsReversed),
        refundAmount: dbM(refundAmount),
        refundMethod: input.refundMethod,
        refundPaymentId,
        issuedBy: actor.userId,
      });

      const responseLines: { sku: string; quantity: string; disposition: string; lineTotal: string }[] = [];
      for (let i = 0; i < plans.length; i += 1) {
        const plan = plans[i];
        const costReturned = restockCosts.get(i) ?? D(0);
        await tx.insert(creditNoteLines).values({
          id: cnLineIds[i],
          tenantId: actor.tenantId,
          creditNoteId: cnId,
          invoiceLineId: plan.orig.id,
          variantId: plan.orig.variantId,
          itemName: plan.orig.itemName,
          sku: plan.orig.sku,
          hsnSac: plan.orig.hsnSac,
          unitCode: plan.orig.unitCode,
          quantity: dbQ(plan.quantity),
          unitPrice: dbM(plan.orig.unitPrice),
          grossAmount: dbM(plan.grossAmount),
          discountReversed: dbM(plan.discountReversed),
          taxableAmount: dbM(plan.taxableAmount),
          taxTreatment: plan.orig.taxTreatment,
          taxName: plan.orig.taxName,
          taxRate: plan.orig.taxRate,
          cgst: dbM(plan.cgst),
          sgst: dbM(plan.sgst),
          igst: dbM(plan.igst),
          taxAmount: dbM(plan.taxAmount),
          lineTotal: dbM(plan.lineTotal),
          unitCost: dbM(plan.unitCost),
          costTotal: dbM(plan.restock ? costReturned : 0),
          disposition: plan.disposition,
          restock: plan.restock,
          createdAt: new Date(),
        });
        responseLines.push({
          sku: plan.orig.sku,
          quantity: qtyText(plan.quantity),
          disposition: plan.disposition,
          lineTotal: plan.lineTotal.toFixed(2),
        });
      }

      // Credit note journal: reverse revenue + output tax, bring restocked inventory back.
      const cnLines: { accountSys: string; debit?: string; credit?: string; customerId?: string | null; description?: string }[] = [
        { accountSys: "sales_returns", debit: taxableTotal.toFixed(2), description: `Return ${cnNumber}` },
      ];
      if (taxTotal.gt(0)) cnLines.push({ accountSys: "output_tax", debit: taxTotal.toFixed(2), description: `GST reversed ${cnNumber}` });
      if (cogsReversed.gt(0)) {
        cnLines.push({ accountSys: "inventory", debit: cogsReversed.toFixed(2), description: `Restocked ${cnNumber}` });
        cnLines.push({ accountSys: "cogs", credit: cogsReversed.toFixed(2), description: `COGS reversed ${cnNumber}` });
      }
      cnLines.push({
        accountSys: "ar",
        credit: creditNoteTotal.toFixed(2),
        customerId: invoice.customerId,
        description: `Credit note ${cnNumber} against ${invoice.number}`,
      });
      await postJournal(tx, {
        tenantId: actor.tenantId,
        branchId: invoice.branchId,
        entryDate: noteDate,
        sourceType: "credit_note",
        sourceId: cnId,
        effectKey: `credit_note:${cnId}`,
        memo: `Credit note ${cnNumber} against invoice ${invoice.number}`,
        createdBy: actor.userId,
        fiscalStartMonth: actor.fiscalYearStartMonth,
        lines: cnLines,
      });

      if (refundPaymentId && refundAmount.gt(0)) {
        const method = input.refundMethod === "cash" ? "cash" : "bank";
        await postJournal(tx, {
          tenantId: actor.tenantId,
          branchId: invoice.branchId,
          entryDate: noteDate,
          sourceType: "refund",
          sourceId: refundPaymentId,
          effectKey: `payment:${refundPaymentId}`,
          memo: `Refund against ${cnNumber}`,
          createdBy: actor.userId,
          fiscalStartMonth: actor.fiscalYearStartMonth,
          lines: [
            { accountSys: "ar", debit: refundAmount.toFixed(2), customerId: invoice.customerId, description: `Refund applied to customer account ${cnNumber}` },
            { accountSys: method === "cash" ? "cash" : "bank", credit: refundAmount.toFixed(2), description: `Refund paid ${cnNumber}` },
          ],
        });
        await enqueueOutbox(tx, {
          tenantId: actor.tenantId,
          eventType: "refund.confirmed",
          payload: { paymentId: refundPaymentId, creditNoteId: cnId, invoiceId, amount: refundAmount.toFixed(2), method, currency: invoice.currency },
        });
      }

      await writeAudit(tx, {
        tenantId: actor.tenantId,
        branchId: invoice.branchId,
        actorUserId: actor.userId,
        actorName: actor.userName,
        action: "return.credited",
        entityType: "credit_note",
        entityId: cnId,
        summary: `Credit note ${cnNumber} for ${money2(creditNoteTotal)} against ${invoice.number}: ${input.reason.trim()}`,
        metadata: {
          creditNoteId: cnId,
          number: cnNumber,
          invoiceId,
          invoiceNumber: invoice.number,
          grandTotal: creditNoteTotal.toFixed(2),
          refundAmount: refundAmount.toFixed(2),
          refundMethod: input.refundMethod,
          restockedCost: cogsReversed.toFixed(2),
          lines: responseLines,
          operationId: operationKey,
        },
      });
      await enqueueOutbox(tx, {
        tenantId: actor.tenantId,
        eventType: "document.credit_issued",
        payload: { creditNoteId: cnId, invoiceId, number: cnNumber, grandTotal: creditNoteTotal.toFixed(2), currency: invoice.currency },
      });

      const invoiceBalanceAfter = outstandingBefore.minus(creditNoteTotal);
      return {
        creditNoteId: cnId,
        creditNoteNumber: cnNumber,
        invoiceId,
        taxableTotal: taxableTotal.toFixed(2),
        taxTotal: taxTotal.toFixed(2),
        grandTotal: creditNoteTotal.toFixed(2),
        appliedToInvoice: appliedToInvoice.toFixed(2),
        refundAmount: refundAmount.toFixed(2),
        refundMethod: input.refundMethod,
        customerCreditRemaining: invoiceBalanceAfter.lt(0) ? invoiceBalanceAfter.abs().toFixed(2) : "0.00",
        invoiceBalanceAfter: invoiceBalanceAfter.gt(0) ? invoiceBalanceAfter.toFixed(2) : "0.00",
        cogsReversed: cogsReversed.toFixed(2),
        lines: responseLines,
      };
    },
  );
}

/* ------------------------------------------------------------------- shifts */

export async function openShift(
  actor: Actor,
  input: { registerId: string; openingFloat: string },
): Promise<{ shiftId: string; registerName: string }> {
  requirePermission(actor, "sales.finalize");
  requireModule(actor, "pos");
  requireUuid(input.registerId, "registerId");
  if (!UNSIGNED.test(String(input.openingFloat))) throw new ApiError("VALIDATION_ERROR", "Opening float must be a number");
  const openingFloat = r2(input.openingFloat);
  if (openingFloat.lt(0) || openingFloat.gt(10_000_000)) throw new ApiError("VALIDATION_ERROR", "Opening float is out of range");
  return db.transaction(async (tx) => {
    const regRows = await tx
      .select()
      .from(registers)
      .where(
        and(
          eq(registers.tenantId, actor.tenantId),
          eq(registers.id, input.registerId),
          eq(registers.branchId, actor.branchId),
          eq(registers.isActive, true),
        ),
      )
      .limit(1);
    if (!regRows[0]) throw new ApiError("BRANCH_FORBIDDEN", "Register is not active in your branch");
    const existing = await tx
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.tenantId, actor.tenantId), eq(shifts.registerId, input.registerId), eq(shifts.status, "open")))
      .limit(1);
    if (existing[0]) throw new ApiError("VALIDATION_ERROR", "A shift is already open on this register");
    const inserted = await tx
      .insert(shifts)
      .values({
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        registerId: input.registerId,
        openedBy: actor.userId,
        openingFloat: dbM(openingFloat),
      })
      .returning({ id: shifts.id });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "shift.opened",
      entityType: "shift",
      entityId: inserted[0].id,
      summary: `Shift opened on ${regRows[0].name} with float ${money2(openingFloat)}`,
      metadata: { registerId: input.registerId, openingFloat: openingFloat.toFixed(2) },
    });
    return { shiftId: inserted[0].id, registerName: regRows[0].name };
  });
}

export async function closeShift(
  actor: Actor,
  input: { shiftId: string; countedCash: string; notes?: string | null },
): Promise<{
  shiftId: string;
  expectedCash: string;
  countedCash: string;
  difference: string;
  byMethod: { method: string; inflow: string; outflow: string }[];
}> {
  requirePermission(actor, "sales.finalize");
  requireUuid(input.shiftId, "shiftId");
  if (!UNSIGNED.test(String(input.countedCash))) throw new ApiError("VALIDATION_ERROR", "Counted cash must be a number");
  const counted = r2(input.countedCash);
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(shifts)
      .where(and(eq(shifts.tenantId, actor.tenantId), eq(shifts.id, input.shiftId)))
      .limit(1)
      .for("update");
    const shift = rows[0];
    if (!shift) throw new ApiError("NOT_FOUND", "Shift not found");
    if (shift.status !== "open") throw new ApiError("SHIFT_CLOSED", "Shift is already closed");
    if (shift.branchId !== actor.branchId) throw new ApiError("BRANCH_FORBIDDEN", "Switch to the shift's branch");
    const agg = await tx.execute(sql`
      select method,
             coalesce(sum(case when direction = 'in' then amount else 0 end), 0)::text as inflow,
             coalesce(sum(case when direction = 'out' then amount else 0 end), 0)::text as outflow
      from payments
      where tenant_id = ${actor.tenantId} and shift_id = ${input.shiftId} and status = 'confirmed'
      group by method
      order by method
    `);
    const byMethod = (agg.rows as { method: string; inflow: string; outflow: string }[]).map((r) => ({
      method: r.method,
      inflow: D(r.inflow).toFixed(2),
      outflow: D(r.outflow).toFixed(2),
    }));
    const cashRow = byMethod.find((m) => m.method === "cash");
    const cashIn = D(cashRow?.inflow ?? "0");
    const cashOut = D(cashRow?.outflow ?? "0");
    const expected = D(shift.openingFloat).plus(cashIn).minus(cashOut);
    const difference = counted.minus(expected);
    await tx
      .update(shifts)
      .set({
        status: "closed",
        closedAt: new Date(),
        closedBy: actor.userId,
        countedCash: dbM(counted),
        expectedCash: dbM(expected),
        difference: dbM(difference),
        notes: input.notes?.trim() || null,
      })
      .where(and(eq(shifts.tenantId, actor.tenantId), eq(shifts.id, input.shiftId)));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: shift.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "shift.closed",
      entityType: "shift",
      entityId: shift.id,
      summary: `Shift closed: expected ${money2(expected)} cash, counted ${money2(counted)}, difference ${money2(difference)}`,
      metadata: {
        openingFloat: shift.openingFloat,
        cashIn: cashIn.toFixed(2),
        cashOut: cashOut.toFixed(2),
        expectedCash: expected.toFixed(2),
        countedCash: counted.toFixed(2),
        difference: difference.toFixed(2),
        byMethod,
      },
    });
    return {
      shiftId: shift.id,
      expectedCash: expected.toFixed(2),
      countedCash: counted.toFixed(2),
      difference: difference.toFixed(2),
      byMethod,
    };
  });
}

/* --------------------------------------------------------------- held carts */

export async function holdCart(
  actor: Actor,
  input: { registerId?: string | null; customerId?: string | null; label?: string | null; payload: unknown },
): Promise<{ id: string }> {
  requirePermission(actor, "sales.quote");
  if (input.registerId) requireUuid(input.registerId, "registerId");
  if (input.customerId) requireUuid(input.customerId, "customerId");
  const serialized = JSON.stringify(input.payload ?? {});
  if (serialized.length > 16_000) throw new ApiError("VALIDATION_ERROR", "Held cart is too large");
  return db.transaction(async (tx) => {
    const countRes = await tx.execute(sql`
      select count(*)::int as held from held_carts
      where tenant_id = ${actor.tenantId} and created_by = ${actor.userId} and status = 'held' and expires_at > now()
    `);
    const held = (countRes.rows as { held: number }[])[0]?.held ?? 0;
    if (held >= 25) throw new ApiError("LIMIT_REACHED", "Too many held carts. Resume or discard one first.");
    const label = (input.label?.trim() || `Held ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: actor.timezone })}`).slice(0, 60);
    const inserted = await tx
      .insert(heldCarts)
      .values({
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        registerId: input.registerId ?? null,
        createdBy: actor.userId,
        label,
        customerId: input.customerId ?? null,
        payload: input.payload as object,
        expiresAt: new Date(Date.now() + 8 * 3600 * 1000),
      })
      .returning({ id: heldCarts.id });
    return { id: inserted[0].id };
  });
}

export async function listHeldCarts(actor: Actor) {
  const res = await db.execute(sql`
    select id, label, payload, created_at, expires_at, register_id
    from held_carts
    where tenant_id = ${actor.tenantId} and branch_id = ${actor.branchId} and status = 'held' and expires_at > now()
    order by created_at desc
    limit 25
  `);
  return (res.rows as {
    id: string;
    label: string;
    payload: unknown;
    created_at: Date | string;
    expires_at: Date | string;
    register_id: string | null;
  }[]).map((r) => ({
    id: r.id,
    label: r.label,
    payload: r.payload,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
  }));
}

export async function resumeHeldCart(actor: Actor, id: string): Promise<{ payload: unknown }> {
  requirePermission(actor, "sales.quote");
  requireUuid(id, "cartId");
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(heldCarts)
      .where(
        and(
          eq(heldCarts.tenantId, actor.tenantId),
          eq(heldCarts.id, id),
          eq(heldCarts.createdBy, actor.userId),
          eq(heldCarts.status, "held"),
        ),
      )
      .limit(1)
      .for("update");
    const cart = rows[0];
    if (!cart || cart.expiresAt.getTime() < Date.now()) {
      throw new ApiError("NOT_FOUND", "Held cart not found or expired");
    }
    await tx
      .update(heldCarts)
      .set({ status: "resumed" })
      .where(and(eq(heldCarts.tenantId, actor.tenantId), eq(heldCarts.id, id)));
    return { payload: cart.payload };
  });
}

export async function discardHeldCart(actor: Actor, id: string): Promise<void> {
  requirePermission(actor, "sales.quote");
  requireUuid(id, "cartId");
  const updated = await db
    .update(heldCarts)
    .set({ status: "abandoned" })
    .where(
      and(
        eq(heldCarts.tenantId, actor.tenantId),
        eq(heldCarts.id, id),
        eq(heldCarts.createdBy, actor.userId),
        eq(heldCarts.status, "held"),
      ),
    )
    .returning({ id: heldCarts.id });
  if (!updated[0]) throw new ApiError("NOT_FOUND", "Held cart not found");
}

/** Utility for docs/tests: list open shifts for a branch. */
export async function openShiftForBranch(actor: Actor) {
  const rows = await db
    .select({ id: shifts.id, registerId: shifts.registerId, openedAt: shifts.openedAt, openingFloat: shifts.openingFloat })
    .from(shifts)
    .where(and(eq(shifts.tenantId, actor.tenantId), eq(shifts.branchId, actor.branchId), eq(shifts.status, "open")))
    .orderBy(asc(shifts.openedAt))
    .limit(1);
  return rows[0] ?? null;
}

export { todayInTz };
