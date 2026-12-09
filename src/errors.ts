import { redactSecrets } from "./redact.js";

export type ErrorCategory =
  | "auth"
  | "balance"
  | "validation"
  | "task_not_found"
  | "task_expired"
  | "solve"
  | "rate_limit"
  | "service_unavailable"
  | "server";

export interface ClientErrorCatalogEntry {
  readonly code: ClientErrorCode;
  readonly httpStatus: number;
  readonly description: string;
  readonly category: ErrorCategory;
  readonly retryable: boolean;
  readonly safeToRetryCreateTask: boolean;
}

/**
 * All 32 Client API error codes from `gateway/internal/errs/errors.go`.
 * Contract tests verify 100% parity with the Go catalog.
 */
export const CLIENT_ERROR_CODES = [
  "ERROR_KEY_DOES_NOT_EXIST",
  "ERROR_KEY_DISABLED",
  "ERROR_ACCOUNT_SUSPENDED",
  "ERROR_IP_NOT_ALLOWED",
  "ERROR_ZERO_BALANCE",
  "ERROR_INVALID_JSON",
  "ERROR_UNSUPPORTED_MEDIA_TYPE",
  "ERROR_PAYLOAD_TOO_LARGE",
  "ERROR_METHOD_NOT_ALLOWED",
  "ERROR_NOT_FOUND",
  "ERROR_MISSING_FIELD",
  "ERROR_INVALID_FIELD",
  "ERROR_TASK_TYPE_NOT_SUPPORTED",
  "ERROR_INVALID_WEBSITE_URL",
  "ERROR_INVALID_WEBSITE_KEY",
  "ERROR_INVALID_PROXY",
  "ERROR_NO_SUCH_TASK",
  "ERROR_TASK_EXPIRED",
  "ERROR_CAPTCHA_UNSOLVABLE",
  "ERROR_TASK_TIMEOUT",
  "ERROR_PROXY_CONNECTION_FAILED",
  "ERROR_PROXY_BANNED",
  "ERROR_SITE_UNREACHABLE",
  "ERROR_WORKER_FAILURE",
  "ERROR_RATE_LIMITED",
  "ERROR_TOO_MANY_CONCURRENT_TASKS",
  "ERROR_NO_SLOT_AVAILABLE",
  "ERROR_SERVICE_OVERLOADED",
  "ERROR_MAINTENANCE",
  "ERROR_BLOCKED",
  "ERROR_INTERNAL",
  "ERROR_GATEWAY_TIMEOUT",
] as const;

export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[number];

export type SdkErrorCode =
  | ClientErrorCode
  | "SDK_TIMEOUT"
  | "SDK_NETWORK_ERROR"
  | "SDK_ABORTED"
  | (string & {});

export const CLIENT_ERROR_CATALOG: Readonly<Record<ClientErrorCode, ClientErrorCatalogEntry>> = {
  ERROR_KEY_DOES_NOT_EXIST: {
    code: "ERROR_KEY_DOES_NOT_EXIST",
    httpStatus: 401,
    description: "The clientKey is missing or invalid.",
    category: "auth",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_KEY_DISABLED: {
    code: "ERROR_KEY_DISABLED",
    httpStatus: 403,
    description: "The API key is disabled.",
    category: "auth",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_ACCOUNT_SUSPENDED: {
    code: "ERROR_ACCOUNT_SUSPENDED",
    httpStatus: 403,
    description: "The account is suspended. Contact @moori_vii on Telegram.",
    category: "auth",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_IP_NOT_ALLOWED: {
    code: "ERROR_IP_NOT_ALLOWED",
    httpStatus: 403,
    description: "The request IP is not in the key whitelist.",
    category: "auth",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_ZERO_BALANCE: {
    code: "ERROR_ZERO_BALANCE",
    httpStatus: 402,
    description: "The available balance is not enough to hold the task price.",
    category: "balance",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_INVALID_JSON: {
    code: "ERROR_INVALID_JSON",
    httpStatus: 400,
    description: "The request body is not valid JSON.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_UNSUPPORTED_MEDIA_TYPE: {
    code: "ERROR_UNSUPPORTED_MEDIA_TYPE",
    httpStatus: 415,
    description: "The Content-Type must be application/json.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_PAYLOAD_TOO_LARGE: {
    code: "ERROR_PAYLOAD_TOO_LARGE",
    httpStatus: 413,
    description: "The request body is too large.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_METHOD_NOT_ALLOWED: {
    code: "ERROR_METHOD_NOT_ALLOWED",
    httpStatus: 405,
    description: "The HTTP method is not allowed for this endpoint.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_NOT_FOUND: {
    code: "ERROR_NOT_FOUND",
    httpStatus: 404,
    description: "The endpoint does not exist.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_MISSING_FIELD: {
    code: "ERROR_MISSING_FIELD",
    httpStatus: 400,
    description: "A required field is missing.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_INVALID_FIELD: {
    code: "ERROR_INVALID_FIELD",
    httpStatus: 400,
    description: "A field has an invalid type or format.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_TASK_TYPE_NOT_SUPPORTED: {
    code: "ERROR_TASK_TYPE_NOT_SUPPORTED",
    httpStatus: 400,
    description: "The task type is not supported.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_INVALID_WEBSITE_URL: {
    code: "ERROR_INVALID_WEBSITE_URL",
    httpStatus: 400,
    description: "websiteURL is not a valid URL.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_INVALID_WEBSITE_KEY: {
    code: "ERROR_INVALID_WEBSITE_KEY",
    httpStatus: 400,
    description: "websiteKey has an invalid format.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_INVALID_PROXY: {
    code: "ERROR_INVALID_PROXY",
    httpStatus: 400,
    description: "The proxy is missing or invalid.",
    category: "validation",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_NO_SUCH_TASK: {
    code: "ERROR_NO_SUCH_TASK",
    httpStatus: 404,
    description: "The task does not exist or does not belong to this key.",
    category: "task_not_found",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_TASK_EXPIRED: {
    code: "ERROR_TASK_EXPIRED",
    httpStatus: 410,
    description: "The task result is no longer retained.",
    category: "task_expired",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_CAPTCHA_UNSOLVABLE: {
    code: "ERROR_CAPTCHA_UNSOLVABLE",
    httpStatus: 200,
    description: "The captcha could not be solved after the maximum attempts.",
    category: "solve",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_TASK_TIMEOUT: {
    code: "ERROR_TASK_TIMEOUT",
    httpStatus: 200,
    description: "The task exceeded its processing time.",
    category: "solve",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_PROXY_CONNECTION_FAILED: {
    code: "ERROR_PROXY_CONNECTION_FAILED",
    httpStatus: 200,
    description: "The customer proxy could not be reached.",
    category: "solve",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_PROXY_BANNED: {
    code: "ERROR_PROXY_BANNED",
    httpStatus: 200,
    description: "The target site blocked the customer proxy.",
    category: "solve",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_SITE_UNREACHABLE: {
    code: "ERROR_SITE_UNREACHABLE",
    httpStatus: 200,
    description: "websiteURL could not be reached.",
    category: "solve",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_WORKER_FAILURE: {
    code: "ERROR_WORKER_FAILURE",
    httpStatus: 200,
    description: "The worker failed internally after retries.",
    category: "solve",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_RATE_LIMITED: {
    code: "ERROR_RATE_LIMITED",
    httpStatus: 429,
    description: "The key exceeded its rate limit. Check Retry-After.",
    category: "rate_limit",
    retryable: true,
    safeToRetryCreateTask: true,
  },
  ERROR_TOO_MANY_CONCURRENT_TASKS: {
    code: "ERROR_TOO_MANY_CONCURRENT_TASKS",
    httpStatus: 429,
    description: "The key exceeded its concurrent task limit.",
    category: "rate_limit",
    retryable: true,
    safeToRetryCreateTask: true,
  },
  ERROR_NO_SLOT_AVAILABLE: {
    code: "ERROR_NO_SLOT_AVAILABLE",
    httpStatus: 503,
    description: "No matching worker or queue capacity is available. Check Retry-After.",
    category: "service_unavailable",
    retryable: true,
    safeToRetryCreateTask: true,
  },
  ERROR_SERVICE_OVERLOADED: {
    code: "ERROR_SERVICE_OVERLOADED",
    httpStatus: 503,
    description: "The service is temporarily overloaded.",
    category: "service_unavailable",
    retryable: true,
    safeToRetryCreateTask: true,
  },
  ERROR_MAINTENANCE: {
    code: "ERROR_MAINTENANCE",
    httpStatus: 503,
    description: "The service is in maintenance mode.",
    category: "service_unavailable",
    retryable: true,
    safeToRetryCreateTask: true,
  },
  ERROR_BLOCKED: {
    code: "ERROR_BLOCKED",
    httpStatus: 403,
    description: "The request was blocked by the service abuse policy.",
    category: "auth",
    retryable: false,
    safeToRetryCreateTask: false,
  },
  ERROR_INTERNAL: {
    code: "ERROR_INTERNAL",
    httpStatus: 500,
    description: "An unexpected server error occurred.",
    category: "server",
    retryable: true,
    safeToRetryCreateTask: false,
  },
  ERROR_GATEWAY_TIMEOUT: {
    code: "ERROR_GATEWAY_TIMEOUT",
    httpStatus: 504,
    description: "The gateway timed out waiting for an internal service.",
    category: "server",
    retryable: true,
    safeToRetryCreateTask: false,
  },
};

export interface SolvemoorErrorInit {
  errorCode: SdkErrorCode;
  errorDescription: string;
  httpStatus?: number;
  requestId?: string;
  retryAfterSeconds?: number;
  field?: string;
  taskId?: string;
  retryable?: boolean;
  safeToRetryCreateTask?: boolean;
  cause?: unknown;
}

const FIELD_PATTERN = /\bField:\s*([A-Za-z0-9_.-]+)\./;

/** Extracts the offending field name from gateway descriptions such as `"... Field: rqdata."`. */
export function extractFieldFromDescription(description: string | undefined): string | undefined {
  if (!description) return undefined;
  const match = FIELD_PATTERN.exec(description);
  return match?.[1];
}

/** Looks up the official English description for a known Client API error code. */
export function lookupErrorDescription(code: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(CLIENT_ERROR_CATALOG, code)) {
    return CLIENT_ERROR_CATALOG[code as ClientErrorCode].description;
  }
  return undefined;
}

/**
 * Parses an HTTP `Retry-After` header (integer seconds or HTTP-date) into non-negative seconds.
 */
export function parseRetryAfterSeconds(headerValue: string | null | undefined, nowMs = Date.now()): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (trimmed === "") return undefined;

  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
    return undefined;
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const deltaSeconds = Math.ceil((parsedDate - nowMs) / 1000);
    return Math.max(0, deltaSeconds);
  }
  return undefined;
}

/** Base class for all Solvemoor SDK errors. Never contains secrets in messages or JSON output. */
export class SolvemoorError extends Error {
  readonly errorCode: SdkErrorCode;
  readonly code: SdkErrorCode;
  readonly errorDescription: string;
  readonly httpStatus?: number;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly retryAfterMs?: number;
  readonly field?: string;
  readonly taskId?: string;
  readonly retryable: boolean;
  readonly isRetryable: boolean;
  readonly safeToRetryCreateTask: boolean;

  constructor(init: SolvemoorErrorInit) {
    const safeDesc = redactSecrets(init.errorDescription);
    const reqSuffix = init.requestId ? ` [requestId=${init.requestId}]` : "";
    const message = `${init.errorCode}: ${safeDesc}${reqSuffix}`;
    super(message, init.cause !== undefined ? { cause: init.cause } : undefined);

    this.name = new.target.name;
    this.errorCode = init.errorCode;
    this.code = init.errorCode;
    this.errorDescription = safeDesc;
    this.httpStatus = init.httpStatus;
    this.requestId = init.requestId;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.retryAfterMs =
      init.retryAfterSeconds !== undefined ? init.retryAfterSeconds * 1000 : undefined;
    this.field = init.field ?? extractFieldFromDescription(safeDesc);
    this.taskId = init.taskId;
    this.retryable = init.retryable ?? false;
    this.isRetryable = this.retryable;
    this.safeToRetryCreateTask = init.safeToRetryCreateTask ?? false;
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      errorCode: this.errorCode,
      errorDescription: this.errorDescription,
      httpStatus: this.httpStatus,
      requestId: this.requestId,
      retryAfterSeconds: this.retryAfterSeconds,
      field: this.field,
      taskId: this.taskId,
      retryable: this.retryable,
    };
  }
}

export class AuthError extends SolvemoorError {}
export const AuthenticationError = AuthError;
export type AuthenticationError = AuthError;

export class BalanceError extends SolvemoorError {}
export const InsufficientBalanceError = BalanceError;
export type InsufficientBalanceError = BalanceError;

export class ValidationError extends SolvemoorError {}
export class TaskNotFoundError extends SolvemoorError {}
export class TaskExpiredError extends SolvemoorError {}

export class SolveError extends SolvemoorError {}
export const TaskFailedError = SolveError;
export type TaskFailedError = SolveError;

export class RateLimitError extends SolvemoorError {}
export class ServiceUnavailableError extends SolvemoorError {}
export class ServerError extends SolvemoorError {}
export class TimeoutError extends SolvemoorError {}
export class NetworkError extends SolvemoorError {}
export class AbortError extends SolvemoorError {}

/**
 * Instantiates the most specific `SolvemoorError` subclass for a Client API error response.
 */
export function createApiError(params: {
  errorCode: string;
  errorDescription?: string;
  httpStatus?: number;
  requestId?: string;
  retryAfterSeconds?: number;
  taskId?: string;
  field?: string;
}): SolvemoorError {
  const catalogEntry = Object.prototype.hasOwnProperty.call(CLIENT_ERROR_CATALOG, params.errorCode)
    ? CLIENT_ERROR_CATALOG[params.errorCode as ClientErrorCode]
    : undefined;

  const errorDescription =
    params.errorDescription && params.errorDescription.trim().length > 0
      ? params.errorDescription
      : catalogEntry?.description ?? `API request failed with error code ${params.errorCode}.`;

  const httpStatus = params.httpStatus ?? catalogEntry?.httpStatus;
  const retryable =
    catalogEntry?.retryable ??
    (httpStatus === 429 || (httpStatus !== undefined && httpStatus >= 500));
  const safeToRetryCreateTask = catalogEntry?.safeToRetryCreateTask ?? false;

  const init: SolvemoorErrorInit = {
    errorCode: params.errorCode,
    errorDescription,
    httpStatus,
    requestId: params.requestId,
    retryAfterSeconds: params.retryAfterSeconds,
    taskId: params.taskId,
    field: params.field,
    retryable,
    safeToRetryCreateTask,
  };

  if (catalogEntry) {
    switch (catalogEntry.category) {
      case "auth":
        return new AuthError(init);
      case "balance":
        return new BalanceError(init);
      case "validation":
        return new ValidationError(init);
      case "task_not_found":
        return new TaskNotFoundError(init);
      case "task_expired":
        return new TaskExpiredError(init);
      case "solve":
        return new SolveError(init);
      case "rate_limit":
        return new RateLimitError(init);
      case "service_unavailable":
        return new ServiceUnavailableError(init);
      case "server":
        return new ServerError(init);
    }
  }

  // Fallback classification by HTTP status for forward compatibility
  if (httpStatus === 401 || httpStatus === 403) return new AuthError(init);
  if (httpStatus === 402) return new BalanceError(init);
  if (httpStatus === 429) return new RateLimitError({ ...init, retryable: true });
  if (httpStatus === 503) return new ServiceUnavailableError({ ...init, retryable: true });
  if (httpStatus !== undefined && httpStatus >= 500) {
    return new ServerError({ ...init, retryable: true, safeToRetryCreateTask: false });
  }
  if (httpStatus !== undefined && httpStatus >= 400 && httpStatus < 500) {
    return new ValidationError(init);
  }
  return new SolvemoorError(init);
}
