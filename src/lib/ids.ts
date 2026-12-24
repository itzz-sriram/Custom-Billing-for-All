import { ApiError } from "@/lib/errors";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Reject malformed identifiers before they reach PostgreSQL uuid casts. */
export function requireUuid(value: unknown, field: string): string {
  if (!isUuid(value)) {
    throw new ApiError("VALIDATION_ERROR", `${field} must be a valid identifier`, { field });
  }
  return value;
}
