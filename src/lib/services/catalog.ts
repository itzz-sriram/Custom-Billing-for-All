import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, customers, items, stockBalances, suppliers, taxClasses, variants } from "@/db/schema";
import { ApiError } from "@/lib/errors";
import { can, type Actor } from "@/lib/actor";
import { requirePermission, requireModule } from "@/lib/guards";
import { D, dbM, dbQ } from "@/lib/money";
import { UNIT_CODES } from "@/lib/units";
import { STATE_CODES, validateGstin } from "@/lib/india";
import { postJournal, writeAudit } from "@/lib/services/core";
import { receiveStock } from "@/lib/services/stock";
import type { PriceableLine } from "@/lib/pricing";
import type { Tx } from "@/lib/services/core";

export interface RequestLineInput {
  variantId: string;
  quantity: string;
  clientLineId?: string;
}

const UNSIGNED = /^\d+(\.\d+)?$/;
const SKU_RE = /^[A-Z0-9][A-Z0-9._/-]{0,38}$/;
const BARCODE_RE = /^[A-Za-z0-9._-]{3,48}$/;

export function normalizeSku(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Resolve requested lines against tenant-scoped catalogue data and current branch costs.
 * Unknown / archived / cross-tenant variants are rejected with a validation error.
 */
export async function loadPriceableLines(
  c: Tx,
  p: { tenantId: string; branchId: string; lines: RequestLineInput[] },
): Promise<PriceableLine[]> {
  if (!Array.isArray(p.lines) || p.lines.length === 0) {
    throw new ApiError("VALIDATION_ERROR", "Add at least one item");
  }
  if (p.lines.length > 200) throw new ApiError("VALIDATION_ERROR", "A bill can carry at most 200 lines");
  for (const line of p.lines) {
    if (!line.variantId) throw new ApiError("VALIDATION_ERROR", "Each line needs a variantId");
    if (!UNSIGNED.test(String(line.quantity)) || D(line.quantity).lte(0)) {
      throw new ApiError("VALIDATION_ERROR", "Each line needs a quantity greater than zero");
    }
  }
  const ids = Array.from(new Set(p.lines.map((l) => l.variantId)));
  const rows = await c
    .select({
      variant: variants,
      item: items,
      tax: taxClasses,
      balance: stockBalances,
    })
    .from(variants)
    .innerJoin(items, and(eq(items.id, variants.itemId), eq(items.tenantId, p.tenantId)))
    .innerJoin(taxClasses, and(eq(taxClasses.id, items.taxClassId), eq(taxClasses.tenantId, p.tenantId)))
    .leftJoin(
      stockBalances,
      and(
        eq(stockBalances.variantId, variants.id),
        eq(stockBalances.tenantId, p.tenantId),
        eq(stockBalances.branchId, p.branchId),
      ),
    )
    .where(and(eq(variants.tenantId, p.tenantId), inArray(variants.id, ids)));
  const byId = new Map(rows.map((r) => [r.variant.id, r]));

  return p.lines.map((line, index) => {
    const row = byId.get(line.variantId);
    if (!row) {
      throw new ApiError("VALIDATION_ERROR", "One of the items is not available for this business", {
        variantId: line.variantId,
      });
    }
    if (row.variant.status !== "active" || row.item.status !== "active") {
      throw new ApiError("VALIDATION_ERROR", `'${row.item.name}' is archived and cannot be billed`, {
        sku: row.variant.sku,
      });
    }
    const tracked = row.item.type === "product" && row.item.trackStock;
    const avgCost = row.balance ? D(row.balance.avgCost) : D(0);
    const unitCost = tracked && avgCost.gt(0) ? avgCost : D(row.variant.purchaseCost);
    const taxKind = row.tax.kind === "gst" || row.tax.kind === "exempt" || row.tax.kind === "nil" ? row.tax.kind : "non_gst";
    return {
      clientLineId: line.clientLineId ?? `line-${index + 1}`,
      variantId: row.variant.id,
      itemName: row.item.name,
      sku: row.variant.sku,
      hsnSac: row.tax.hsnSac,
      unitCode: row.item.unitCode,
      unitFractional: isFractional(row.item.unitCode),
      quantity: D(line.quantity).toString(),
      unitPrice: D(row.variant.salePrice).toString(),
      taxClassId: row.tax.id,
      taxName: row.tax.name,
      taxKind,
      taxRate: D(row.tax.rate).toString(),
      trackStock: tracked,
      unitCost: unitCost.toString(),
      costKnown: tracked || unitCost.gt(0),
      itemType: row.item.type === "service" ? "service" : "product",
    } satisfies PriceableLine;
  });
}

function isFractional(unitCode: string): boolean {
  return ["KG", "LTR", "MTR", "HRS"].includes(unitCode);
}

/* ------------------------------------------------------------------- catalogue */

export interface CreateItemInput {
  type: "product" | "service";
  name: string;
  categoryName?: string | null;
  unitCode: string;
  sku: string;
  barcode?: string | null;
  salePrice: string;
  purchaseCost?: string | null;
  taxClassId: string;
  trackStock?: boolean;
  description?: string | null;
  reorderLevel?: string | null;
  openingStockQty?: string | null;
  openingStockCost?: string | null;
}

async function getOrCreateCategory(c: Tx, tenantId: string, name: string): Promise<string> {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new ApiError("VALIDATION_ERROR", "Category name is empty");
  await c.insert(categories).values({ tenantId, name: clean }).onConflictDoNothing();
  const rows = await c
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.tenantId, tenantId), eq(categories.name, clean)))
    .limit(1);
  if (!rows[0]) throw new ApiError("INTERNAL_ERROR", "Could not resolve category");
  return rows[0].id;
}

export async function createItem(
  actor: Actor,
  input: CreateItemInput,
): Promise<{ itemId: string; variantId: string; sku: string; openingValue: string | null }> {
  requirePermission(actor, "catalog.write");
  const name = input.name.trim();
  if (name.length < 2 || name.length > 120) throw new ApiError("VALIDATION_ERROR", "Item name must be 2-120 characters");
  const type = input.type === "service" ? "service" : "product";
  const unitCode = input.unitCode?.toUpperCase();
  if (!unitCode || !UNIT_CODES.has(unitCode)) throw new ApiError("VALIDATION_ERROR", "Choose a valid unit");
  const trackStock = type === "product" ? input.trackStock !== false : false;
  const sku = normalizeSku(input.sku);
  if (!SKU_RE.test(sku)) throw new ApiError("VALIDATION_ERROR", "SKU must be 1-39 chars: A-Z, 0-9, . _ - /");
  const barcode = input.barcode?.trim() || null;
  if (barcode && !BARCODE_RE.test(barcode)) throw new ApiError("VALIDATION_ERROR", "Barcode must be 3-48 chars without spaces");

  if (!UNSIGNED.test(String(input.salePrice))) throw new ApiError("VALIDATION_ERROR", "Selling price must be a number");
  const salePrice = D(input.salePrice);
  if (salePrice.gt(1_000_000_000)) throw new ApiError("VALIDATION_ERROR", "Selling price is too large");
  const purchaseCost = input.purchaseCost ? D(input.purchaseCost) : D(0);
  if (purchaseCost.lt(0) || purchaseCost.gt(1_000_000_000)) throw new ApiError("VALIDATION_ERROR", "Cost price is out of range");
  if (purchaseCost.gt(0) && !can(actor, "catalog.cost.read")) {
    throw new ApiError("FORBIDDEN", "Cost requires catalog.cost.read", { permission: "catalog.cost.read" });
  }
  const reorderLevel = input.reorderLevel ? D(input.reorderLevel) : D(0);
  if (reorderLevel.lt(0)) throw new ApiError("VALIDATION_ERROR", "Reorder level cannot be negative");

  const openingQty = input.openingStockQty ? D(input.openingStockQty) : D(0);
  if (openingQty.lt(0) || !UNSIGNED.test(String(input.openingStockQty ?? "0"))) {
    throw new ApiError("VALIDATION_ERROR", "Opening stock quantity must be zero or a positive number");
  }
  const wantsOpening = openingQty.gt(0);
  let openingCost = D(0);
  if (wantsOpening) {
    if (type !== "product" || !trackStock) {
      throw new ApiError("VALIDATION_ERROR", "Opening stock applies only to stock-tracked products");
    }
    requirePermission(actor, "inventory.adjust");
    requireModule(actor, "inventory");
    openingCost = input.openingStockCost ? D(input.openingStockCost) : purchaseCost;
    if (openingCost.lt(0)) throw new ApiError("VALIDATION_ERROR", "Opening stock cost cannot be negative");
    if (openingCost.gt(0) && !can(actor, "catalog.cost.read")) {
      throw new ApiError("FORBIDDEN", "Opening stock cost requires catalog.cost.read", { permission: "catalog.cost.read" });
    }
  }

  return db.transaction(async (tx) => {
    const tax = await tx
      .select({ id: taxClasses.id, kind: taxClasses.kind })
      .from(taxClasses)
      .where(
        and(
          eq(taxClasses.tenantId, actor.tenantId),
          eq(taxClasses.id, input.taxClassId),
          eq(taxClasses.status, "active"),
        ),
      )
      .limit(1);
    if (!tax[0]) throw new ApiError("VALIDATION_ERROR", "Choose an active tax class");

    const existingSku = await tx
      .select({ id: variants.id })
      .from(variants)
      .where(and(eq(variants.tenantId, actor.tenantId), eq(variants.sku, sku)))
      .limit(1);
    if (existingSku[0]) throw new ApiError("VALIDATION_ERROR", `SKU '${sku}' already exists`, { sku });
    if (barcode) {
      const existingBarcode = await tx
        .select({ id: variants.id })
        .from(variants)
        .where(and(eq(variants.tenantId, actor.tenantId), eq(variants.barcode, barcode)))
        .limit(1);
      if (existingBarcode[0]) throw new ApiError("VALIDATION_ERROR", "Barcode is already assigned to another item", { barcode });
    }

    const categoryId = await getOrCreateCategory(tx, actor.tenantId, input.categoryName?.trim() || "General");
    const itemId = randomUUID();
    const variantId = randomUUID();
    await tx.insert(items).values({
      id: itemId,
      tenantId: actor.tenantId,
      name,
      type,
      categoryId,
      taxClassId: tax[0].id,
      unitCode,
      trackStock,
      description: input.description?.trim() || null,
      createdBy: actor.userId,
    });
    await tx.insert(variants).values({
      id: variantId,
      tenantId: actor.tenantId,
      itemId,
      name: "Default",
      sku,
      barcode,
      salePrice: dbM(salePrice),
      purchaseCost: dbM(purchaseCost),
      reorderLevel: dbQ(reorderLevel),
      isDefault: true,
    });

    let openingValue: string | null = null;
    if (wantsOpening) {
      const received = await receiveStock(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        variantId,
        quantity: openingQty.toString(),
        unitCost: openingCost.toString(),
        movementType: "opening",
        sourceType: "item",
        sourceId: itemId,
        sourceLineId: variantId,
        effectKey: `opening:${variantId}`,
        reference: `Opening stock ${sku}`,
        createdBy: actor.userId,
      });
      openingValue = received.value;
      const posted = await postJournal(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        entryDate: actor.businessDate,
        sourceType: "opening_stock",
        sourceId: variantId,
        effectKey: `opening_stock:${variantId}`,
        memo: `Opening stock for ${name} (${sku})`,
        createdBy: actor.userId,
        fiscalStartMonth: actor.fiscalYearStartMonth,
        lines: [
          { accountSys: "inventory", debit: received.value, description: `Opening stock ${sku}` },
          { accountSys: "opening_equity", credit: received.value, description: `Opening stock ${sku}` },
        ],
      });
      if (!posted.created && received.value !== "0.00") {
        throw new ApiError("INTERNAL_ERROR", "Opening stock journal was not posted");
      }
    }

    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "catalog.item.created",
      entityType: "variant",
      entityId: variantId,
      summary: `Item '${name}' (${sku}) created`,
      metadata: { type, trackStock, unitCode, openingQty: openingQty.toString(), openingValue },
    });
    return { itemId, variantId, sku, openingValue };
  });
}

export async function updateVariant(
  actor: Actor,
  variantId: string,
  input: {
    salePrice?: string;
    purchaseCost?: string;
    reorderLevel?: string;
    barcode?: string | null;
    status?: "active" | "archived";
  },
): Promise<void> {
  requirePermission(actor, "catalog.write");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(variants)
      .where(and(eq(variants.tenantId, actor.tenantId), eq(variants.id, variantId)))
      .limit(1)
      .for("update");
    const variant = rows[0];
    if (!variant) throw new ApiError("NOT_FOUND", "Item not found");

    const changes: string[] = [];
    const next: Partial<typeof variants.$inferInsert> = {};
    if (input.salePrice !== undefined) {
      if (!UNSIGNED.test(String(input.salePrice)) || D(input.salePrice).gt(1_000_000_000)) {
        throw new ApiError("VALIDATION_ERROR", "Selling price is invalid");
      }
      if (D(input.salePrice).toString() !== D(variant.salePrice).toString()) {
        next.salePrice = dbM(input.salePrice);
        changes.push("salePrice");
      }
    }
    if (input.purchaseCost !== undefined) {
      if (!can(actor, "catalog.cost.read")) {
        throw new ApiError("FORBIDDEN", "Cost requires catalog.cost.read", { permission: "catalog.cost.read" });
      }
      if (!UNSIGNED.test(String(input.purchaseCost)) || D(input.purchaseCost).gt(1_000_000_000)) {
        throw new ApiError("VALIDATION_ERROR", "Cost price is invalid");
      }
      if (D(input.purchaseCost).toString() !== D(variant.purchaseCost).toString()) {
        next.purchaseCost = dbM(input.purchaseCost);
        changes.push("purchaseCost");
      }
    }
    if (input.reorderLevel !== undefined) {
      if (!UNSIGNED.test(String(input.reorderLevel))) throw new ApiError("VALIDATION_ERROR", "Reorder level is invalid");
      next.reorderLevel = dbQ(input.reorderLevel);
      changes.push("reorderLevel");
    }
    if (input.barcode !== undefined) {
      const barcode = input.barcode?.trim() || null;
      if (barcode && !BARCODE_RE.test(barcode)) throw new ApiError("VALIDATION_ERROR", "Barcode format is invalid");
      if (barcode) {
        const clash = await tx
          .select({ id: variants.id })
          .from(variants)
          .where(
            and(
              eq(variants.tenantId, actor.tenantId),
              eq(variants.barcode, barcode),
              ne(variants.id, variantId),
            ),
          )
          .limit(1);
        if (clash[0]) throw new ApiError("VALIDATION_ERROR", "Barcode is already assigned to another item");
      }
      next.barcode = barcode;
      changes.push("barcode");
    }
    if (input.status && input.status !== variant.status) {
      next.status = input.status;
      changes.push("status");
    }
    if (Object.keys(next).length === 0) return;
    await tx
      .update(variants)
      .set({ ...next, updatedAt: new Date() })
      .where(and(eq(variants.tenantId, actor.tenantId), eq(variants.id, variantId)));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "catalog.variant.updated",
      entityType: "variant",
      entityId: variantId,
      summary: `Item ${variant.sku} updated: ${changes.join(", ")}`,
      metadata: { changed: changes, sku: variant.sku },
    });
  });
}

export async function archiveItem(actor: Actor, itemId: string): Promise<void> {
  requirePermission(actor, "catalog.archive");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: items.id, name: items.name })
      .from(items)
      .where(and(eq(items.tenantId, actor.tenantId), eq(items.id, itemId)))
      .limit(1)
      .for("update");
    if (!rows[0]) throw new ApiError("NOT_FOUND", "Item not found");
    await tx
      .update(items)
      .set({ status: "archived", updatedAt: new Date() })
      .where(and(eq(items.tenantId, actor.tenantId), eq(items.id, itemId)));
    await tx
      .update(variants)
      .set({ status: "archived", updatedAt: new Date() })
      .where(and(eq(variants.tenantId, actor.tenantId), eq(variants.itemId, itemId)));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "catalog.item.archived",
      entityType: "item",
      entityId: itemId,
      summary: `Item '${rows[0].name}' archived (history retained)`,
    });
  });
}

/* ---------------------------------------------------------------------- parties */

function checkPartyTax(input: { gstin?: string | null; stateCode?: string | null }): {
  gstin: string | null;
  stateCode: string | null;
} {
  let gstin: string | null = null;
  let stateCode = input.stateCode?.trim() || null;
  if (input.gstin && input.gstin.trim()) {
    const check = validateGstin(input.gstin);
    if (!check.ok) throw new ApiError("GSTIN_INVALID", check.reason, { field: "gstin" });
    gstin = check.gstin;
    if (stateCode && stateCode !== check.stateCode) {
      throw new ApiError("GSTIN_INVALID", "State code does not match the GSTIN", { field: "stateCode" });
    }
    stateCode = check.stateCode;
  }
  if (stateCode && !STATE_CODES.has(stateCode)) {
    throw new ApiError("VALIDATION_ERROR", "Choose a valid state code or leave it blank", { field: "stateCode" });
  }
  return { gstin, stateCode };
}

export interface CustomerInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  billingAddress?: string | null;
  creditLimit?: string | null;
  creditDays?: number | null;
}

export async function createCustomer(actor: Actor, input: CustomerInput): Promise<{ id: string; name: string }> {
  requirePermission(actor, "customers.write");
  const name = input.name.trim();
  if (name.length < 2) throw new ApiError("VALIDATION_ERROR", "Customer name is too short");
  const tax = checkPartyTax(input);
  const creditLimit = input.creditLimit ? D(input.creditLimit) : D(0);
  if (creditLimit.lt(0) || creditLimit.gt(1_000_000_000_000)) throw new ApiError("VALIDATION_ERROR", "Credit limit is invalid");
  if (creditLimit.gt(0) && !can(actor, "sales.credit.approve")) {
    throw new ApiError("FORBIDDEN", "Setting a credit limit requires sales.credit.approve", {
      permission: "sales.credit.approve",
    });
  }
  const creditDays = input.creditDays ?? 0;
  if (!Number.isInteger(creditDays) || creditDays < 0 || creditDays > 365) {
    throw new ApiError("VALIDATION_ERROR", "Credit days must be between 0 and 365");
  }
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(customers)
      .values({
        tenantId: actor.tenantId,
        name,
        phone: input.phone?.trim() || null,
        email: input.email?.trim().toLowerCase() || null,
        gstin: tax.gstin,
        stateCode: tax.stateCode,
        billingAddress: input.billingAddress?.trim() || null,
        creditLimit: dbM(creditLimit),
        creditDays,
        createdBy: actor.userId,
      })
      .returning({ id: customers.id, name: customers.name });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "customer.created",
      entityType: "customer",
      entityId: inserted[0].id,
      summary: `Customer '${name}' created`,
      metadata: { gstRegistered: Boolean(tax.gstin), stateCode: tax.stateCode, creditLimit: creditLimit.toFixed(2) },
    });
    return inserted[0];
  });
}

export async function updateCustomer(
  actor: Actor,
  customerId: string,
  input: Partial<CustomerInput> & { status?: "active" | "archived" },
): Promise<void> {
  requirePermission(actor, "customers.write");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, actor.tenantId), eq(customers.id, customerId)))
      .limit(1)
      .for("update");
    const customer = rows[0];
    if (!customer) throw new ApiError("NOT_FOUND", "Customer not found");
    const tax = checkPartyTax({
      gstin: input.gstin !== undefined ? input.gstin : customer.gstin,
      stateCode: input.stateCode !== undefined ? input.stateCode : customer.stateCode,
    });
    const next: Partial<typeof customers.$inferInsert> = {};
    const changes: string[] = [];
    if (input.name !== undefined && input.name.trim() !== customer.name) {
      if (input.name.trim().length < 2) throw new ApiError("VALIDATION_ERROR", "Customer name is too short");
      next.name = input.name.trim();
      changes.push("name");
    }
    for (const key of ["phone", "email", "billingAddress"] as const) {
      if (input[key] !== undefined) {
        const value = input[key]?.trim() || null;
        if (value !== customer[key]) {
          next[key] = key === "email" ? value?.toLowerCase() ?? null : value;
          changes.push(key);
        }
      }
    }
    if (tax.gstin !== customer.gstin || tax.stateCode !== customer.stateCode) {
      next.gstin = tax.gstin;
      next.stateCode = tax.stateCode;
      changes.push("gstin", "stateCode");
    }
    if (input.creditLimit !== undefined && input.creditLimit !== null) {
      const limit = D(input.creditLimit);
      if (limit.lt(0)) throw new ApiError("VALIDATION_ERROR", "Credit limit cannot be negative");
      if (limit.toString() !== D(customer.creditLimit).toString()) {
        if (!can(actor, "sales.credit.approve")) {
          throw new ApiError("FORBIDDEN", "Changing a credit limit requires sales.credit.approve", {
            permission: "sales.credit.approve",
          });
        }
        next.creditLimit = dbM(limit);
        changes.push("creditLimit");
      }
    }
    if (input.creditDays !== undefined && input.creditDays !== null) {
      if (!Number.isInteger(input.creditDays) || input.creditDays < 0 || input.creditDays > 365) {
        throw new ApiError("VALIDATION_ERROR", "Credit days must be between 0 and 365");
      }
      if (input.creditDays !== customer.creditDays) {
        if (!can(actor, "sales.credit.approve")) {
          throw new ApiError("FORBIDDEN", "Changing credit terms requires sales.credit.approve", {
            permission: "sales.credit.approve",
          });
        }
        next.creditDays = input.creditDays;
        changes.push("creditDays");
      }
    }
    if (input.status && input.status !== customer.status) {
      next.status = input.status;
      changes.push("status");
    }
    if (changes.length === 0) return;
    await tx
      .update(customers)
      .set({ ...next, updatedAt: new Date() })
      .where(and(eq(customers.tenantId, actor.tenantId), eq(customers.id, customerId)));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "customer.updated",
      entityType: "customer",
      entityId: customerId,
      summary: `Customer '${customer.name}' updated: ${changes.join(", ")}`,
      metadata: { changed: changes },
    });
  });
}

export interface SupplierInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  address?: string | null;
  payableDays?: number | null;
}

export async function createSupplier(actor: Actor, input: SupplierInput): Promise<{ id: string; name: string }> {
  requirePermission(actor, "suppliers.write");
  const name = input.name.trim();
  if (name.length < 2) throw new ApiError("VALIDATION_ERROR", "Supplier name is too short");
  const tax = checkPartyTax(input);
  const payableDays = input.payableDays ?? 0;
  if (!Number.isInteger(payableDays) || payableDays < 0 || payableDays > 365) {
    throw new ApiError("VALIDATION_ERROR", "Payable days must be between 0 and 365");
  }
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(suppliers)
      .values({
        tenantId: actor.tenantId,
        name,
        phone: input.phone?.trim() || null,
        email: input.email?.trim().toLowerCase() || null,
        gstin: tax.gstin,
        stateCode: tax.stateCode,
        address: input.address?.trim() || null,
        payableDays,
      })
      .returning({ id: suppliers.id, name: suppliers.name });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "supplier.created",
      entityType: "supplier",
      entityId: inserted[0].id,
      summary: `Supplier '${name}' created`,
      metadata: { gstRegistered: Boolean(tax.gstin), stateCode: tax.stateCode },
    });
    return inserted[0];
  });
}

export async function customerOutstanding(
  c: Tx,
  tenantId: string,
  customerId: string,
): Promise<{ invoiced: string; paid: string; credited: string; refunded: string; outstanding: string }> {
  const result = await c.execute(sql`
    with inv as (
      select id, grand_total from invoices
      where tenant_id = ${tenantId} and customer_id = ${customerId} and status = 'issued'
    ),
    cn as (
      select credit_notes.refund_amount, credit_notes.grand_total
      from credit_notes join inv on inv.id = credit_notes.invoice_id
      where credit_notes.tenant_id = ${tenantId}
    )
    select
      (select coalesce(sum(grand_total), 0)::text from inv) as invoiced,
      (select coalesce(sum(pa.amount), 0)::text from payment_allocations pa join inv on inv.id = pa.invoice_id where pa.tenant_id = ${tenantId}) as paid,
      (select coalesce(sum(grand_total), 0)::text from cn) as credited,
      (select coalesce(sum(refund_amount), 0)::text from cn) as refunded
  `);
  const row = (result.rows as { invoiced: string; paid: string; credited: string; refunded: string }[])[0];
  const invoiced = D(row?.invoiced ?? "0");
  const paid = D(row?.paid ?? "0");
  const credited = D(row?.credited ?? "0");
  const refunded = D(row?.refunded ?? "0");
  const outstanding = invoiced.minus(paid).minus(credited).plus(refunded);
  return {
    invoiced: invoiced.toFixed(2),
    paid: paid.toFixed(2),
    credited: credited.toFixed(2),
    refunded: refunded.toFixed(2),
    outstanding: outstanding.toFixed(2),
  };
}
