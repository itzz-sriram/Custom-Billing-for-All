import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { fiscalPeriods } from "@/db/schema";
import { ApiError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import { requirePermission } from "@/lib/guards";
import { requireUuid } from "@/lib/ids";
import { writeAudit } from "@/lib/services/core";

/** Close or reopen a monthly period. Reopen requires finance.period.close and is audited. */
export async function setPeriodStatus(
  actor: Actor,
  periodId: string,
  action: "close" | "reopen",
  note?: string | null,
): Promise<{ periodId: string; status: "open" | "closed"; name: string }> {
  requirePermission(actor, "finance.period.close");
  requireUuid(periodId, "periodId");
  if (action !== "close" && action !== "reopen") throw new ApiError("VALIDATION_ERROR", "Action must be close or reopen");
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.tenantId, actor.tenantId), eq(fiscalPeriods.id, periodId)))
      .limit(1)
      .for("update");
    const period = rows[0];
    if (!period) throw new ApiError("NOT_FOUND", "Fiscal period not found");
    if (action === "close" && period.status === "closed") {
      throw new ApiError("VALIDATION_ERROR", "Period is already closed");
    }
    if (action === "reopen" && period.status === "open") {
      throw new ApiError("VALIDATION_ERROR", "Period is already open");
    }
    const status = action === "close" ? "closed" : "open";
    await tx
      .update(fiscalPeriods)
      .set({
        status,
        closedAt: status === "closed" ? new Date() : null,
        closedBy: status === "closed" ? actor.userId : null,
      })
      .where(and(eq(fiscalPeriods.tenantId, actor.tenantId), eq(fiscalPeriods.id, periodId)));
    await writeAudit(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      action: status === "closed" ? "finance.period.closed" : "finance.period.reopened",
      entityType: "fiscal_period",
      entityId: periodId,
      summary: `Fiscal period ${period.name} ${status}${note ? `: ${note.trim()}` : ""}`,
      metadata: { periodId, name: period.name, startsOn: period.startsOn, endsOn: period.endsOn, note: note?.trim() || null },
    });
    return { periodId, status: status as "open" | "closed", name: period.name };
  });
}
