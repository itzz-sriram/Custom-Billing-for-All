import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, type DbTx } from "@/db";
import {
  accounts,
  auditEvents,
  fiscalPeriods,
  journalLines,
  journals,
  numberSequences,
  outboxEvents,
} from "@/db/schema";
import { ApiError } from "@/lib/errors";
import { D, r2, money2, sum } from "@/lib/money";
import { monthlyPeriods } from "@/lib/dates";

export type Tx = DbTx;
export type DbConn = typeof db | Tx;

/** Standard chart of accounts. Codes are stable; names can be edited later (future). */
export const SYSTEM_ACCOUNTS: {
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "revenue" | "expense";
  normalSide: "debit" | "credit";
  systemCode: string;
}[] = [
  { code: "1000", name: "Cash in hand", type: "asset", normalSide: "debit", systemCode: "cash" },
  { code: "1010", name: "Bank, UPI & card clearing", type: "asset", normalSide: "debit", systemCode: "bank" },
  { code: "1020", name: "Accounts receivable (customers)", type: "asset", normalSide: "debit", systemCode: "ar" },
  { code: "1100", name: "Inventory", type: "asset", normalSide: "debit", systemCode: "inventory" },
  { code: "1210", name: "Input GST (credit)", type: "asset", normalSide: "debit", systemCode: "input_tax" },
  { code: "2000", name: "Accounts payable (suppliers)", type: "liability", normalSide: "credit", systemCode: "ap" },
  { code: "2010", name: "Goods received not invoiced", type: "liability", normalSide: "credit", systemCode: "grni" },
  { code: "2030", name: "Output GST payable", type: "liability", normalSide: "credit", systemCode: "output_tax" },
  { code: "3000", name: "Owner's capital & retained earnings", type: "equity", normalSide: "credit", systemCode: "equity" },
  { code: "3100", name: "Opening balance equity", type: "equity", normalSide: "credit", systemCode: "opening_equity" },
  { code: "4000", name: "Sales revenue", type: "revenue", normalSide: "credit", systemCode: "revenue" },
  { code: "4010", name: "Sales returns & allowances", type: "revenue", normalSide: "debit", systemCode: "sales_returns" },
  { code: "4900", name: "Invoice rounding", type: "revenue", normalSide: "credit", systemCode: "rounding" },
  { code: "5000", name: "Cost of goods sold", type: "expense", normalSide: "debit", systemCode: "cogs" },
  { code: "5100", name: "Stock write-offs & adjustments", type: "expense", normalSide: "debit", systemCode: "stock_adjustment" },
  { code: "5900", name: "General expenses", type: "expense", normalSide: "debit", systemCode: "expense_default" },
];

export async function writeAudit(
  c: DbConn,
  input: {
    tenantId: string | null;
    branchId?: string | null;
    actorUserId?: string | null;
    actorName: string;
    actorType?: "user" | "platform" | "system";
    action: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    metadata?: Record<string, unknown> | null;
  },
): Promise<void> {
  await c.insert(auditEvents).values({
    tenantId: input.tenantId,
    branchId: input.branchId ?? null,
    actorUserId: input.actorUserId ?? null,
    actorName: input.actorName,
    actorType: input.actorType ?? "user",
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    summary: input.summary,
    metadata: input.metadata ?? null,
  });
}

export async function enqueueOutbox(
  c: DbConn,
  input: { tenantId: string | null; eventType: string; payload: Record<string, unknown> },
): Promise<void> {
  await c.insert(outboxEvents).values({
    tenantId: input.tenantId,
    eventType: input.eventType,
    payload: input.payload,
  });
}

/** Returns the monthly period covering `date`; rejects closed or missing periods. */
export async function openPeriodFor(
  c: DbConn,
  tenantId: string,
  date: string,
  fiscalStartMonth = 4,
): Promise<{ id: string; name: string; startsOn: string; endsOn: string }> {
  // Provision the monthly periods of a new fiscal year once it is reached.
  // Closed periods are never reopened implicitly; existing partial coverage is
  // left untouched so openPeriodFor can report NO_OPEN_PERIOD / PERIOD_LOCKED.
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const months = monthlyPeriods(date, fiscalStartMonth);
    const covering = await c
      .select({ id: fiscalPeriods.id })
      .from(fiscalPeriods)
      .where(
        and(
          eq(fiscalPeriods.tenantId, tenantId),
          lte(fiscalPeriods.startsOn, date),
          gte(fiscalPeriods.endsOn, date),
        ),
      )
      .limit(1);
    if (covering.length === 0) {
      const anyOverlap = await c
        .select({ id: fiscalPeriods.id })
        .from(fiscalPeriods)
        .where(
          and(
            eq(fiscalPeriods.tenantId, tenantId),
            lte(fiscalPeriods.startsOn, months[11].end),
            gte(fiscalPeriods.endsOn, months[0].start),
          ),
        )
        .limit(1);
      if (anyOverlap.length === 0) {
        await c
          .insert(fiscalPeriods)
          .values(
            months.map((m) => ({
              tenantId,
              name: m.name,
              startsOn: m.start,
              endsOn: m.end,
            })),
          )
          .onConflictDoNothing();
      }
    }
  }
  const rows = await c
    .select({
      id: fiscalPeriods.id,
      name: fiscalPeriods.name,
      startsOn: fiscalPeriods.startsOn,
      endsOn: fiscalPeriods.endsOn,
      status: fiscalPeriods.status,
    })
    .from(fiscalPeriods)
    .where(
      and(
        eq(fiscalPeriods.tenantId, tenantId),
        lte(fiscalPeriods.startsOn, date),
        gte(fiscalPeriods.endsOn, date),
      ),
    )
    .limit(1);
  const period = rows[0];
  if (!period) {
    throw new ApiError("NO_OPEN_PERIOD", `No fiscal period covers ${date}. Ask the accountant to set up periods.`, {
      date,
    });
  }
  if (period.status !== "open") {
    throw new ApiError("PERIOD_LOCKED", `Fiscal period ${period.name} is closed. Posting is blocked.`, {
      periodId: period.id,
      period: period.name,
      date,
    });
  }
  return period;
}

/**
 * Allocate the next document number inside the caller's transaction.
 * next_number stores the LAST allocated number; the UPDATE row-locks until commit,
 * so concurrent invoices serialize and no number is consumed by a rolled-back attempt.
 * (Zero is seeded so the first issued document is .../000001. No gaps are fabricated.)
 */
export async function nextDocumentNumber(
  c: DbConn,
  input: { tenantId: string; docType: string; series: string; fiscalYear: string },
): Promise<string> {
  const where = and(
    eq(numberSequences.tenantId, input.tenantId),
    eq(numberSequences.docType, input.docType),
    eq(numberSequences.series, input.series),
    eq(numberSequences.fiscalYear, input.fiscalYear),
  );
  let updated = await c
    .update(numberSequences)
    .set({ nextNumber: sql`${numberSequences.nextNumber} + 1`, updatedAt: new Date() })
    .where(where)
    .returning({ nextNumber: numberSequences.nextNumber });
  if (updated.length === 0) {
    await c
      .insert(numberSequences)
      .values({ ...input, nextNumber: 0 })
      .onConflictDoNothing();
    updated = await c
      .update(numberSequences)
      .set({ nextNumber: sql`${numberSequences.nextNumber} + 1`, updatedAt: new Date() })
      .where(where)
      .returning({ nextNumber: numberSequences.nextNumber });
  }
  const sequenceNumber = updated[0]?.nextNumber;
  if (!sequenceNumber) throw new ApiError("INTERNAL_ERROR", "Could not allocate a document number");
  return `${input.series}/${input.fiscalYear}/${String(sequenceNumber).padStart(6, "0")}`;
}

export interface JournalLineInput {
  accountSys: string;
  debit?: string;
  credit?: string;
  customerId?: string | null;
  supplierId?: string | null;
  description?: string | null;
}

/**
 * Post one balanced journal for a source effect. Idempotent by (tenant, effectKey):
 * re-posting the same effect returns the existing journal instead of duplicating.
 */
export async function postJournal(
  c: Tx,
  p: {
    tenantId: string;
    branchId: string;
    entryDate: string;
    sourceType: string;
    sourceId?: string | null;
    effectKey: string;
    memo?: string | null;
    createdBy?: string | null;
    reversalOf?: string | null;
    fiscalStartMonth?: number;
    lines: JournalLineInput[];
  },
): Promise<{ id: string | null; created: boolean }> {
  const existing = await c
    .select({ id: journals.id })
    .from(journals)
    .where(and(eq(journals.tenantId, p.tenantId), eq(journals.effectKey, p.effectKey)))
    .limit(1);
  if (existing[0]) return { id: existing[0].id, created: false };

  const lines = p.lines
    .map((l) => {
      const debit = r2(l.debit ?? "0");
      const credit = r2(l.credit ?? "0");
      if (debit.isNegative() || credit.isNegative()) {
        throw new ApiError("INTERNAL_ERROR", "Negative journal amount rejected");
      }
      if (debit.gt(0) && credit.gt(0)) {
        throw new ApiError("INTERNAL_ERROR", "A journal line can only be a debit or a credit");
      }
      return { ...l, debit, credit };
    })
    .filter((l) => l.debit.gt(0) || l.credit.gt(0));

  if (lines.length === 0) return { id: null, created: false };

  const totalDebit = sum(lines.map((l) => l.debit));
  const totalCredit = sum(lines.map((l) => l.credit));
  if (!r2(totalDebit).eq(r2(totalCredit))) {
    throw new ApiError("INTERNAL_ERROR", "Unbalanced journal rejected by posting service", {
      debit: money2(totalDebit),
      credit: money2(totalCredit),
      effectKey: p.effectKey,
    });
  }
  if (totalDebit.lte(0)) return { id: null, created: false };

  const period = await openPeriodFor(c, p.tenantId, p.entryDate, p.fiscalStartMonth ?? 4);

  const chart = await c
    .select({ id: accounts.id, systemCode: accounts.systemCode })
    .from(accounts)
    .where(eq(accounts.tenantId, p.tenantId));
  const bySystem = new Map(chart.filter((a) => a.systemCode).map((a) => [a.systemCode as string, a.id]));

  const inserted = await c
    .insert(journals)
    .values({
      tenantId: p.tenantId,
      branchId: p.branchId,
      periodId: period.id,
      entryDate: p.entryDate,
      sourceType: p.sourceType,
      sourceId: p.sourceId ?? null,
      effectKey: p.effectKey,
      memo: p.memo ?? null,
      reversalOf: p.reversalOf ?? null,
      createdBy: p.createdBy ?? null,
    })
    .returning({ id: journals.id });
  const journalId = inserted[0].id;

  const rows = lines.map((l) => {
    const accountId = bySystem.get(l.accountSys);
    if (!accountId) {
      throw new ApiError("INTERNAL_ERROR", `Account mapping '${l.accountSys}' is missing for this business`);
    }
    return {
      tenantId: p.tenantId,
      journalId,
      accountId,
      debit: l.debit.toFixed(2),
      credit: l.credit.toFixed(2),
      customerId: l.customerId ?? null,
      supplierId: l.supplierId ?? null,
      description: l.description ?? null,
    };
  });
  await c.insert(journalLines).values(rows);
  return { id: journalId, created: true };
}

export const TAX_CLASS_SEED: { name: string; kind: "gst" | "exempt" | "nil" | "non_gst"; rate: string; hsnSac?: string }[] = [
  { name: "GST 5%", kind: "gst", rate: "5" },
  { name: "GST 12%", kind: "gst", rate: "12" },
  { name: "GST 18%", kind: "gst", rate: "18" },
  { name: "GST 28%", kind: "gst", rate: "28" },
  { name: "GST 0%", kind: "gst", rate: "0" },
  { name: "GST Exempt", kind: "exempt", rate: "0" },
  { name: "GST Nil rated", kind: "nil", rate: "0" },
  { name: "Non-GST supply", kind: "non_gst", rate: "0" },
];

export type { DbTx };
export { D };
