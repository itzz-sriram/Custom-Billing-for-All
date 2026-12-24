import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { ApiError, ERROR_TITLES, isApiError } from "@/lib/errors";
import { loadActorFromRequest } from "@/lib/server/context";
import type { Actor } from "@/lib/actor";

/** Wrap a route handler: turns domain errors into stable ProblemDetails payloads. */
export async function route(
  name: string,
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const correlationId = crypto.randomUUID();
  try {
    const res = await handler();
    res.headers.set("x-correlation-id", correlationId);
    return res;
  } catch (error) {
    if (isApiError(error)) {
      return NextResponse.json(
        {
          type: `https://universalbilling.app/errors/${error.code.toLowerCase()}`,
          title: error.title,
          status: error.status,
          code: error.code,
          detail: error.message,
          correlationId,
          details: error.details ?? undefined,
        },
        { status: error.status, headers: { "x-correlation-id": correlationId } },
      );
    }
    const pg = error as { code?: string; message?: string };
    console.error(
      `[api:${name}] correlation=${correlationId} code=${pg?.code ?? "unexpected"} message=${String(pg?.message ?? error).slice(0, 300)}`,
    );
    if (pg?.code === "23505") {
      return NextResponse.json(
        {
          type: "https://universalbilling.app/errors/duplicate_reviewed",
          title: "That record already exists",
          status: 409,
          code: "DUPLICATE_REVIEWED",
          detail: "A record with the same unique value already exists.",
          correlationId,
        },
        { status: 409, headers: { "x-correlation-id": correlationId } },
      );
    }
    return NextResponse.json(
      {
        type: "https://universalbilling.app/errors/internal_error",
        title: ERROR_TITLES.INTERNAL_ERROR,
        status: 500,
        code: "INTERNAL_ERROR",
        correlationId,
      },
      { status: 500, headers: { "x-correlation-id": correlationId } },
    );
  }
}

export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  try {
    const originHost = new URL(origin).host;
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (host && originHost === host) return;
  } catch {
    /* fallthrough */
  }
  throw new ApiError("FORBIDDEN", "Cross-origin request rejected");
}

export async function parseJson<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError("VALIDATION_ERROR", "Request body must be valid JSON");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError("VALIDATION_ERROR", "Request validation failed", {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return parsed.data;
}

/** Tenant resolution for API calls: explicit selector header, validated against membership. */
export async function apiActor(req: NextRequest): Promise<Actor> {
  assertSameOrigin(req);
  const slug = (req.headers.get("x-ub-tenant") ?? "").trim();
  if (!slug) {
    throw new ApiError("VALIDATION_ERROR", "X-UB-Tenant header is required");
  }
  return loadActorFromRequest(slug);
}

export function ok(data: unknown, status = 200, replayed = false): NextResponse {
  return NextResponse.json(data, { status, headers: replayed ? { "x-idempotent-replay": "true" } : undefined });
}

export function idempotencyKey(req: NextRequest): string {
  const key = (req.headers.get("idempotency-key") ?? req.headers.get("x-idempotency-key") ?? "").trim();
  if (key.length < 8 || key.length > 128) {
    throw new ApiError("VALIDATION_ERROR", "A unique Idempotency-Key header (8-128 chars) is required");
  }
  return key;
}
