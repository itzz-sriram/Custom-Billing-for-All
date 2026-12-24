import { and, eq, sql } from "drizzle-orm";
import { stockBalances, stockMovements } from "@/db/schema";
import { dbQ, D, dbM, r2, r4 } from "@/lib/money";
import { ApiError } from "@/lib/errors";
import type { Tx } from "@/lib/services/core";

export type MovementType =
  | "opening"
  | "adjustment_in"
  | "adjustment_out"
  | "purchase_receipt"
  | "sale"
  | "sale_return";

/** Row-lock a stock balance, creating the zero row first when absent. */
export async function lockStockBalance(
  c: Tx,
  input: { tenantId: string; branchId: string; variantId: string },
): Promise<{ quantity: ReturnType<typeof D>; reserved: ReturnType<typeof D>; avgCost: ReturnType<typeof D> }> {
  const where = and(
    eq(stockBalances.tenantId, input.tenantId),
    eq(stockBalances.branchId, input.branchId),
    eq(stockBalances.variantId, input.variantId),
  );
  let rows = await c.select().from(stockBalances).where(where).for("update");
  if (rows.length === 0) {
    await c
      .insert(stockBalances)
      .values({
        tenantId: input.tenantId,
        branchId: input.branchId,
        variantId: input.variantId,
        quantity: "0",
        reserved: "0",
        avgCost: "0",
      })
      .onConflictDoNothing();
    rows = await c.select().from(stockBalances).where(where).for("update");
  }
  const row = rows[0];
  if (!row) throw new ApiError("INTERNAL_ERROR", "Could not lock stock balance");
  return { quantity: D(row.quantity), reserved: D(row.reserved), avgCost: D(row.avgCost) };
}

/**
 * Receive sellable stock at a cost. Updates the weighted-average cost and appends
 * an immutable movement. Returns the inventory value of the receipt.
 */
export async function receiveStock(
  c: Tx,
  p: {
    tenantId: string;
    branchId: string;
    variantId: string;
    quantity: string;
    unitCost: string;
    movementType: MovementType;
    sourceType: string;
    sourceId?: string | null;
    sourceLineId?: string | null;
    effectKey: string;
    reference?: string | null;
    createdBy?: string | null;
  },
): Promise<{ value: string; quantityAfter: string; avgCostAfter: string; movementId: string }> {
  const qty = D(p.quantity);
  const cost = D(p.unitCost);
  if (qty.lte(0)) throw new ApiError("VALIDATION_ERROR", "Received quantity must be greater than zero");
  if (cost.lt(0)) throw new ApiError("VALIDATION_ERROR", "Unit cost cannot be negative");

  const bal = await lockStockBalance(c, p);
  const newQty = bal.quantity.plus(qty);
  const value = r2(qty.times(cost));
  const newAvg = newQty.gt(0)
    ? r4(bal.quantity.times(bal.avgCost).plus(qty.times(cost)).div(newQty))
    : r4(cost);

  await c
    .update(stockBalances)
    .set({ quantity: dbQ(newQty), avgCost: dbM(newAvg), updatedAt: new Date() })
    .where(
      and(
        eq(stockBalances.tenantId, p.tenantId),
        eq(stockBalances.branchId, p.branchId),
        eq(stockBalances.variantId, p.variantId),
      ),
    );

  const inserted = await c
    .insert(stockMovements)
    .values({
      tenantId: p.tenantId,
      branchId: p.branchId,
      variantId: p.variantId,
      movementType: p.movementType,
      quantity: dbQ(qty),
      unitCost: dbM(cost),
      value: dbM(value),
      sourceType: p.sourceType,
      sourceId: p.sourceId ?? null,
      sourceLineId: p.sourceLineId ?? null,
      effectKey: p.effectKey,
      reference: p.reference ?? null,
      createdBy: p.createdBy ?? null,
    })
    .returning({ id: stockMovements.id });

  return {
    value: value.toFixed(2),
    quantityAfter: newQty.toString(),
    avgCostAfter: newAvg.toFixed(4),
    movementId: inserted[0].id,
  };
}

/**
 * Issue sellable stock. Negative stock is denied by default; availability excludes
 * reserved quantity. Uses the locked weighted-average cost unless told otherwise.
 */
export async function issueStock(
  c: Tx,
  p: {
    tenantId: string;
    branchId: string;
    variantId: string;
    quantity: string;
    movementType: MovementType;
    sourceType: string;
    sourceId?: string | null;
    sourceLineId?: string | null;
    effectKey: string;
    reference?: string | null;
    createdBy?: string | null;
    sku?: string;
    allowNegative?: boolean;
  },
): Promise<{ unitCost: string; value: string; quantityAfter: string }> {
  const qty = D(p.quantity);
  if (qty.lte(0)) throw new ApiError("VALIDATION_ERROR", "Issued quantity must be greater than zero");
  const bal = await lockStockBalance(c, p);
  const available = bal.quantity.minus(bal.reserved);
  if (!p.allowNegative && available.lt(qty)) {
    throw new ApiError("STOCK_UNAVAILABLE", "Not enough sellable stock", {
      variantId: p.variantId,
      sku: p.sku ?? null,
      available: available.toString(),
      requested: qty.toString(),
    });
  }
  const unitCost = bal.avgCost;
  const value = r2(qty.times(unitCost));
  const newQty = bal.quantity.minus(qty);
  await c
    .update(stockBalances)
    .set({ quantity: dbQ(newQty), updatedAt: new Date() })
    .where(
      and(
        eq(stockBalances.tenantId, p.tenantId),
        eq(stockBalances.branchId, p.branchId),
        eq(stockBalances.variantId, p.variantId),
      ),
    );
  await c.insert(stockMovements).values({
    tenantId: p.tenantId,
    branchId: p.branchId,
    variantId: p.variantId,
    movementType: p.movementType,
    quantity: dbQ(qty.negated()),
    unitCost: dbM(unitCost),
    value: dbM(value.negated()),
    sourceType: p.sourceType,
    sourceId: p.sourceId ?? null,
    sourceLineId: p.sourceLineId ?? null,
    effectKey: p.effectKey,
    reference: p.reference ?? null,
    createdBy: p.createdBy ?? null,
  });
  return { unitCost: unitCost.toFixed(4), value: value.toFixed(2), quantityAfter: newQty.toString() };
}

/** Recompute a stock balance from its movement ledger. Used by verification and audits. */
export async function ledgerQuantity(
  c: { execute: Tx["execute"] },
  tenantId: string,
  branchId: string,
  variantId: string,
): Promise<string> {
  const res = await c.execute(sql`
    select coalesce(sum(quantity), 0)::text as total
    from stock_movements
    where tenant_id = ${tenantId} and branch_id = ${branchId} and variant_id = ${variantId}
  `);
  const rows = res.rows as { total: string }[];
  return rows[0]?.total ?? "0";
}
