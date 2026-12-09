/**
 * Supported Solvemoor Client API task types in documentation order.
 * Mirrors `docs/openapi.yaml` (`components.schemas.TaskType`) and `gateway/internal/tasks/types.go`.
 */
export const TASK_TYPES = [
  "PopularCaptchaToken",
  "PopularCaptchaTokenProxyLess",
  "PopularCaptchaInvisibleToken",
  "PopularCaptchaInvisibleTokenProxyLess",
  "PopularCaptchaEnterpriseToken",
  "PopularCaptchaEnterpriseInvisibleToken",
] as const;

export type TaskType = (typeof TASK_TYPES)[number];

/** Task types that require a customer-supplied proxy. */
export type ProxyRequiredTaskType =
  | "PopularCaptchaToken"
  | "PopularCaptchaInvisibleToken"
  | "PopularCaptchaEnterpriseToken"
  | "PopularCaptchaEnterpriseInvisibleToken";

/** Task types that do not require a proxy. */
export type ProxyLessTaskType =
  | "PopularCaptchaTokenProxyLess"
  | "PopularCaptchaInvisibleTokenProxyLess";

/** Supported proxy URL schemes / ProxyObject types. */
export type ProxyProtocol = "http" | "https" | "socks5";

/** Structured proxy object accepted by the Solvemoor Client API. */
export interface ProxyObject {
  host: string;
  port: number | `${number}`;
  username?: string;
  password?: string;
  type?: ProxyProtocol;
}

/** Proxy input accepted by proxy-required task types. */
export type ProxyInput = string | ProxyObject;

interface BaseTaskInput {
  /** Absolute http:// or https:// target page URL (max 2048 chars). */
  websiteURL: string;
  /** Target captcha sitekey in UUID format (max 64 chars). */
  websiteKey: string;
  /** Optional browser User-Agent (max 512 chars). Server default applies if omitted. */
  userAgent?: string;
  /** Optional single-use challenge rqdata. Never logged or cached. */
  rqdata?: string;
}

export interface PopularCaptchaTokenTask extends BaseTaskInput {
  type: "PopularCaptchaToken";
  proxy: ProxyInput;
}

export interface PopularCaptchaTokenProxyLessTask extends BaseTaskInput {
  type: "PopularCaptchaTokenProxyLess";
}

export interface PopularCaptchaInvisibleTokenTask extends BaseTaskInput {
  type: "PopularCaptchaInvisibleToken";
  proxy: ProxyInput;
}

export interface PopularCaptchaInvisibleTokenProxyLessTask extends BaseTaskInput {
  type: "PopularCaptchaInvisibleTokenProxyLess";
}

/**
 * Standard API keys must provide a non-empty `rqdata` (docs/DECISIONS.md D-007).
 * Partner-tier API keys may omit `rqdata`.
 */
export interface PopularCaptchaEnterpriseTokenTask extends BaseTaskInput {
  type: "PopularCaptchaEnterpriseToken";
  proxy: ProxyInput;
  rqdata?: string;
}

/**
 * Standard API keys must provide a non-empty `rqdata` (docs/DECISIONS.md D-007).
 * Partner-tier API keys may omit `rqdata`.
 */
export interface PopularCaptchaEnterpriseInvisibleTokenTask extends BaseTaskInput {
  type: "PopularCaptchaEnterpriseInvisibleToken";
  proxy: ProxyInput;
  rqdata?: string;
}

/** Discriminated union covering all 6 Solvemoor task types. */
export type TaskInput =
  | PopularCaptchaTokenTask
  | PopularCaptchaTokenProxyLessTask
  | PopularCaptchaInvisibleTokenTask
  | PopularCaptchaInvisibleTokenProxyLessTask
  | PopularCaptchaEnterpriseTokenTask
  | PopularCaptchaEnterpriseInvisibleTokenTask;

/** Response returned by `POST /createTask`. */
export interface CreateTaskResponse {
  errorId: 0;
  taskId: string;
  requestId: string;
}

/** Solved captcha token payload returned when `status === "ready"`. */
export interface TaskSolution {
  /** Solved captcha token. Never logged by the SDK. */
  token: string;
  /** Worker User-Agent paired with the token, when reported. */
  userAgent?: string;
}

export interface ProcessingTaskResult {
  errorId: 0;
  taskId: string;
  status: "processing";
  requestId: string;
}

export interface ReadyTaskResult {
  errorId: 0;
  taskId: string;
  status: "ready";
  solution: TaskSolution;
  /** Charged USD amount as JSON number (up to 8 decimal places per OpenAPI). */
  cost: number;
  /** Exact decimal string extracted from raw JSON without IEEE-754 float drift. */
  costDecimal: string;
  /** Optional creation timestamp if reported by the server. */
  createTime?: number;
  /** Optional completion timestamp if reported by the server. */
  endTime?: number;
  requestId: string;
}

export interface FailedTaskResult {
  errorId: 1;
  taskId: string;
  status: "failed";
  errorCode: string;
  /** English catalog description (server-supplied or mapped from local catalog). */
  errorDescription: string;
  cost: 0;
  costDecimal: "0";
  requestId: string;
}

/** Discriminated union returned by `POST /getTaskResult`. */
export type TaskResult = ProcessingTaskResult | ReadyTaskResult | FailedTaskResult;

/** Response returned by `POST /getBalance`. */
export interface BalanceResponse {
  errorId: 0;
  /** Available USD balance as JSON number (up to 8 decimal places per OpenAPI). */
  balance: number;
  /** Exact decimal string extracted from raw JSON for exact ledger arithmetic. */
  balanceDecimal: string;
  /** Currently enabled task type prices in USD. Disabled types are omitted. */
  prices: Partial<Record<TaskType, number>>;
  /** Exact decimal string map of currently enabled task type prices. */
  pricesDecimal: Partial<Record<TaskType, string>>;
  requestId: string;
}

/** Alias matching spec naming. */
export type BalanceResult = BalanceResponse;

/** Single price entry from `GET /api/public/prices`. */
export interface PublicPriceItem {
  type: TaskType;
  price_usd: number | null;
  /** Exact decimal string representation of `price_usd`, or null when disabled. */
  price_usd_decimal: string | null;
  proxy_required: boolean;
  invisible: boolean;
  enterprise: boolean;
  enabled: boolean;
}

/** Response returned by `GET /api/public/prices`. */
export interface PublicPricesResponse {
  items: PublicPriceItem[];
  updated_at: string | null;
  requestId: string;
}

/** Single 24-hour stats entry from `GET /api/public/stats`. */
export interface PublicStatsItem {
  type: TaskType;
  samples: number;
  success_rate: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
}

/** Response returned by `GET /api/public/stats`. */
export interface PublicStatsResponse {
  window: "24h";
  items: PublicStatsItem[];
  requestId: string;
}

/** Result returned by the high-level `solve()` helper. */
export interface SolvedTask {
  taskId: string;
  solution: TaskSolution;
  cost: number;
  costDecimal: string;
  elapsedMs: number;
  requestId: string;
}

export interface PollTickInfo {
  taskId: string;
  attempt: number;
  elapsedMs: number;
}

export interface RequestOptions {
  /** Optional AbortSignal to cancel the HTTP request. */
  signal?: AbortSignal;
  /** Override per-HTTP-request timeout in milliseconds. */
  timeoutMs?: number;
}

export interface SolveOptions extends RequestOptions {
  /**
   * Overall deadline for `solve()` in milliseconds.
   * Defaults to `client.solveTimeoutMs` (120_000 ms).
   * Note: `timeoutMs` on `SolveOptions` also acts as the overall solve deadline
   * when `solveTimeoutMs` is omitted.
   */
  solveTimeoutMs?: number;
  /** Initial delay before the first `getTaskResult` poll in milliseconds. Defaults to `pollIntervalMs`. */
  initialDelayMs?: number;
  /** Base polling interval in milliseconds. Defaults to 1_500. */
  pollIntervalMs?: number;
  /** Maximum adaptive polling interval cap in milliseconds. Defaults to 5_000. */
  maxPollIntervalMs?: number;
  /** Optional callback invoked on each `processing` poll tick (never receives secrets). */
  onPoll?: (info: PollTickInfo) => void;
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface SolvemoorClientOptions {
  /**
   * Solvemoor API key (`sm_live_...`).
   * Falls back to `process.env.SOLVEMOOR_API_KEY` when available.
   * Optional only if you exclusively call unauthenticated public endpoints (`getPublicPrices`, `getPublicStats`).
   */
  apiKey?: string;
  /** Base URL for Solvemoor API. Defaults to `https://api.solvemoor.com`. */
  baseUrl?: string;
  /** Per-HTTP-request timeout in milliseconds. Defaults to 30_000. */
  timeoutMs?: number;
  /** Initial delay before first poll in `solve()` (ms). Defaults to `pollIntervalMs` (1_500). */
  initialDelayMs?: number;
  /** Base polling interval in milliseconds for `solve()`. Defaults to 1_500. */
  pollIntervalMs?: number;
  /** Maximum adaptive polling interval cap in milliseconds. Defaults to 5_000. */
  maxPollIntervalMs?: number;
  /** Default overall deadline for `solve()` in milliseconds. Defaults to 120_000. */
  solveTimeoutMs?: number;
  /**
   * Maximum retries for idempotent calls (`getTaskResult`, `getBalance`, public GETs)
   * and guaranteed pre-hold rejections (429 / 503) on `createTask`. Defaults to 3.
   */
  maxRetries?: number;
  /**
   * NEVER enabled by default: retrying `createTask` after an ambiguous error
   * (network disconnect, timeout, 500, 502, 504) can create duplicate tasks and
   * double-hold balance because `/createTask` has no Idempotency-Key.
   * Defaults to `false`.
   */
  retryCreateTaskOnAmbiguousError?: boolean;
  /** Custom `fetch` implementation (for proxies, custom dispatchers, or testing). */
  fetch?: FetchLike;
  /** Optional suffix appended to the SDK User-Agent header (never include secrets). */
  userAgent?: string;
  /** Allow plain `http://` URLs for non-localhost hosts. Defaults to `false`. */
  allowInsecureHttp?: boolean;
  /** Explicitly opt in to running in a browser-like environment. Defaults to `false`. */
  dangerouslyAllowBrowser?: boolean;
}
