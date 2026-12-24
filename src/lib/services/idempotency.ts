import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { idempotencyRequests } from "@/db/schema";
import { ApiError } from "@/lib/errors";
import type { Tx } from "@/lib/services/core";

type StoredRow = typeof idempotencyRequests.$inferSelect;

/** Same key + same request hash replays the stored result; a different hash is an integrity conflict. */
export function replayStored<T extends object>(row: StoredRow, requestHash: string): T & { replayed: true } {
  if (row.requestHash !== requestHash) {
    throw new ApiError("DUPLICATE_OPERATION_KEY", undefined, {
      operationId: row.key,
      reason: "The same operation key was sent with a different payload. Use a new key for a new request.",
    });
  }
  return { ...(row.responseBody as T), replayed: true as const };
}

/**
 * Exactly-once command wrapper. Serialises on an advisory lock for the key, replays a
 * stored response for identical payloads, and stores the response in the same
 * transaction as the business effects (a failure rolls both back).
 */
export async function runIdempotent<T extends object>(
  tenantId: string,
  scope: string,
  key: string,
  requestHash: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T & { replayed?: true }> {
  const existing = await db
    .select()
    .from(idempotencyRequests)
    .where(
      and(
        eq(idempotencyRequests.tenantId, tenantId),
        eq(idempotencyRequests.scope, scope),
        eq(idempotencyRequests.key, key),
      ),
    )
    .limit(1);
  if (existing[0]) return replayStored<T>(existing[0], requestHash);

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${tenantId}:${scope}:${key}`}))`);
    const again = await tx
      .select()
      .from(idempotencyRequests)
      .where(
        and(
          eq(idempotencyRequests.tenantId, tenantId),
          eq(idempotencyRequests.scope, scope),
          eq(idempotencyRequests.key, key),
        ),
      )
      .limit(1);
    if (again[0]) return replayStored<T>(again[0], requestHash);
    const response = await fn(tx);
    await tx.insert(idempotencyRequests).values({
      tenantId,
      scope,
      key,
      requestHash,
      statusCode: 201,
      responseBody: response,
    });
    return response;
  });
}
