/** Stable error codes from docs/api-contracts.md. Pure module, safe for client imports. */

export const ERROR_TITLES: Record<string, string> = {
  VALIDATION_ERROR: "Request validation failed",
  UNAUTHENTICATED: "Sign in required",
  FORBIDDEN: "You do not have access to this action",
  NOT_FOUND: "Resource not found",
  INTERNAL_ERROR: "Something went wrong on our side",
  PRICE_CHANGED: "Prices or taxes changed since the quote",
  STOCK_UNAVAILABLE: "Not enough sellable stock",
  INVALID_SERIAL: "Serial or batch is not valid for this item",
  DUPLICATE_OPERATION_KEY: "This operation key was already used with a different request",
  OPERATION_PENDING: "The operation is still being processed",
  QUOTE_EXPIRED: "The quote has expired, please re-price the basket",
  APPROVAL_REQUIRED: "This action needs a manager approval",
  CREDIT_LIMIT_EXCEEDED: "Credit limit would be exceeded",
  PAYMENT_UNCONFIRMED: "Payment is not confirmed yet",
  RETURN_LIMIT_EXCEEDED: "Return quantity exceeds the returnable quantity",
  PERIOD_LOCKED: "The accounting period is closed",
  SHIFT_CLOSED: "The register shift is closed",
  SHIFT_REQUIRED: "Open a register shift first",
  MODULE_DISABLED: "This module is not enabled for the business",
  MODULE_REQUIRED: "A core module cannot be disabled",
  MODULE_DEPENDENCY: "Another module depends on this one",
  BRANCH_FORBIDDEN: "You do not have access to this branch",
  OFFLINE_LEASE_EXPIRED: "Offline lease has expired",
  OFFLINE_CONFLICT: "Offline operation conflicts with server state",
  REGULATORY_PENDING: "Regulatory clearance is pending",
  DOCUMENT_ALREADY_ISSUED: "The document is already issued and cannot be changed",
  TENDER_INVALID: "Tender amounts do not add up",
  CUSTOMER_REQUIRED: "Select a customer for a credit sale",
  DUPLICATE_SUPPLIER_INVOICE: "This supplier invoice number is already recorded",
  DUPLICATE_REVIEWED: "Duplicate request",
  EMAIL_TAKEN: "An account with this email already exists",
  INVALID_CREDENTIALS: "Email or password is incorrect",
  ACCOUNT_DISABLED: "This account has been disabled",
  RATE_LIMITED: "Too many attempts, try again shortly",
  TENANT_SUSPENDED: "This business is suspended",
  LIMIT_REACHED: "Plan limit reached",
  GSTIN_INVALID: "GSTIN is not valid",
  NO_OPEN_PERIOD: "No open fiscal period covers this date",
  BILL_ALREADY_RECORDED: "A supplier bill is already recorded for this receipt",
  NOT_ALLOWED: "This action is not allowed",
};

export const ERROR_STATUS: Record<string, number> = {
  VALIDATION_ERROR: 400,
  GSTIN_INVALID: 400,
  TENDER_INVALID: 400,
  QUOTE_EXPIRED: 409,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  APPROVAL_REQUIRED: 403,
  CREDIT_LIMIT_EXCEEDED: 403,
  MODULE_DISABLED: 403,
  MODULE_REQUIRED: 403,
  MODULE_DEPENDENCY: 403,
  BRANCH_FORBIDDEN: 403,
  TENANT_SUSPENDED: 403,
  NOT_FOUND: 404,
  PRICE_CHANGED: 409,
  STOCK_UNAVAILABLE: 409,
  DUPLICATE_OPERATION_KEY: 409,
  DUPLICATE_SUPPLIER_INVOICE: 409,
  RETURN_LIMIT_EXCEEDED: 409,
  PERIOD_LOCKED: 409,
  SHIFT_CLOSED: 409,
  SHIFT_REQUIRED: 409,
  REGULATORY_PENDING: 409,
  DOCUMENT_ALREADY_ISSUED: 409,
  EMAIL_TAKEN: 409,
  BILL_ALREADY_RECORDED: 409,
  OPERATION_PENDING: 409,
  LIMIT_REACHED: 409,
  RATE_LIMITED: 429,
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  title: string;

  constructor(code: string, message?: string, details?: Record<string, unknown>, status?: number) {
    const title = ERROR_TITLES[code] ?? code;
    super(message ?? title);
    this.name = "ApiError";
    this.code = code;
    this.title = title;
    this.details = details;
    this.status = status ?? ERROR_STATUS[code] ?? 400;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function notFound(what = "Resource"): never {
  throw new ApiError("NOT_FOUND", `${what} was not found`);
}
