import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  goodsReceiptLines,
  goodsReceipts,
  items,
  purchaseBillLines,
  purchaseBills,
  suppliers,
  taxClasses,
  variants,
} from "@/db/schema";
import { ApiError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import { requireModule, requirePermission } from "@/lib/guards";
import { requireUuid } from "@/lib/ids";
import { canonicalHash } from "@/lib/hash";
import { addDays, fiscalYearFor, isValidDateString } from "@/lib/dates";
import { D, dbM, dbQ, money2, qtyText, r2 } from "@/lib/money";
import { getUnit } from "@/lib/units";
import {
  enqueueOutbox,
  nextDocumentNumber,
  openPeriodFor,
  postJournal,
  writeAudit,
  type Tx,
} from "@/lib/services/core";
import { runIdempotent } from "@/lib/services/idempotency";
import { issueStock, lockStockBalance, receiveStock } from "@/lib/services/stock";

const UNSIGNED = /^\d+(\.\d+)?$/;

/* ------------------------------------------------------------- goods receipts */

export interface GoodsReceiptInput {
  supplierId: string;
  lines: { variantId: string; quantity: string; unitCost: string }[];
  note?: string | null;
}

export async function createGoodsReceipt(
  actor: Actor,
  input: GoodsReceiptInput,
  operationKey: string,
): Promise<{ receiptId: string; number: string; subtotal: string; lineCount: number; replayed?: boolean }> {
  requirePermission(actor, "purchases.write");
  requireModule(actor, "purchases");
  requireUuid(input.supplierId, "supplierId");
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new ApiError("VALIDATION_ERROR", "Add at least one received line");
  }
  if (input.lines.length > 100) throw new ApiError("VALIDATION_ERROR", "A goods receipt can carry at most 100 lines");
  const normalized = input.lines.map((l) => {
    requireUuid(l.variantId, "lines.variantId");
    if (!UNSIGNED.test(String(l.quantity)) || D(l.quantity).lte(0)) {
      throw new ApiError("VALIDATION_ERROR", "Received quantity must be greater than zero");
    }
    if (!UNSIGNED.test(String(l.unitCost))) throw new ApiError("VALIDATION_ERROR", "Unit cost must be a number");
    return {
      variantId: l.variantId,
      quantity: D(l.quantity).toString(),
      unitCost: r2(l.unitCost).toFixed(2),
    };
  });
  const requestHash = canonicalHash({
    supplierId: input.supplierId,
    lines: normalized,
    note: input.note?.trim() || null,
  });

  return runIdempotent(actor.tenantId, "purchase.receipt", operationKey, requestHash, async (tx) => {
    const supplierRows = await tx
      .select()
      .from(suppliers)
      .where(
        and(
          eq(suppliers.tenantId, actor.tenantId),
          eq(suppliers.id, input.supplierId),
          eq(suppliers.status, "active"),
        ),
      )
      .limit(1);
    const supplier = supplierRows[0];
    if (!supplier) throw new ApiError("VALIDATION_ERROR", "Choose an active supplier");

    const ids = Array.from(new Set(normalized.map((l) => l.variantId)));
    const rows = await tx
      .select({ variant: variants, item: items })
      .from(variants)
      .innerJoin(items, and(eq(items.id, variants.itemId), eq(items.tenantId, actor.tenantId)))
      .where(and(eq(variants.tenantId, actor.tenantId), inArray(variants.id, ids)));
    const byId = new Map(rows.map((r) => [r.variant.id, r]));

    const plans = normalized.map((l) => {
      const row = byId.get(l.variantId);
      if (!row) throw new ApiError("VALIDATION_ERROR", "One of the received items is not in this catalogue");
      if (row.variant.status !== "active" || row.item.status !== "active") {
        throw new ApiError("VALIDATION_ERROR", `'${row.item.name}' is archived and cannot be received`);
      }
      if (row.item.type !== "product" || !row.item.trackStock) {
        throw new ApiError("VALIDATION_ERROR", `'${row.item.name}' is not stock-tracked; receive it only if it is a stocked product`);
      }
      const q = D(l.quantity);
      if (!getUnit(row.item.unitCode).fractional && !q.isInteger()) {
        throw new ApiError("VALIDATION_ERROR", `Unit ${row.item.unitCode} does not allow fractional quantity (${row.variant.sku})`);
      }
      return {
        lineId: randomUUID(),
        variantId: l.variantId,
        sku: row.variant.sku,
        quantity: q,
        unitCost: D(l.unitCost),
        value: r2(q.times(D(l.unitCost))),
      };
    });

    const subtotal = plans.reduce((acc, p) => acc.plus(p.value), D(0));
    const entryDate = actor.businessDate;
    await openPeriodFor(tx, actor.tenantId, entryDate, actor.fiscalYearStartMonth);
    const fy = fiscalYearFor(entryDate, actor.fiscalYearStartMonth).label;
    const number = await nextDocumentNumber(tx, {
      tenantId: actor.tenantId,
      docType: "goods_receipt",
      series: "GRN",
      fiscalYear: fy,
    });
    const receiptId = randomUUID();
    await tx.insert(goodsReceipts).values({
      id: receiptId,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      supplierId: supplier.id,
      number,
      subtotal: dbM(subtotal),
      note: input.note?.trim() || null,
      createdBy: actor.userId,
    });

    for (const plan of plans) {
      const received = await receiveStock(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        variantId: plan.variantId,
        quantity: plan.quantity.toString(),
        unitCost: plan.unitCost.toString(),
        movementType: "purchase_receipt",
        sourceType: "goods_receipt",
        sourceId: receiptId,
        sourceLineId: plan.lineId,
        effectKey: `grn:${receiptId}:line:${plan.lineId}`,
        reference: number,
        createdBy: actor.userId,
      });
      await tx.insert(goodsReceiptLines).values({
        id: plan.lineId,
        tenantId: actor.tenantId,
        receiptId,
        variantId: plan.variantId,
        quantity: dbQ(plan.quantity),
        unitCost: dbM(plan.unitCost),
        lineTotal: dbM(received.value),
      });
    }

    await postJournal(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      entryDate,
      sourceType: "goods_receipt",
      sourceId: receiptId,
      effectKey: `grn:${receiptId}`,
      memo: `Goods received ${number} from ${supplier.name}`,
      createdBy: actor.userId,
      fiscalStartMonth: actor.fiscalYearStartMonth,
      lines: [
        { accountSys: "inventory", debit: subtotal.toFixed(2), description: `Stock received ${number}` },
        { accountSys: "grni", credit: subtotal.toFixed(2), supplierId: supplier.id, description: `GRN ${number} awaiting supplier bill` },
      ],
    });

    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "purchase.receipt.posted",
      entityType: "goods_receipt",
      entityId: receiptId,
      summary: `Goods receipt ${number} from ${supplier.name} for ${money2(subtotal)} ${actor.currency}`,
      metadata: {
        receiptId,
        number,
        supplierId: supplier.id,
        subtotal: subtotal.toFixed(2),
        lines: plans.map((p) => ({ sku: p.sku, quantity: qtyText(p.quantity), unitCost: p.unitCost.toFixed(2) })),
        operationId: operationKey,
      },
    });
    await enqueueOutbox(tx, {
      tenantId: actor.tenantId,
      eventType: "stock.changed",
      payload: { receiptId, number, variantIds: ids, branchId: actor.branchId },
    });

    return {
      receiptId,
      number,
      subtotal: subtotal.toFixed(2),
      lineCount: plans.length,
    };
  });
}

/* --------------------------------------------------------------- supplier bills */

export interface PurchaseBillInput {
  receiptId: string;
  supplierInvoiceNo: string;
  supplierInvoiceDate: string;
  dueDate?: string | null;
}

export async function createPurchaseBill(
  actor: Actor,
  input: PurchaseBillInput,
  operationKey: string,
): Promise<{
  billId: string;
  number: string;
  subtotal: string;
  taxTotal: string;
  grandTotal: string;
  replayed?: boolean;
}> {
  requirePermission(actor, "purchases.write");
  requireModule(actor, "purchases");
  requireUuid(input.receiptId, "receiptId");
  const supplierInvoiceNo = input.supplierInvoiceNo.trim();
  if (supplierInvoiceNo.length < 1 || supplierInvoiceNo.length > 60) {
    throw new ApiError("VALIDATION_ERROR", "Supplier invoice number is required (max 60 characters)");
  }
  if (!isValidDateString(input.supplierInvoiceDate)) {
    throw new ApiError("VALIDATION_ERROR", "Supplier invoice date must be YYYY-MM-DD");
  }
  if (input.dueDate && !isValidDateString(input.dueDate)) {
    throw new ApiError("VALIDATION_ERROR", "Due date must be YYYY-MM-DD");
  }
  const requestHash = canonicalHash({
    receiptId: input.receiptId,
    supplierInvoiceNo,
    supplierInvoiceDate: input.supplierInvoiceDate,
    dueDate: input.dueDate ?? null,
  });

  return runIdempotent(
    actor.tenantId,
    "purchase.bill",
    operationKey,
    requestHash,
    async (tx) => {
      const receiptRows = await tx
        .select()
        .from(goodsReceipts)
        .where(and(eq(goodsReceipts.tenantId, actor.tenantId), eq(goodsReceipts.id, input.receiptId)))
        .limit(1)
        .for("update");
      const receipt = receiptRows[0];
      if (!receipt) throw new ApiError("NOT_FOUND", "Goods receipt not found");
      if (receipt.branchId !== actor.branchId) {
        throw new ApiError("BRANCH_FORBIDDEN", "Switch to the receipt's branch to record its bill");
      }
      const existingBill = await tx
        .select({ id: purchaseBills.id, number: purchaseBills.number })
        .from(purchaseBills)
        .where(and(eq(purchaseBills.tenantId, actor.tenantId), eq(purchaseBills.receiptId, receipt.id)))
        .limit(1);
      if (existingBill[0]) {
        throw new ApiError("BILL_ALREADY_RECORDED", "A supplier bill is already recorded for this receipt", {
          billId: existingBill[0].id,
          billNumber: existingBill[0].number,
        });
      }
      const supplierRows = await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.tenantId, actor.tenantId), eq(suppliers.id, receipt.supplierId)))
        .limit(1);
      const supplier = supplierRows[0];
      if (!supplier) throw new ApiError("NOT_FOUND", "Supplier not found");

      const duplicateNo = await tx
        .select({ id: purchaseBills.id, number: purchaseBills.number })
        .from(purchaseBills)
        .where(
          and(
            eq(purchaseBills.tenantId, actor.tenantId),
            eq(purchaseBills.supplierId, supplier.id),
            eq(purchaseBills.supplierInvoiceNo, supplierInvoiceNo),
          ),
        )
        .limit(1);
      if (duplicateNo[0]) {
        throw new ApiError("DUPLICATE_SUPPLIER_INVOICE", "This supplier invoice number is already recorded for the supplier", {
          supplierInvoiceNo,
          existingBillNumber: duplicateNo[0].number,
        });
      }

      const lineRows = await tx
        .select({
          line: goodsReceiptLines,
          variant: variants,
          tax: taxClasses,
        })
        .from(goodsReceiptLines)
        .innerJoin(variants, and(eq(variants.id, goodsReceiptLines.variantId), eq(variants.tenantId, actor.tenantId)))
        .innerJoin(items, eq(items.id, variants.itemId))
        .innerJoin(taxClasses, eq(taxClasses.id, items.taxClassId))
        .where(and(eq(goodsReceiptLines.tenantId, actor.tenantId), eq(goodsReceiptLines.receiptId, receipt.id)));
      if (lineRows.length === 0) throw new ApiError("VALIDATION_ERROR", "Goods receipt has no lines");

      const inputTaxEligible =
        Boolean(actor.gstin) && Boolean(supplier.gstin) && supplier.gstin!.length === 15;
      const supplyType = !inputTaxEligible
        ? "none"
        : supplier.stateCode && supplier.stateCode !== actor.branchStateCode
          ? "inter"
          : "intra";

      let subtotal = D(0);
      let taxTotal = D(0);
      const plans = lineRows.map((row) => {
        const lineTotal = D(row.line.lineTotal);
        const taxable = row.tax.kind === "gst";
        const rate = taxable ? D(row.tax.rate) : D(0);
        const effectiveRate = inputTaxEligible ? rate : D(0);
        const taxAmount = r2(lineTotal.times(effectiveRate).div(100));
        let cgst = D(0);
        let sgst = D(0);
        let igst = D(0);
        if (taxAmount.gt(0)) {
          if (supplyType === "inter") igst = taxAmount;
          else {
            cgst = r2(taxAmount.div(2));
            sgst = taxAmount.minus(cgst);
          }
        }
        subtotal = subtotal.plus(lineTotal);
        taxTotal = taxTotal.plus(taxAmount);
        return {
          receiptLineId: row.line.id,
          variantId: row.line.variantId,
          quantity: row.line.quantity,
          unitCost: row.line.unitCost,
          lineTotal,
          taxName: inputTaxEligible && taxable ? row.tax.name : "No input tax",
          taxRate: effectiveRate,
          cgst,
          sgst,
          igst,
          taxAmount,
        };
      });
      const grandTotal = subtotal.plus(taxTotal);

      const entryDate = input.supplierInvoiceDate;
      await openPeriodFor(tx, actor.tenantId, entryDate, actor.fiscalYearStartMonth);
      const fy = fiscalYearFor(entryDate, actor.fiscalYearStartMonth).label;
      const number = await nextDocumentNumber(tx, {
        tenantId: actor.tenantId,
        docType: "purchase_bill",
        series: "PBILL",
        fiscalYear: fy,
      });
      const billId = randomUUID();
      const dueDate = input.dueDate ?? addDays(entryDate, supplier.payableDays);
      await tx.insert(purchaseBills).values({
        id: billId,
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        supplierId: supplier.id,
        receiptId: receipt.id,
        number,
        supplierInvoiceNo,
        supplierInvoiceDate: entryDate,
        dueDate,
        fiscalYear: fy,
        supplyType,
        subtotal: dbM(subtotal),
        taxTotal: dbM(taxTotal),
        grandTotal: dbM(grandTotal),
        createdBy: actor.userId,
      });
      await tx.insert(purchaseBillLines).values(
        plans.map((p) => ({
          tenantId: actor.tenantId,
          billId,
          receiptLineId: p.receiptLineId,
          variantId: p.variantId,
          quantity: p.quantity,
          unitCost: p.unitCost,
          lineTotal: dbM(p.lineTotal),
          taxName: p.taxName,
          taxRate: p.taxRate.toFixed(4),
          cgst: dbM(p.cgst),
          sgst: dbM(p.sgst),
          igst: dbM(p.igst),
          taxAmount: dbM(p.taxAmount),
        })),
      );

      const journalLines: { accountSys: string; debit?: string; credit?: string; supplierId?: string | null; description?: string }[] = [
        { accountSys: "grni", debit: subtotal.toFixed(2), supplierId: supplier.id, description: `Bill ${number} matches GRN ${receipt.number}` },
      ];
      if (taxTotal.gt(0)) {
        journalLines.push({ accountSys: "input_tax", debit: taxTotal.toFixed(2), description: `Input GST on ${number}` });
      }
      journalLines.push({
        accountSys: "ap",
        credit: grandTotal.toFixed(2),
        supplierId: supplier.id,
        description: `Supplier bill ${number} (${supplier.name} inv ${supplierInvoiceNo})`,
      });
      await postJournal(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        entryDate,
        sourceType: "purchase_bill",
        sourceId: billId,
        effectKey: `purchase_bill:${billId}`,
        memo: `Supplier bill ${number} against GRN ${receipt.number}`,
        createdBy: actor.userId,
        fiscalStartMonth: actor.fiscalYearStartMonth,
        lines: journalLines,
      });

      await writeAudit(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        actorUserId: actor.userId,
        actorName: actor.userName,
        action: "purchase.bill.posted",
        entityType: "purchase_bill",
        entityId: billId,
        summary: `Supplier bill ${number} posted for ${money2(grandTotal)} ${actor.currency} (${supplier.name})`,
        metadata: {
          billId,
          number,
          receiptId: receipt.id,
          receiptNumber: receipt.number,
          supplierInvoiceNo,
          subtotal: subtotal.toFixed(2),
          taxTotal: taxTotal.toFixed(2),
          grandTotal: grandTotal.toFixed(2),
          inputTaxEligible,
          supplyType,
          operationId: operationKey,
        },
      });

      return {
        billId,
        number,
        subtotal: subtotal.toFixed(2),
        taxTotal: taxTotal.toFixed(2),
        grandTotal: grandTotal.toFixed(2),
      };
    },
  );
}

/* ------------------------------------------------------------ stock adjustments */

export interface AdjustmentInput {
  variantId: string;
  direction: "in" | "out";
  quantity: string;
  reason: string;
  unitCost?: string | null;
}

export async function adjustStock(
  actor: Actor,
  input: AdjustmentInput,
  operationKey: string,
): Promise<{
  adjustmentId: string;
  value: string;
  unitCost: string;
  quantityAfter: string;
  direction: "in" | "out";
  replayed?: boolean;
}> {
  requirePermission(actor, "inventory.adjust");
  requireModule(actor, "inventory");
  requireUuid(input.variantId, "variantId");
  if (input.direction !== "in" && input.direction !== "out") throw new ApiError("VALIDATION_ERROR", "Direction must be in or out");
  if (!UNSIGNED.test(String(input.quantity)) || D(input.quantity).lte(0)) {
    throw new ApiError("VALIDATION_ERROR", "Adjustment quantity must be greater than zero");
  }
  const reason = input.reason.trim();
  if (reason.length < 3) throw new ApiError("VALIDATION_ERROR", "A reason is required for every stock adjustment");
  if (input.unitCost !== undefined && input.unitCost !== null && input.unitCost !== "" && !UNSIGNED.test(String(input.unitCost))) {
    throw new ApiError("VALIDATION_ERROR", "Unit cost must be a number");
  }
  const requestHash = canonicalHash({
    variantId: input.variantId,
    direction: input.direction,
    quantity: D(input.quantity).toString(),
    reason,
    unitCost: input.unitCost ? r2(input.unitCost).toFixed(2) : null,
  });

  return runIdempotent(actor.tenantId, "inventory.adjustment", operationKey, requestHash, async (tx) => {
    const rows = await tx
      .select({ variant: variants, item: items })
      .from(variants)
      .innerJoin(items, and(eq(items.id, variants.itemId), eq(items.tenantId, actor.tenantId)))
      .where(and(eq(variants.tenantId, actor.tenantId), eq(variants.id, input.variantId)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new ApiError("NOT_FOUND", "Item not found");
    if (row.item.type !== "product" || !row.item.trackStock) {
      throw new ApiError("VALIDATION_ERROR", "Only stock-tracked products can be adjusted");
    }
    const qty = D(input.quantity);
    if (!getUnit(row.item.unitCode).fractional && !qty.isInteger()) {
      throw new ApiError("VALIDATION_ERROR", `Unit ${row.item.unitCode} does not allow fractional quantity`);
    }
    if (row.variant.status !== "active") throw new ApiError("VALIDATION_ERROR", "Archived items cannot be adjusted");

    const entryDate = actor.businessDate;
    await openPeriodFor(tx, actor.tenantId, entryDate, actor.fiscalYearStartMonth);
    const adjustmentId = randomUUID();

    if (input.direction === "in") {
      const balance = await lockStockBalance(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        variantId: input.variantId,
      });
      const unitCost = input.unitCost
        ? D(input.unitCost)
        : balance.avgCost.gt(0)
          ? balance.avgCost
          : D(row.variant.purchaseCost);
      const received = await receiveStock(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        variantId: input.variantId,
        quantity: qty.toString(),
        unitCost: unitCost.toString(),
        movementType: "adjustment_in",
        sourceType: "stock_adjustment",
        sourceId: adjustmentId,
        effectKey: `stock_adjustment:${adjustmentId}`,
        reference: reason,
        createdBy: actor.userId,
      });
      const value = D(received.value);
      await postJournal(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        entryDate,
        sourceType: "stock_adjustment",
        sourceId: adjustmentId,
        effectKey: `stock_adjustment:${adjustmentId}`,
        memo: `Stock adjustment in: ${reason}`,
        createdBy: actor.userId,
        fiscalStartMonth: actor.fiscalYearStartMonth,
        lines: [
          { accountSys: "inventory", debit: value.toFixed(2), description: `Stock in ${row.variant.sku}: ${reason}` },
          { accountSys: "stock_adjustment", credit: value.toFixed(2), description: `Stock in ${row.variant.sku}` },
        ],
      });
      await writeAudit(tx, {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        actorUserId: actor.userId,
        actorName: actor.userName,
        action: "inventory.adjusted",
        entityType: "stock_adjustment",
        entityId: adjustmentId,
        summary: `Stock in ${qtyText(qty)} ${row.item.unitCode} of ${row.variant.sku}: ${reason}`,
        metadata: {
          adjustmentId,
          direction: "in",
          variantId: input.variantId,
          sku: row.variant.sku,
          quantity: qtyText(qty),
          unitCost: unitCost.toFixed(4),
          value: value.toFixed(2),
          reason,
          operationId: operationKey,
        },
      });
      return {
        adjustmentId,
        value: value.toFixed(2),
        unitCost: unitCost.toFixed(4),
        quantityAfter: received.quantityAfter,
        direction: "in" as const,
      };
    }

    const issued = await issueStock(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      variantId: input.variantId,
      quantity: qty.toString(),
      movementType: "adjustment_out",
      sourceType: "stock_adjustment",
      sourceId: adjustmentId,
      effectKey: `stock_adjustment:${adjustmentId}`,
      reference: reason,
      createdBy: actor.userId,
      sku: row.variant.sku,
    });
    const value = D(issued.value);
    await postJournal(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      entryDate,
      sourceType: "stock_adjustment",
      sourceId: adjustmentId,
      effectKey: `stock_adjustment:${adjustmentId}`,
      memo: `Stock adjustment out: ${reason}`,
      createdBy: actor.userId,
      fiscalStartMonth: actor.fiscalYearStartMonth,
      lines: [
        { accountSys: "stock_adjustment", debit: value.toFixed(2), description: `Stock write-off ${row.variant.sku}: ${reason}` },
        { accountSys: "inventory", credit: value.toFixed(2), description: `Stock out ${row.variant.sku}` },
      ],
    });
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: "inventory.adjusted",
      entityType: "stock_adjustment",
      entityId: adjustmentId,
      summary: `Stock out ${qtyText(qty)} ${row.item.unitCode} of ${row.variant.sku}: ${reason}`,
      metadata: {
        adjustmentId,
        direction: "out",
        variantId: input.variantId,
        sku: row.variant.sku,
        quantity: qtyText(qty),
        unitCost: issued.unitCost,
        value: value.toFixed(2),
        reason,
        operationId: operationKey,
      },
    });
    return {
      adjustmentId,
      value: value.toFixed(2),
      unitCost: issued.unitCost,
      quantityAfter: issued.quantityAfter,
      direction: "out" as const,
    };
  });
}

/** Aggregate goods received but not yet invoiced, for reports. */
export async function grniOutstanding(c: { execute: Tx["execute"] }, tenantId: string): Promise<string> {
  const res = await c.execute(sql`
    select (coalesce((select sum(subtotal) from goods_receipts where tenant_id = ${tenantId}), 0)
          - coalesce((select sum(subtotal) from purchase_bills where tenant_id = ${tenantId}), 0))::text as amount
  `);
  return (res.rows as { amount: string }[])[0]?.amount ?? "0";
}
