"use client";

export class ApiClientError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  correlationId?: string;
  title: string;

  constructor(input: {
    code: string;
    title: string;
    status: number;
    detail?: string;
    details?: Record<string, unknown>;
    correlationId?: string;
  }) {
    super(input.detail || input.title);
    this.name = "ApiClientError";
    this.code = input.code;
    this.title = input.title;
    this.status = input.status;
    this.details = input.details;
    this.correlationId = input.correlationId;
  }
}

/** Plain-language user messages for stable backend error codes. Diagnostic code stays attached separately. */
const FRIENDLY_MESSAGES: Record<string, string> = {
  STOCK_UNAVAILABLE: "Not enough stock is available for this product. Reduce the quantity or check your inventory.",
  PRICE_CHANGED: "The product price or tax has changed since you priced this basket. Review the updated total before completing the sale.",
  APPROVAL_REQUIRED: "This action requires approval from an authorized staff member.",
  CREDIT_LIMIT_EXCEEDED: "This sale would go over the customer's credit limit. Collect a partial payment or ask a manager to review.",
  QUOTE_EXPIRED: "This price quote expired. Please review the updated total and try again.",
  PERIOD_LOCKED: "This accounting period is closed, so new entries cannot be posted on this date.",
  SHIFT_CLOSED: "This register shift is already closed. Open a new shift to keep billing.",
  SHIFT_REQUIRED: "Open a register shift with your starting cash before taking counter sales.",
  MODULE_DISABLED: "This feature is turned off for your business. An owner or manager can enable it in Settings → Modules.",
  MODULE_REQUIRED: "This core module is required for billing and cannot be disabled.",
  MODULE_DEPENDENCY: "Another enabled module depends on this one. Disable the dependent module first.",
  BRANCH_FORBIDDEN: "You do not have access to this branch.",
  CUSTOMER_REQUIRED: "Please select a customer before putting this sale on credit.",
  TENDER_INVALID: "The payment amounts do not match the bill total. Please double-check each payment method.",
  RETURN_LIMIT_EXCEEDED: "The return quantity is higher than what remains returnable on this invoice.",
  DOCUMENT_ALREADY_ISSUED: "This invoice is already issued and cannot be edited. Use a credit note to make corrections.",
  DUPLICATE_OPERATION_KEY: "This request was already submitted with different details. Refresh the page before trying again.",
  OPERATION_PENDING: "This request is still finishing on the server. Please wait a moment without clicking again.",
  DUPLICATE_SUPPLIER_INVOICE: "A bill with this supplier invoice number has already been recorded.",
  BILL_ALREADY_RECORDED: "A supplier bill is already linked to this goods receipt.",
  GSTIN_INVALID: "The GSTIN format or check digit does not look valid. Double-check the 15-character number or leave it blank if unregistered.",
  NO_OPEN_PERIOD: "No open accounting period covers this date. Check your fiscal periods in Books & periods.",
  EMAIL_TAKEN: "An account with this email address already exists. Try signing in instead.",
  INVALID_CREDENTIALS: "The email or password did not match. Please try again.",
  ACCOUNT_DISABLED: "This account has been disabled. Contact your business owner or administrator.",
  RATE_LIMITED: "Too many attempts in a short time. Please wait a moment and try again.",
  TENANT_SUSPENDED: "This business workspace is currently paused. Contact support for help.",
  LIMIT_REACHED: "You have reached your current plan limit for this resource.",
  UNAUTHENTICATED: "Your session has ended. Please sign in again to continue.",
  FORBIDDEN: "You do not have permission to perform this action.",
  NETWORK_ERROR: "We could not reach the server. Check your internet connection — billing requires a live connection.",
};

/** Browser -> same-origin API client. Tenant slug is a selector; membership is checked server-side. */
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
      detail: FRIENDLY_MESSAGES.NETWORK_ERROR,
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

export function friendlyError(error: unknown): { message: string; code?: string; correlationId?: string } {
  if (error instanceof ApiClientError) {
    const friendly = FRIENDLY_MESSAGES[error.code];
    const instruction = error.details?.instruction ? ` ${String(error.details.instruction)}` : "";
    const message = friendly
      ? `${friendly}${instruction}`
      : `${error.message}${instruction}`;
    return {
      message,
      code: error.code,
      correlationId: error.correlationId,
    };
  }
  if (error instanceof Error) return { message: error.message };
  return { message: "Something went wrong. Please try again." };
}

export function errorMessage(error: unknown): string {
  const { message, code, correlationId } = friendlyError(error);
  if (!code) return message;
  const ref = correlationId ? ` · Ref: ${correlationId}` : "";
  return `${message} (${code}${ref})`;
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
