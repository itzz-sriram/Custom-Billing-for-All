"use client";

export class ApiClientError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  correlationId?: string;
  title: string;

  constructor(input: { code: string; title: string; status: number; detail?: string; details?: Record<string, unknown>; correlationId?: string }) {
    super(input.detail || input.title);
    this.name = "ApiClientError";
    this.code = input.code;
    this.title = input.title;
    this.status = input.status;
    this.details = input.details;
    this.correlationId = input.correlationId;
  }
}

/** Browser → same-origin API client. Tenant slug is a selector; membership is checked server-side. */
export async function apiRequest<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; tenantSlug?: string; idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", "x-ub-client": "web" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.tenantSlug) headers["x-ub-tenant"] = options.tenantSlug;
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      credentials: "same-origin",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiClientError({
      code: "NETWORK_ERROR",
      title: "Could not reach the server",
      detail: "Check your connection and try again. In this release, billing needs a live server connection.",
      status: 0,
    });
  }
  const data = (await res.json().catch(() => ({}))) as {
    code?: string;
    title?: string;
    detail?: string;
    details?: Record<string, unknown>;
    correlationId?: string;
  };
  if (!res.ok) {
    throw new ApiClientError({
      code: data.code ?? "INTERNAL_ERROR",
      title: data.title ?? "Something went wrong",
      detail: data.detail,
      details: data.details,
      correlationId: data.correlationId,
      status: res.status,
    });
  }
  return data as T;
}

export function newOperationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    const detail = error.details?.instruction ? ` ${String(error.details.instruction)}` : "";
    return `${error.message}${detail} (${error.code})`;
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

/** Returns a function that reuses one operation key while the payload fingerprint is unchanged. */
export function createIdempotencyGuard(): (fingerprint: string) => string {
  let current: { key: string; fingerprint: string } | null = null;
  return (fingerprint: string) => {
    if (current && current.fingerprint === fingerprint) return current.key;
    current = { key: newOperationId(), fingerprint };
    return current.key;
  };
}
