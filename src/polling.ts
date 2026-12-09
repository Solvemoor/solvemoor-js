import { AbortError } from "./errors.js";

/**
 * Computes adaptive poll delay with ±15% jitter to avoid thundering herds.
 * Formula: min(maxIntervalMs, baseIntervalMs * 1.35^(attempt - 1)) * (0.85..1.15)
 */
export function computePollDelayMs(
  attempt: number,
  baseIntervalMs: number,
  maxIntervalMs: number,
  randomFn: () => number = Math.random,
): number {
  const safeBase = Math.max(10, baseIntervalMs);
  const safeMax = Math.max(safeBase, maxIntervalMs);
  const raw = Math.min(safeMax, safeBase * Math.pow(1.35, Math.max(0, attempt - 1)));
  const jitterFactor = 0.85 + randomFn() * 0.3;
  return Math.max(10, Math.round(raw * jitterFactor));
}

/**
 * Computes retry backoff delay in milliseconds, honoring `Retry-After` if provided.
 */
export function computeRetryDelayMs(
  retryNumber: number,
  retryAfterSeconds: number | undefined,
  randomFn: () => number = Math.random,
): number {
  if (retryAfterSeconds !== undefined && Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
    return retryAfterSeconds * 1000;
  }
  const base = Math.min(10_000, 500 * Math.pow(2, Math.max(0, retryNumber - 1)));
  const jitterFactor = 0.85 + randomFn() * 0.3;
  return Math.round(base * jitterFactor);
}

/**
 * Abortable sleep that clears its timer immediately upon `signal` abort.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(createAbortError(signal?.reason));
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface LinkedSignalHandle {
  readonly signal: AbortSignal;
  readonly didTimeout: () => boolean;
  readonly cleanup: () => void;
}

/**
 * Links an optional external `AbortSignal` with a per-request timeout without
 * requiring `AbortSignal.any` (preserving Node 18 compatibility).
 */
export function createLinkedAbortSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): LinkedSignalHandle {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(externalSignal?.reason);
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  if (Number.isFinite(timeoutMs) && timeoutMs > 0 && !controller.signal.aborted) {
    timer = setTimeout(() => {
      timedOut = true;
      if (!controller.signal.aborted) {
        controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export function createAbortError(cause?: unknown): AbortError {
  return new AbortError({
    errorCode: "SDK_ABORTED",
    errorDescription: "The operation was aborted by the caller.",
    retryable: false,
    safeToRetryCreateTask: false,
    cause,
  });
}
