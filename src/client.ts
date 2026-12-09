import { extractJsonNumbers, makeJsonPath } from "./decimal.js";
import {
  AbortError,
  AuthError,
  NetworkError,
  SolveError,
  SolvemoorError,
  TimeoutError,
  ValidationError,
  createApiError,
  lookupErrorDescription,
  parseRetryAfterSeconds,
} from "./errors.js";
import {
  computePollDelayMs,
  computeRetryDelayMs,
  createAbortError,
  createLinkedAbortSignal,
  sleep,
} from "./polling.js";
import { maskApiKey, redactSecrets } from "./redact.js";
import {
  type BalanceResponse,
  type CreateTaskResponse,
  type FetchLike,
  type PublicPriceItem,
  type PublicPricesResponse,
  type PublicStatsItem,
  type PublicStatsResponse,
  type RequestOptions,
  type SolveOptions,
  type SolvedTask,
  type SolvemoorClientOptions,
  type TaskInput,
  type TaskResult,
  type TaskType,
} from "./types.js";
import {
  MAX_CLIENT_BODY_BYTES,
  isTaskType,
  validateBaseUrl,
  validateTaskInput,
} from "./validation.js";

export const DEFAULT_BASE_URL = "https://api.solvemoor.com";
export const SDK_VERSION = "0.1.1";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_POLL_INTERVAL_MS = 1_500;
const DEFAULT_MAX_POLL_INTERVAL_MS = 5_000;
const DEFAULT_SOLVE_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_RETRIES = 3;

interface RawErrorPayload {
  errorId?: number;
  errorCode?: string;
  errorDescription?: string;
  requestId?: string;
}

interface HttpJsonResult<T> {
  data: T;
  rawText: string;
  requestId: string;
}

/**
 * Official Solvemoor Client API client.
 *
 * - Zero runtime dependencies; targets Node.js >= 18, Bun, Deno, and Edge runtimes.
 * - Keeps `apiKey` in a private ECMAScript field (`#apiKey`) and redacts secrets from errors/logs.
 * - Never auto-retries `createTask` on ambiguous errors (network drop, timeout, 500, 502, 504)
 *   to prevent duplicate tasks and double-held balance.
 */
export class SolvemoorClient {
  readonly #apiKey: string | undefined;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly initialDelayMs: number;
  readonly pollIntervalMs: number;
  readonly maxPollIntervalMs: number;
  readonly solveTimeoutMs: number;
  readonly maxRetries: number;
  readonly retryCreateTaskOnAmbiguousError: boolean;
  readonly #fetchImpl: FetchLike;
  readonly #userAgent: string;

  constructor(options: SolvemoorClientOptions = {}) {
    if (isBrowserEnvironment() && !options.dangerouslyAllowBrowser) {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_FIELD",
        errorDescription:
          "SolvemoorClient should not run in a browser because it would expose your clientKey (api.solvemoor.com also disables CORS). Set dangerouslyAllowBrowser: true only if you understand the risk.",
      });
    }

    const envKey = readEnvApiKey();
    const rawKey = options.apiKey !== undefined ? options.apiKey : envKey;
    const trimmedKey = rawKey !== undefined ? rawKey.trim() : undefined;
    this.#apiKey = trimmedKey && trimmedKey.length > 0 ? trimmedKey : undefined;

    this.baseUrl = validateBaseUrl(
      options.baseUrl ?? DEFAULT_BASE_URL,
      options.allowInsecureHttp ?? false,
    );
    this.timeoutMs = validatePositiveNumber(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, "timeoutMs");
    this.pollIntervalMs = validatePositiveNumber(
      options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
      "pollIntervalMs",
    );
    this.initialDelayMs =
      options.initialDelayMs !== undefined
        ? validateNonNegativeNumber(options.initialDelayMs, "initialDelayMs")
        : this.pollIntervalMs;
    this.maxPollIntervalMs = Math.max(
      this.pollIntervalMs,
      validatePositiveNumber(
        options.maxPollIntervalMs ?? DEFAULT_MAX_POLL_INTERVAL_MS,
        "maxPollIntervalMs",
      ),
    );
    this.solveTimeoutMs = validatePositiveNumber(
      options.solveTimeoutMs ?? DEFAULT_SOLVE_TIMEOUT_MS,
      "solveTimeoutMs",
    );
    this.maxRetries = validateNonNegativeInteger(
      options.maxRetries ?? DEFAULT_MAX_RETRIES,
      "maxRetries",
    );
    this.retryCreateTaskOnAmbiguousError = options.retryCreateTaskOnAmbiguousError ?? false;

    const resolvedFetch = options.fetch ?? globalThis.fetch;
    if (typeof resolvedFetch !== "function") {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_FIELD",
        errorDescription:
          "No global fetch implementation found. Use Node.js >= 18 or provide options.fetch.",
      });
    }
    this.#fetchImpl = resolvedFetch;

    const uaSuffix = options.userAgent?.trim();
    this.#userAgent = uaSuffix
      ? `solvemoor-sdk-ts/${SDK_VERSION} ${uaSuffix}`
      : `solvemoor-sdk-ts/${SDK_VERSION}`;
  }

  /**
   * Submits a new captcha task via `POST /createTask`.
   *
   * Automatically retries only guaranteed pre-hold rejections (HTTP 429 / 503 catalog codes)
   * while honoring `Retry-After`. Never auto-retries ambiguous failures (network errors,
   * timeouts, 500, 502, 504) unless `retryCreateTaskOnAmbiguousError: true`.
   */
  async createTask(task: TaskInput, options?: RequestOptions): Promise<CreateTaskResponse> {
    return this.#createTaskInternal(task, options);
  }

  async #createTaskInternal(
    task: TaskInput,
    options?: RequestOptions,
    deadlineMs?: number,
  ): Promise<CreateTaskResponse> {
    const apiKey = this.#requireApiKey();
    validateTaskInput(task);

    const payload = {
      clientKey: apiKey,
      task,
    };

    const extraSecrets = collectTaskSecrets(apiKey, task);
    const body = JSON.stringify(payload);
    if (utf8ByteLength(body) > MAX_CLIENT_BODY_BYTES) {
      throw new ValidationError({
        errorCode: "ERROR_PAYLOAD_TOO_LARGE",
        errorDescription: `The request body exceeds the ${MAX_CLIENT_BODY_BYTES}-byte limit.`,
      });
    }

    const res = await this.#requestWithRetry<{ errorId: number; taskId?: string }>({
      method: "POST",
      path: "/createTask",
      body,
      idempotent: false,
      extraSecrets,
      options,
      deadlineMs,
    });

    if (res.data.errorId !== 0 || typeof res.data.taskId !== "string" || res.data.taskId === "") {
      throw createApiError({
        errorCode: "ERROR_INTERNAL",
        errorDescription: "Unexpected /createTask response payload from server.",
        httpStatus: 200,
        requestId: res.requestId,
      });
    }

    return {
      errorId: 0,
      taskId: res.data.taskId,
      requestId: res.requestId,
    };
  }

  /**
   * Polls a single task result via `POST /getTaskResult`.
   *
   * Returns a discriminated union (`processing` | `ready` | `failed`).
   * Note that a failed task returns HTTP 200 with `errorId: 1`, `status: "failed"`,
   * `errorCode`, and `cost: 0`.
   */
  async getTaskResult(taskId: string, options?: RequestOptions): Promise<TaskResult> {
    return this.#getTaskResultInternal(taskId, options);
  }

  async #getTaskResultInternal(
    taskId: string,
    options?: RequestOptions,
    deadlineMs?: number,
  ): Promise<TaskResult> {
    const apiKey = this.#requireApiKey();
    const trimmedId = typeof taskId === "string" ? taskId.trim() : "";
    if (trimmedId === "") {
      throw new ValidationError({
        errorCode: "ERROR_MISSING_FIELD",
        errorDescription: "A required field is missing. Field: taskId.",
        field: "taskId",
      });
    }

    const body = JSON.stringify({
      clientKey: apiKey,
      taskId: trimmedId,
    });

    const res = await this.#requestWithRetry<{
      errorId?: number;
      taskId?: string;
      status?: string;
      solution?: { token?: string; userAgent?: string };
      cost?: number;
      createTime?: number;
      endTime?: number;
      errorCode?: string;
      errorDescription?: string;
    }>({
      method: "POST",
      path: "/getTaskResult",
      body,
      idempotent: true,
      extraSecrets: [apiKey],
      options,
      deadlineMs,
    });

    const data = res.data;
    const resolvedTaskId = typeof data.taskId === "string" && data.taskId ? data.taskId : trimmedId;

    if (data.status === "processing") {
      return {
        errorId: 0,
        taskId: resolvedTaskId,
        status: "processing",
        requestId: res.requestId,
      };
    }

    if (data.status === "ready") {
      if (!data.solution || typeof data.solution.token !== "string") {
        throw createApiError({
          errorCode: "ERROR_INTERNAL",
          errorDescription: "Ready task result is missing solution.token.",
          httpStatus: 200,
          requestId: res.requestId,
          taskId: resolvedTaskId,
        });
      }
      const rawNumbers = extractJsonNumbers(res.rawText);
      const costNumber = typeof data.cost === "number" ? data.cost : 0;
      const costDecimal = rawNumbers.get(makeJsonPath("cost")) ?? String(costNumber);

      const result: TaskResult = {
        errorId: 0,
        taskId: resolvedTaskId,
        status: "ready",
        solution: {
          token: data.solution.token,
          ...(data.solution.userAgent !== undefined ? { userAgent: data.solution.userAgent } : {}),
        },
        cost: costNumber,
        costDecimal,
        ...(typeof data.createTime === "number" ? { createTime: data.createTime } : {}),
        ...(typeof data.endTime === "number" ? { endTime: data.endTime } : {}),
        requestId: res.requestId,
      };
      return result;
    }

    if (data.status === "failed") {
      const errorCode =
        typeof data.errorCode === "string" && data.errorCode.trim() !== ""
          ? data.errorCode
          : "ERROR_WORKER_FAILURE";
      const errorDescription =
        typeof data.errorDescription === "string" && data.errorDescription.trim() !== ""
          ? redactSecrets(data.errorDescription)
          : lookupErrorDescription(errorCode) ?? `Task failed with error code ${errorCode}.`;

      return {
        errorId: 1,
        taskId: resolvedTaskId,
        status: "failed",
        errorCode,
        errorDescription,
        cost: 0,
        costDecimal: "0",
        requestId: res.requestId,
      };
    }

    throw createApiError({
      errorCode: data.errorCode ?? "ERROR_INTERNAL",
      errorDescription: data.errorDescription ?? "Unexpected /getTaskResult response payload.",
      httpStatus: 200,
      requestId: res.requestId,
      taskId: resolvedTaskId,
    });
  }

  /**
   * Retrieves the available USD balance and enabled task prices via `POST /getBalance`.
   * Provides both OpenAPI JSON `number` values and exact `balanceDecimal` / `pricesDecimal` strings.
   */
  async getBalance(options?: RequestOptions): Promise<BalanceResponse> {
    const apiKey = this.#requireApiKey();
    const body = JSON.stringify({ clientKey: apiKey });

    const res = await this.#requestWithRetry<{
      errorId?: number;
      balance?: number;
      prices?: Record<string, number>;
    }>({
      method: "POST",
      path: "/getBalance",
      body,
      idempotent: true,
      extraSecrets: [apiKey],
      options,
    });

    if (res.data.errorId !== 0 || typeof res.data.balance !== "number") {
      throw createApiError({
        errorCode: "ERROR_INTERNAL",
        errorDescription: "Unexpected /getBalance response payload from server.",
        httpStatus: 200,
        requestId: res.requestId,
      });
    }

    const rawNumbers = extractJsonNumbers(res.rawText);
    const balanceDecimal = rawNumbers.get(makeJsonPath("balance")) ?? String(res.data.balance);

    const prices: Partial<Record<TaskType, number>> = {};
    const pricesDecimal: Partial<Record<TaskType, string>> = {};

    if (res.data.prices && typeof res.data.prices === "object") {
      for (const [key, val] of Object.entries(res.data.prices)) {
        if (isTaskType(key) && typeof val === "number") {
          prices[key] = val;
          pricesDecimal[key] = rawNumbers.get(makeJsonPath("prices", key)) ?? String(val);
        }
      }
    }

    return {
      errorId: 0,
      balance: res.data.balance,
      balanceDecimal,
      prices,
      pricesDecimal,
      requestId: res.requestId,
    };
  }

  /**
   * Fetches published task prices via unauthenticated `GET /api/public/prices`.
   */
  async getPublicPrices(options?: RequestOptions): Promise<PublicPricesResponse> {
    const res = await this.#requestWithRetry<{
      items?: Array<{
        type: TaskType;
        price_usd: number | null;
        proxy_required: boolean;
        invisible: boolean;
        enterprise: boolean;
        enabled: boolean;
      }>;
      updated_at?: string | null;
    }>({
      method: "GET",
      path: "/api/public/prices",
      idempotent: true,
      extraSecrets: [],
      options,
    });

    if (!Array.isArray(res.data.items)) {
      throw createApiError({
        errorCode: "ERROR_INTERNAL",
        errorDescription: "Unexpected /api/public/prices response payload from server.",
        httpStatus: 200,
        requestId: res.requestId,
      });
    }

    const rawNumbers = extractJsonNumbers(res.rawText);
    const items: PublicPriceItem[] = res.data.items.map((item, idx) => ({
      type: item.type,
      price_usd: item.price_usd,
      price_usd_decimal:
        item.price_usd === null
          ? null
          : rawNumbers.get(makeJsonPath("items", idx, "price_usd")) ?? String(item.price_usd),
      proxy_required: Boolean(item.proxy_required),
      invisible: Boolean(item.invisible),
      enterprise: Boolean(item.enterprise),
      enabled: Boolean(item.enabled),
    }));

    return {
      items,
      updated_at: res.data.updated_at ?? null,
      requestId: res.requestId,
    };
  }

  /**
   * Fetches real 24-hour task statistics via unauthenticated `GET /api/public/stats`.
   * Preserves `null` metrics when sample counts are below the server threshold.
   */
  async getPublicStats(options?: RequestOptions): Promise<PublicStatsResponse> {
    const res = await this.#requestWithRetry<{
      window?: string;
      items?: PublicStatsItem[];
    }>({
      method: "GET",
      path: "/api/public/stats",
      idempotent: true,
      extraSecrets: [],
      options,
    });

    if (!Array.isArray(res.data.items)) {
      throw createApiError({
        errorCode: "ERROR_INTERNAL",
        errorDescription: "Unexpected /api/public/stats response payload from server.",
        httpStatus: 200,
        requestId: res.requestId,
      });
    }

    return {
      window: "24h",
      items: res.data.items.map((item) => ({
        type: item.type,
        samples: item.samples,
        success_rate: item.success_rate ?? null,
        p50_ms: item.p50_ms ?? null,
        p95_ms: item.p95_ms ?? null,
      })),
      requestId: res.requestId,
    };
  }

  /**
   * End-to-end helper: creates a task and polls with adaptive backoff until `ready` or `failed`.
   *
   * - Stops immediately on terminal `status: "failed"`, throwing `SolveError` (`TaskFailedError`).
   * - Respects `AbortSignal` both in flight and while waiting between poll ticks.
   * - Clamps each poll HTTP request timeout to the remaining solve deadline.
   */
  async solve(task: TaskInput, options: SolveOptions = {}): Promise<SolvedTask> {
    const signal = options.signal;
    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }

    const totalTimeoutMs = validatePositiveNumber(
      options.solveTimeoutMs ?? options.timeoutMs ?? this.solveTimeoutMs,
      "solveTimeoutMs",
    );
    const pollIntervalMs = validatePositiveNumber(
      options.pollIntervalMs ?? this.pollIntervalMs,
      "pollIntervalMs",
    );
    const initialDelayMs =
      options.initialDelayMs !== undefined
        ? validateNonNegativeNumber(options.initialDelayMs, "initialDelayMs")
        : options.pollIntervalMs !== undefined
          ? pollIntervalMs
          : this.initialDelayMs;
    const maxPollIntervalMs = Math.max(
      pollIntervalMs,
      validatePositiveNumber(
        options.maxPollIntervalMs ?? this.maxPollIntervalMs,
        "maxPollIntervalMs",
      ),
    );

    const startTime = Date.now();
    const deadline = startTime + totalTimeoutMs;

    const createRemaining = deadline - Date.now();
    if (createRemaining <= 0) {
      throw new TimeoutError({
        errorCode: "SDK_TIMEOUT",
        errorDescription: `Solve timed out after ${totalTimeoutMs}ms before task creation.`,
      });
    }

    const created = await this.#createTaskInternal(task, {
      signal,
      timeoutMs: Math.min(this.timeoutMs, createRemaining),
    }, deadline);

    const taskId = created.taskId;
    let attempt = 0;

    if (initialDelayMs > 0) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new TimeoutError({
          errorCode: "SDK_TIMEOUT",
          errorDescription: `Solve timed out after ${totalTimeoutMs}ms waiting for task result.`,
          taskId,
          requestId: created.requestId,
        });
      }
      await sleep(Math.min(initialDelayMs, remaining), signal);
    }

    while (true) {
      if (signal?.aborted) {
        throw createAbortError(signal.reason);
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new TimeoutError({
          errorCode: "SDK_TIMEOUT",
          errorDescription: `Solve timed out after ${totalTimeoutMs}ms waiting for task result.`,
          taskId,
          requestId: created.requestId,
        });
      }

      attempt++;
      const result = await this.#getTaskResultInternal(taskId, {
        signal,
        timeoutMs: Math.min(this.timeoutMs, remaining),
      }, deadline);

      if (result.status === "ready") {
        return {
          taskId: result.taskId,
          solution: result.solution,
          cost: result.cost,
          costDecimal: result.costDecimal,
          elapsedMs: Math.max(0, Date.now() - startTime),
          requestId: result.requestId,
        };
      }

      if (result.status === "failed") {
        const err = createApiError({
          errorCode: result.errorCode,
          errorDescription: result.errorDescription,
          httpStatus: 200,
          requestId: result.requestId,
          taskId: result.taskId,
        });
        if (err instanceof SolveError) {
          throw err;
        }
        throw new SolveError({
          errorCode: result.errorCode,
          errorDescription: result.errorDescription,
          httpStatus: 200,
          requestId: result.requestId,
          taskId: result.taskId,
        });
      }

      options.onPoll?.({
        taskId,
        attempt,
        elapsedMs: Math.max(0, Date.now() - startTime),
      });

      const afterPollRemaining = deadline - Date.now();
      if (afterPollRemaining <= 0) {
        throw new TimeoutError({
          errorCode: "SDK_TIMEOUT",
          errorDescription: `Solve timed out after ${totalTimeoutMs}ms waiting for task result.`,
          taskId,
          requestId: result.requestId,
        });
      }

      const nextDelay = computePollDelayMs(attempt, pollIntervalMs, maxPollIntervalMs);
      await sleep(Math.min(nextDelay, afterPollRemaining), signal);
    }
  }

  /** Safe JSON representation — never exposes `apiKey`. */
  toJSON(): Record<string, unknown> {
    return {
      baseUrl: this.baseUrl,
      apiKey: maskApiKey(this.#apiKey),
      timeoutMs: this.timeoutMs,
      pollIntervalMs: this.pollIntervalMs,
      maxPollIntervalMs: this.maxPollIntervalMs,
      solveTimeoutMs: this.solveTimeoutMs,
      maxRetries: this.maxRetries,
    };
  }

  /** Safe Node.js `util.inspect` representation — never exposes `apiKey`. */
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `SolvemoorClient { baseUrl: ${JSON.stringify(this.baseUrl)}, apiKey: ${JSON.stringify(maskApiKey(this.#apiKey))} }`;
  }

  #requireApiKey(): string {
    if (!this.#apiKey) {
      throw new AuthError({
        errorCode: "ERROR_KEY_DOES_NOT_EXIST",
        errorDescription:
          "Missing Solvemoor API key. Pass apiKey to SolvemoorClient or set SOLVEMOOR_API_KEY.",
        httpStatus: 401,
      });
    }
    return this.#apiKey;
  }

  async #requestWithRetry<T>(params: {
    method: "GET" | "POST";
    path: string;
    body?: string;
    idempotent: boolean;
    extraSecrets: ReadonlyArray<string | undefined>;
    options?: RequestOptions;
    deadlineMs?: number;
  }): Promise<HttpJsonResult<T>> {
    const requestTimeoutMs = validatePositiveNumber(
      params.options?.timeoutMs ?? this.timeoutMs,
      "timeoutMs",
    );
    const signal = params.options?.signal;
    const operationDeadline =
      params.deadlineMs ?? Date.now() + requestTimeoutMs * (this.maxRetries + 1);

    let attempt = 0;
    while (true) {
      if (signal?.aborted) {
        throw createAbortError(signal.reason);
      }

      const remainingForAttempt = operationDeadline - Date.now();
      if (remainingForAttempt <= 0) {
        throw new TimeoutError({
          errorCode: "SDK_TIMEOUT",
          errorDescription: `Operation deadline exceeded before calling ${params.path}.`,
        });
      }

      try {
        return await this.#sendOnce<T>({
          method: params.method,
          path: params.path,
          body: params.body,
          timeoutMs: Math.min(requestTimeoutMs, remainingForAttempt),
          signal,
          extraSecrets: params.extraSecrets,
        });
      } catch (err) {
        if (err instanceof AbortError) {
          throw err;
        }

        const canRetry =
          attempt < this.maxRetries &&
          shouldRetryError(err, params.idempotent, this.retryCreateTaskOnAmbiguousError);

        if (!canRetry) {
          throw err;
        }

        attempt++;
        const retryAfterSeconds =
          err instanceof SolvemoorError ? err.retryAfterSeconds : undefined;
        const delayMs = computeRetryDelayMs(attempt, retryAfterSeconds);
        const remainingBudget = operationDeadline - Date.now();
        // Never overshoot the caller's deadline or retry earlier than Retry-After.
        if (remainingBudget <= 0 || delayMs >= remainingBudget) {
          throw err;
        }
        await sleep(delayMs, signal);
      }
    }
  }

  async #sendOnce<T>(params: {
    method: "GET" | "POST";
    path: string;
    body?: string;
    timeoutMs: number;
    signal?: AbortSignal;
    extraSecrets: ReadonlyArray<string | undefined>;
  }): Promise<HttpJsonResult<T>> {
    const url = `${this.baseUrl}${params.path}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.#userAgent,
    };
    if (params.method === "POST") {
      headers["Content-Type"] = "application/json; charset=utf-8";
    }

    const linked = createLinkedAbortSignal(params.timeoutMs, params.signal);
    let response: Response;
    try {
      response = await this.#fetchImpl(url, {
        method: params.method,
        headers,
        body: params.body,
        signal: linked.signal,
      });
    } catch (err) {
      if (params.signal?.aborted) {
        throw createAbortError(params.signal.reason);
      }
      if (linked.didTimeout()) {
        throw new TimeoutError({
          errorCode: "SDK_TIMEOUT",
          errorDescription: `HTTP request to ${params.path} timed out after ${params.timeoutMs}ms.`,
          retryable: false,
          safeToRetryCreateTask: false,
        });
      }
      const rawMessage = err instanceof Error ? err.message : String(err);
      throw new NetworkError({
        errorCode: "SDK_NETWORK_ERROR",
        errorDescription: redactSecrets(
          `Network error calling ${params.path}: ${rawMessage}`,
          params.extraSecrets,
        ),
        retryable: true,
        safeToRetryCreateTask: false,
      });
    } finally {
      linked.cleanup();
    }

    const headerRequestId = response.headers.get("x-request-id")?.trim() ?? "";
    const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get("retry-after"));

    let rawText: string;
    try {
      rawText = await response.text();
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      throw new NetworkError({
        errorCode: "SDK_NETWORK_ERROR",
        errorDescription: redactSecrets(
          `Failed reading response body from ${params.path}: ${rawMessage}`,
          params.extraSecrets,
        ),
        httpStatus: response.status,
        requestId: headerRequestId || undefined,
        retryable: true,
        safeToRetryCreateTask: false,
      });
    }

    let parsed: unknown;
    try {
      parsed = rawText.length > 0 ? JSON.parse(rawText) : {};
    } catch {
      if (!response.ok) {
        throw createApiError({
          errorCode: mapStatusToFallbackCode(response.status),
          errorDescription: `HTTP ${response.status} response from ${params.path} was not valid JSON.`,
          httpStatus: response.status,
          requestId: headerRequestId || undefined,
          retryAfterSeconds,
        });
      }
      throw createApiError({
        errorCode: "ERROR_INTERNAL",
        errorDescription: `Server returned invalid JSON from ${params.path}.`,
        httpStatus: response.status,
        requestId: headerRequestId || undefined,
      });
    }

    if (!response.ok) {
      const errBody = (parsed && typeof parsed === "object" ? parsed : {}) as RawErrorPayload;
      const requestId =
        (typeof errBody.requestId === "string" && errBody.requestId.trim() !== ""
          ? errBody.requestId.trim()
          : headerRequestId) || undefined;
      const errorCode =
        typeof errBody.errorCode === "string" && errBody.errorCode.trim() !== ""
          ? errBody.errorCode.trim()
          : mapStatusToFallbackCode(response.status);
      const errorDescription =
        typeof errBody.errorDescription === "string" && errBody.errorDescription.trim() !== ""
          ? redactSecrets(errBody.errorDescription, params.extraSecrets)
          : undefined;

      throw createApiError({
        errorCode,
        errorDescription,
        httpStatus: response.status,
        requestId,
        retryAfterSeconds,
      });
    }

    return {
      data: parsed as T,
      rawText,
      requestId: headerRequestId,
    };
  }
}

function shouldRetryError(
  err: unknown,
  idempotent: boolean,
  retryCreateTaskOnAmbiguousError: boolean,
): boolean {
  if (!(err instanceof SolvemoorError)) {
    return false;
  }
  if (idempotent) {
    return err.retryable || err instanceof NetworkError;
  }
  if (err.safeToRetryCreateTask) {
    return true;
  }
  if (retryCreateTaskOnAmbiguousError) {
    return err.retryable || err instanceof NetworkError || err instanceof TimeoutError;
  }
  return false;
}

function mapStatusToFallbackCode(status: number): string {
  switch (status) {
    case 400:
      return "ERROR_INVALID_FIELD";
    case 401:
      return "ERROR_KEY_DOES_NOT_EXIST";
    case 402:
      return "ERROR_ZERO_BALANCE";
    case 403:
      return "ERROR_BLOCKED";
    case 404:
      return "ERROR_NOT_FOUND";
    case 405:
      return "ERROR_METHOD_NOT_ALLOWED";
    case 410:
      return "ERROR_TASK_EXPIRED";
    case 413:
      return "ERROR_PAYLOAD_TOO_LARGE";
    case 415:
      return "ERROR_UNSUPPORTED_MEDIA_TYPE";
    case 429:
      return "ERROR_RATE_LIMITED";
    case 503:
      return "ERROR_SERVICE_OVERLOADED";
    case 504:
      return "ERROR_GATEWAY_TIMEOUT";
    default:
      return "ERROR_INTERNAL";
  }
}

function collectTaskSecrets(apiKey: string, task: TaskInput): string[] {
  const secrets: string[] = [apiKey];
  if (task.rqdata) {
    secrets.push(task.rqdata);
  }
  const maybeProxy = (task as { proxy?: unknown }).proxy;
  if (typeof maybeProxy === "string" && maybeProxy.length > 0) {
    secrets.push(maybeProxy);
  } else if (maybeProxy && typeof maybeProxy === "object") {
    const p = maybeProxy as { password?: unknown; username?: unknown };
    if (typeof p.password === "string" && p.password.length > 0) {
      secrets.push(p.password);
    }
  }
  return secrets;
}

function readEnvApiKey(): string | undefined {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return g.process?.env?.SOLVEMOOR_API_KEY;
}

function isBrowserEnvironment(): boolean {
  const g = globalThis as { window?: unknown; document?: unknown };
  return typeof g.window !== "undefined" && typeof g.document !== "undefined";
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function validatePositiveNumber(value: number, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription: `${field} must be a positive finite number. Field: ${field}.`,
      field,
    });
  }
  return value;
}

function validateNonNegativeNumber(value: number, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription: `${field} must be a non-negative finite number. Field: ${field}.`,
      field,
    });
  }
  return value;
}

function validateNonNegativeInteger(value: number, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription: `${field} must be a non-negative integer. Field: ${field}.`,
      field,
    });
  }
  return value;
}
