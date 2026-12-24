import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  billAllocations,
  invoices,
  paymentAllocations,
  payments,
  purchaseBills,
  shifts,
} from "@/db/schema";
import { ApiError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import { requireModule, requirePermission } from "@/lib/guards";
import { requireUuid } from "@/lib/ids";
import { canonicalHash } from "@/lib/hash";
import { D, dbM, money2, r2 } from "@/lib/money";
import { enqueueOutbox, openPeriodFor, postJournal, writeAudit, type Tx } from "@/lib/services/core";
import { runIdempotent } from "@/lib/services/idempotency";

export type PaymentMethod = "cash" | "upi" | "card" | "bank";
export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "upi", "card", "bank"];
const UNSIGNED = /^\d+(\.\d+)?$/;

async function invoiceBalance(
  c: Tx,
  tenantId: string,
  invoiceId: string,
  grandTotal: string,
): Promise<{ paid: string; credited: string; refunded: string; balance: string }> {
  const paidRes = await c.execute(sql`
    select coalesce(sum(amount), 0)::text as paid from payment_allocations
    where tenant_id = ${tenantId} and invoice_id = ${invoiceId}
  `);
  const cnRes = await c.execute(sql`
    select coalesce(sum(grand_total), 0)::text as total, coalesce(sum(refund_amount), 0)::text as refunded
    from credit_notes where tenant_id = ${tenantId} and invoice_id = ${invoiceId}
  `);
  const paid = D((paidRes.rows as { paid: string }[])[0]?.paid ?? "0");
  const cn = (cnRes.rows as { total: string; refunded: string }[])[0];
  const credited = D(cn?.total ?? "0");
  const refunded = D(cn?.refunded ?? "0");
  return {
    paid: paid.toFixed(2),
    credited: credited.toFixed(2),
    refunded: refunded.toFixed(2),
    balance: D(grandTotal).minus(paid).minus(credited).plus(refunded).toFixed(2),
  };
}

async function openCashShiftId(c: Tx, tenantId: string, branchId: string): Promise<string | null> {
  const rows = await c
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.branchId, branchId), eq(shifts.status, "open")))
    .orderBy(asc(shifts.openedAt))
    .limit(1)
    .for("update");
  return rows[0]?.id ?? null;
}

export interface ReceiptInput {
  invoiceId: string;
  amount: string;
  method: string;
  reference?: string | null;
  note?: string | null;
}

/** Record a manually-confirmed customer receipt and allocate it to one invoice. */
export async function recordCustomerReceipt(
  actor: Actor,
  input: ReceiptInput,
  operationKey: string,
): Promise<{
  paymentId: string;
  invoiceId: string;
  invoiceNumber: string;
  amount: string;
  method: string;
  currency: string;
  invoiceBalanceAfter: string;
  replayed?: boolean;
}> {
  requirePermission(actor, "payments.record");
  requireModule(actor, "invoices");
  requireUuid(input.invoiceId, "invoiceId");
  const method = input.method as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) throw new ApiError("VALIDATION_ERROR", "Unknown payment method");
  if (!UNSIGNED.test(String(input.amount)) || D(input.amount).lte(0)) {
    throw new ApiError("VALIDATION_ERROR", "Payment amount must be greater than zero");
  }
  const amount = r2(input.amount);
  const reference = input.reference?.trim() || null;
  const note = input.note?.trim() || null;
  const requestHash = canonicalHash({ invoiceId: input.invoiceId, amount: amount.toFixed(2), method, reference, note });

  return runIdempotent(
    actor.tenantId,
    "payment.customer_receipt",
    operationKey,
    requestHash,
    async (tx) => {
      const invRows = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.tenantId, actor.tenantId), eq(invoices.id, input.invoiceId)))
        .limit(1)
        .for("update");
      const invoice = invRows[0];
      if (!invoice) throw new ApiError("NOT_FOUND", "Invoice not found");
      if (invoice.status !== "issued" || !invoice.number) {
        throw new ApiError("VALIDATION_ERROR", "Payments can only be recorded against issued invoices");
      }
      if (invoice.branchId !== actor.branchId) {
        throw new ApiError("BRANCH_FORBIDDEN", "Switch to the invoice's branch to record this receipt");
      }
      const balance = await invoiceBalance(tx, actor.tenantId, invoice.id, invoice.grandTotal);
      if (D(balance.balance).lte(0)) {
        throw new ApiError("VALIDATION_ERROR", "This invoice has no balance to collect", { balance: balance.balance });
      }
      if (amount.gt(D(balance.balance))) {
        throw new ApiError("VALIDATION_ERROR", "Amount exceeds the invoice balance", {
          balance: balance.balance,
          attempted: amount.toFixed(2),
        });
      }
      let shiftId: string | null = null;
      if (method === "cash") {
        shiftId = await openCashShiftId(tx, actor.tenantId, invoice.branchId);
        if (!shiftId) throw new ApiError("SHIFT_REQUIRED", "Open a shift in this branch before recording a cash receipt");
      }
      const entryDate = actor.businessDate;
      await openPeriodFor(tx, actor.tenantId, entryDate, actor.fiscalYearStartMonth);

      const paymentId = randomUUID();
      await tx.insert(payments).values({
        id: paymentId,
        tenantId: actor.tenantId,
        branchId: invoice.branchId,
        shiftId,
        type: "customer_receipt",
        direction: "in",
        method,
        amount: dbM(amount),
        currency: invoice.currency,
        status: "confirmed",
        confirmationSource: "manual",
        reference,
        customerId: invoice.customerId,
        recordedBy: actor.userId,
        note: note ?? `Receipt against ${invoice.number} (manually recorded)`,
      });
      await tx.insert(paymentAllocations).values({
        tenantId: actor.tenantId,
        paymentId,
        invoiceId: invoice.id,
        amount: dbM(amount),
      });
      await postJournal(tx, {
        tenantId: actor.tenantId,
        branchId: invoice.branchId,
        entryDate,
        sourceType: "payment",
        sourceId: paymentId,
        effectKey: `payment:${paymentId}`,
        memo: `Receipt ${method} against ${invoice.number}`,
        createdBy: actor.userId,
        fiscalStartMonth: actor.fiscalYearStartMonth,
        lines: [
          { accountSys: method === "cash" ? "cash" : "bank", debit: amount.toFixed(2), description: `${method.toUpperCase()} received on ${invoice.number}` },
          { accountSys: "ar", credit: amount.toFixed(2), customerId: invoice.customerId, description: `Receipt on ${invoice.number}` },
        ],
      });
      await writeAudit(tx, {
        tenantId: actor.tenantId,
        branchId: invoice.branchId,
        actorUserId: actor.userId,
        actorName: actor.userName,
        action: "payment.receipt.recorded",
        entityType: "payment",
        entityId: paymentId,
        summary: `Receipt of ${money2(amount)} ${invoice.currency} via ${method} against ${invoice.number}`,
        metadata: {
          paymentId,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          amount: amount.toFixed(2),
          method,
          invoiceBalanceBefore: balance.balance,
          invoiceBalanceAfter: D(balance.balance).minus(amount).toFixed(2),
          operationId: operationKey,
        },
      });
      await enqueueOutbox(tx, {
        tenantId: actor.tenantId,
        eventType: "payment.confirmed",
        payload: { paymentId, invoiceId: invoice.id, amount: amount.toFixed(2), currency: invoice.currency, method },
      });
      return {
        paymentId,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        amount: amount.toFixed(2),
        method,
        currency: invoice.currency,
        invoiceBalanceAfter: D(balance.balance).minus(amount).toFixed(2),
      };
    },
  );
}

export interface SupplierPaymentInput {
  billId: string;
  amount: string;
  method: string;
  reference?: string | null;
  note?: string | null;
}

/** Record a supplier payment against a purchase bill. */
export async function recordSupplierPayment(
  actor: Actor,
  input: SupplierPaymentInput,
  operationKey: string,
): Promise<{
  paymentId: string;
  billId: string;
  billNumber: string;
  amount: string;
  method: string;
  currency: string;
  billBalanceAfter: string;
  replayed?: boolean;
}> {
  requirePermission(actor, "purchases.pay");
  requireModule(actor, "purchases");
  requireUuid(input.billId, "billId");
  const method = input.method as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) throw new ApiError("VALIDATION_ERROR", "Unknown payment method");
  if (!UNSIGNED.test(String(input.amount)) || D(input.amount).lte(0)) {
    throw new ApiError("VALIDATION_ERROR", "Payment amount must be greater than zero");
  }
  const amount = r2(input.amount);
  const reference = input.reference?.trim() || null;
  const note = input.note?.trim() || null;
  const requestHash = canonicalHash({ billId: input.billId, amount: amount.toFixed(2), method, reference, note });

  return runIdempotent(
    actor.tenantId,
    "payment.supplier_payment",
    operationKey,
    requestHash,
    async (tx) => {
      const billRows = await tx
        .select()
        .from(purchaseBills)
        .where(and(eq(purchaseBills.tenantId, actor.tenantId), eq(purchaseBills.id, input.billId)))
        .limit(1)
        .for("update");
      const bill = billRows[0];
      if (!bill) throw new ApiError("NOT_FOUND", "Supplier bill not found");
      if (bill.branchId !== actor.branchId) {
        throw new ApiError("BRANCH_FORBIDDEN", "Switch to the bill's branch to pay it");
      }
      const paidRes = await tx.execute(sql`
        select coalesce(sum(amount), 0)::text as paid from bill_allocations
        where tenant_id = ${actor.tenantId} and bill_id = ${bill.id}
      `);
      const paid = D((paidRes.rows as { paid: string }[])[0]?.paid ?? "0");
      const balance = D(bill.grandTotal).minus(paid);
      if (balance.lte(0)) throw new ApiError("VALIDATION_ERROR", "This bill is already fully paid");
      if (amount.gt(balance)) {
        throw new ApiError("VALIDATION_ERROR", "Amount exceeds the bill balance", {
          balance: balance.toFixed(2),
          attempted: amount.toFixed(2),
        });
      }
      let shiftId: string | null = null;
      if (method === "cash") {
        shiftId = await openCashShiftId(tx, actor.tenantId, bill.branchId);
        if (!shiftId) throw new ApiError("SHIFT_REQUIRED", "Open a shift in this branch before paying cash");
      }
      const entryDate = actor.businessDate;
      await openPeriodFor(tx, actor.tenantId, entryDate, actor.fiscalYearStartMonth);

      const paymentId = randomUUID();
      await tx.insert(payments).values({
        id: paymentId,
        tenantId: actor.tenantId,
        branchId: bill.branchId,
        shiftId,
        type: "supplier_payment",
        direction: "out",
        method,
        amount: dbM(amount),
        currency: actor.currency,
        status: "confirmed",
        confirmationSource: "manual",
        reference,
        supplierId: bill.supplierId,
        recordedBy: actor.userId,
        note: note ?? `Payment against supplier bill ${bill.number} (manually recorded)`,
      });
      await tx.insert(billAllocations).values({
        tenantId: actor.tenantId,
        paymentId,
        billId: bill.id,
        amount: dbM(amount),
      });
      await postJournal(tx, {
        tenantId: actor.tenantId,
        branchId: bill.branchId,
        entryDate,
        sourceType: "payment",
        sourceId: paymentId,
        effectKey: `payment:${paymentId}`,
        memo: `Supplier payment ${method} for bill ${bill.number}`,
        createdBy: actor.userId,
        fiscalStartMonth: actor.fiscalYearStartMonth,
        lines: [
          { accountSys: "ap", debit: amount.toFixed(2), supplierId: bill.supplierId, description: `Supplier bill ${bill.number}` },
          { accountSys: method === "cash" ? "cash" : "bank", credit: amount.toFixed(2), description: `${method.toUpperCase()} paid for ${bill.number}` },
        ],
      });
      await writeAudit(tx, {
        tenantId: actor.tenantId,
        branchId: bill.branchId,
        actorUserId: actor.userId,
        actorName: actor.userName,
        action: "payment.supplier.recorded",
        entityType: "payment",
        entityId: paymentId,
        summary: `Supplier payment of ${money2(amount)} ${actor.currency} via ${method} against ${bill.number}`,
        metadata: {
          paymentId,
          billId: bill.id,
          billNumber: bill.number,
          amount: amount.toFixed(2),
          method,
          billBalanceAfter: balance.minus(amount).toFixed(2),
          operationId: operationKey,
        },
      });
      await enqueueOutbox(tx, {
        tenantId: actor.tenantId,
        eventType: "payment.confirmed",
        payload: { paymentId, billId: bill.id, amount: amount.toFixed(2), currency: actor.currency, method, direction: "out" },
      });
      return {
        paymentId,
        billId: bill.id,
        billNumber: bill.number,
        amount: amount.toFixed(2),
        method,
        currency: actor.currency,
        billBalanceAfter: balance.minus(amount).toFixed(2),
      };
    },
  );
}

export { invoiceBalance };
