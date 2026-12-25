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

/** Plain-language explanations for backend error codes so staff never have to decode raw enums. */
const FRIENDLY_ERRORS: Record<string, string> = {
  STOCK_UNAVAILABLE: "Not enough stock is available for this product. Reduce the quantity or check your inventory.",
  PRICE_CHANGED: "The product price or tax has changed since this basket was priced. Review the updated total before completing the sale.",
  APPROVAL_REQUIRED: "This action requires approval from an authorized manager or owner.",
  CREDIT_LIMIT_EXCEEDED: "This sale would push the customer past their allowed credit limit. Collect part payment or ask a manager to review the limit.",
  QUOTE_EXPIRED: "This price quote expired. We'll refresh the total with current prices.",
  PERIOD_LOCKED: "This accounting period is closed. Choose an open date or ask an accountant to reopen the period.",
  NO_OPEN_PERIOD: "No open accounting period covers this date. Open a period in Books & periods first.",
  SHIFT_CLOSED: "This counter shift has already been closed. Open a new shift to keep billing.",
  SHIFT_REQUIRED: "Open a register shift with your opening cash before completing cash sales or refunds.",
  MODULE_DISABLED: "This feature is turned off for your business. An owner can enable it in Settings → Modules.",
  MODULE_REQUIRED: "This is a core module required by Universal Billing and cannot be turned off.",
  MODULE_DEPENDENCY: "Another enabled module depends on this one. Turn off the dependent module first.",
  BRANCH_FORBIDDEN: "You do not have permission to access this branch.",
  TENDER_INVALID: "The payment amounts do not add up to the bill total. Please check each payment line.",
  CUSTOMER_REQUIRED: "Please select a customer before completing a credit sale.",
  RETURN_LIMIT_EXCEEDED: "You can't return more than the quantity originally sold on this invoice.",
  DOCUMENT_ALREADY_ISSUED: "This invoice has already been issued and can't be edited. Use a return or credit note instead.",
  DUPLICATE_OPERATION_KEY: "This request was already submitted with different details. Refresh and try again.",
  OPERATION_PENDING: "This action is still being processed. Please wait a moment instead of submitting again.",
  DUPLICATE_SUPPLIER_INVOICE: "A bill with this supplier invoice number has already been recorded.",
  BILL_ALREADY_RECORDED: "A supplier bill is already linked to this goods receipt.",
  GSTIN_INVALID: "This GSTIN doesn't look valid. Check the 15-character format and state code, or leave it blank if unregistered.",
  EMAIL_TAKEN: "An account with this email already exists. Try signing in instead.",
  INVALID_CREDENTIALS: "That email or password didn't match. Please double-check and try again.",
  ACCOUNT_DISABLED: "This account has been disabled. Contact your business owner for help.",
  RATE_LIMITED: "Too many attempts in a short time. Please wait a minute and try again.",
  TENANT_SUSPENDED: "This business workspace is currently paused. Contact support to restore access.",
  LIMIT_REACHED: "You've reached the limit for your current plan.",
  UNAUTHENTICATED: "Your session has ended. Please sign in again to continue.",
  FORBIDDEN: "You don't have permission to perform this action.",
  NOT_FOUND: "We couldn't find that record. It may have been moved or removed.",
  NETWORK_ERROR: "We couldn't reach the server. Check your internet connection and try again — nothing was charged.",
  INTERNAL_ERROR: "Something went wrong on our side. Your data is safe; please try again in a moment.",
};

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
      detail: FRIENDLY_ERRORS.NETWORK_ERROR,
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

/** Plain-language message suitable for showing directly to business owners and staff. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    const friendly = FRIENDLY_ERRORS[error.code];
    const instruction = error.details?.instruction ? ` ${String(error.details.instruction)}` : "";
    if (friendly) {
      // Preserve specific server validation detail when the code is generic validation.
      if (error.code === "VALIDATION_ERROR" && error.message && error.message !== error.title) {
        return `${error.message}${instruction}`;
      }
      return `${friendly}${instruction}`;
    }
    return `${error.message}${instruction}`;
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

/** Optional technical diagnostic string for support / collapsible error details. */
export function errorDiagnostic(error: unknown): { code: string; correlationId?: string; raw?: string } | null {
  if (error instanceof ApiClientError) {
    return {
      code: error.code,
      correlationId: error.correlationId,
      raw: error.message !== FRIENDLY_ERRORS[error.code] ? undefined : error.title,
    };
  }
  return null;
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
