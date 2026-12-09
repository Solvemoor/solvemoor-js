import { ValidationError } from "./errors.js";
import {
  TASK_TYPES,
  type ProxyInput,
  type ProxyObject,
  type TaskInput,
  type TaskType,
} from "./types.js";

export const MAX_WEBSITE_URL_LENGTH = 2048;
export const MAX_WEBSITE_KEY_LENGTH = 64;
export const MAX_USER_AGENT_LENGTH = 512;
export const MAX_CLIENT_BODY_BYTES = 262_144; // 256 KiB

const TASK_TYPE_SET: ReadonlySet<string> = new Set<string>(TASK_TYPES);

const PROXY_REQUIRED_SET: ReadonlySet<TaskType> = new Set<TaskType>([
  "PopularCaptchaToken",
  "PopularCaptchaInvisibleToken",
  "PopularCaptchaEnterpriseToken",
  "PopularCaptchaEnterpriseInvisibleToken",
]);

const VALID_PROXY_SCHEMES: ReadonlySet<string> = new Set(["http", "https", "socks5"]);

// Matches standard UUIDs (with or without hyphens/braces/urn prefix), mirroring google/uuid.Parse.
const UUID_PATTERN =
  /^(?:urn:uuid:)?\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i;

export function isTaskType(value: string): value is TaskType {
  return TASK_TYPE_SET.has(value);
}

export function isProxyRequiredTaskType(type: TaskType): boolean {
  return PROXY_REQUIRED_SET.has(type);
}

/**
 * Validates a task payload client-side before sending it over the network,
 * matching `gateway/internal/tasks/resolver.go`.
 *
 * Note: Enterprise `rqdata` presence is enforced server-side according to key tier
 * (required for standard keys, optional for partner keys per docs/DECISIONS.md D-007).
 */
export function validateTaskInput(task: TaskInput): void {
  if (!task || typeof task !== "object") {
    throw new ValidationError({
      errorCode: "ERROR_MISSING_FIELD",
      errorDescription: "A required field is missing. Field: task.",
      field: "task",
    });
  }

  const taskType = typeof task.type === "string" ? task.type.trim() : "";
  if (taskType === "") {
    throw new ValidationError({
      errorCode: "ERROR_MISSING_FIELD",
      errorDescription: "A required field is missing. Field: type.",
      field: "type",
    });
  }
  if (!isTaskType(taskType)) {
    throw new ValidationError({
      errorCode: "ERROR_TASK_TYPE_NOT_SUPPORTED",
      errorDescription: "The task type is not supported. Field: type.",
      field: "type",
    });
  }

  const websiteURL = typeof task.websiteURL === "string" ? task.websiteURL.trim() : "";
  if (websiteURL === "") {
    throw new ValidationError({
      errorCode: "ERROR_MISSING_FIELD",
      errorDescription: "A required field is missing. Field: websiteURL.",
      field: "websiteURL",
    });
  }
  validateWebsiteURL(websiteURL);

  const websiteKey = typeof task.websiteKey === "string" ? task.websiteKey.trim() : "";
  if (websiteKey === "") {
    throw new ValidationError({
      errorCode: "ERROR_MISSING_FIELD",
      errorDescription: "A required field is missing. Field: websiteKey.",
      field: "websiteKey",
    });
  }
  if (websiteKey.length > MAX_WEBSITE_KEY_LENGTH || !UUID_PATTERN.test(websiteKey)) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_WEBSITE_KEY",
      errorDescription: "websiteKey has an invalid format. Field: websiteKey.",
      field: "websiteKey",
    });
  }

  if (task.userAgent !== undefined) {
    if (typeof task.userAgent !== "string") {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_FIELD",
        errorDescription: "A field has an invalid type or format. Field: userAgent.",
        field: "userAgent",
      });
    }
    if (task.userAgent.trim().length > MAX_USER_AGENT_LENGTH) {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_FIELD",
        errorDescription: `userAgent must be at most ${MAX_USER_AGENT_LENGTH} characters. Field: userAgent.`,
        field: "userAgent",
      });
    }
  }

  if (task.rqdata !== undefined && typeof task.rqdata !== "string") {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription: "A field has an invalid type or format. Field: rqdata.",
      field: "rqdata",
    });
  }

  if (isProxyRequiredTaskType(taskType)) {
    const proxy = (task as { proxy?: ProxyInput }).proxy;
    validateProxyInput(proxy);
  }
}

export function validateWebsiteURL(raw: string): void {
  if (raw.length > MAX_WEBSITE_URL_LENGTH || /[\r\n\t]/.test(raw)) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_WEBSITE_URL",
      errorDescription: "websiteURL is not a valid URL. Field: websiteURL.",
      field: "websiteURL",
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_WEBSITE_URL",
      errorDescription: "websiteURL is not a valid URL. Field: websiteURL.",
      field: "websiteURL",
    });
  }
  const scheme = parsed.protocol.toLowerCase();
  if ((scheme !== "http:" && scheme !== "https:") || !parsed.host) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_WEBSITE_URL",
      errorDescription: "websiteURL must be an absolute http:// or https:// URL. Field: websiteURL.",
      field: "websiteURL",
    });
  }
}

export function validateProxyInput(proxy: ProxyInput | undefined): void {
  if (proxy === undefined || proxy === null) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "The proxy is missing or invalid. Field: proxy.",
      field: "proxy",
    });
  }

  if (typeof proxy === "string") {
    validateProxyURL(proxy);
    return;
  }

  if (typeof proxy === "object" && !Array.isArray(proxy)) {
    validateProxyObject(proxy);
    return;
  }

  throw new ValidationError({
    errorCode: "ERROR_INVALID_PROXY",
    errorDescription: "The proxy is missing or invalid. Field: proxy.",
    field: "proxy",
  });
}

function validateProxyURL(raw: string): void {
  const trimmed = raw.trim();
  if (trimmed === "" || /[\r\n\t\s]/.test(trimmed)) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "The proxy is missing or invalid. Field: proxy.",
      field: "proxy",
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "The proxy is missing or invalid. Field: proxy.",
      field: "proxy",
    });
  }
  const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
  if (!VALID_PROXY_SCHEMES.has(scheme) || !parsed.host) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription:
        "Proxy URL must use http://, https://, or socks5:// with a valid host. Field: proxy.",
      field: "proxy",
    });
  }
}

function validateProxyObject(obj: ProxyObject): void {
  const rawHost = typeof obj.host === "string" ? obj.host.trim() : "";
  if (
    rawHost === "" ||
    /[\s/]/.test(rawHost) ||
    rawHost.includes("://")
  ) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy host is missing or invalid. Field: proxy.",
      field: "proxy",
    });
  }

  const host = rawHost.startsWith("[") && rawHost.endsWith("]")
    ? rawHost.slice(1, -1)
    : rawHost;
  if (host === "" || (!host.includes(":") && /[\[\]@?#]/.test(host))) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy host is missing or invalid. Field: proxy.",
      field: "proxy",
    });
  }

  let port: number;
  if (typeof obj.port === "number") {
    port = obj.port;
  } else if (typeof obj.port === "string" && /^\d{1,5}$/.test(obj.port.trim())) {
    port = Number.parseInt(obj.port.trim(), 10);
  } else {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy port must be an integer between 1 and 65535. Field: proxy.",
      field: "proxy",
    });
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy port must be an integer between 1 and 65535. Field: proxy.",
      field: "proxy",
    });
  }

  const scheme = (obj.type ?? "http").toString().trim().toLowerCase();
  if (!VALID_PROXY_SCHEMES.has(scheme)) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy type must be http, https, or socks5. Field: proxy.",
      field: "proxy",
    });
  }

  const username = typeof obj.username === "string" ? obj.username.trim() : "";
  const password = typeof obj.password === "string" ? obj.password : "";
  if (username === "" && password !== "") {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy password requires a username. Field: proxy.",
      field: "proxy",
    });
  }
}

export function validateBaseUrl(baseUrl: string, allowInsecureHttp: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription: "baseUrl must be a valid http:// or https:// URL. Field: baseUrl.",
      field: "baseUrl",
    });
  }

  const scheme = parsed.protocol.toLowerCase();
  if (scheme !== "https:" && scheme !== "http:") {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription: "baseUrl must use https:// (or http:// for localhost). Field: baseUrl.",
      field: "baseUrl",
    });
  }

  if (scheme === "http:" && !allowInsecureHttp && !isLocalhost(parsed.hostname)) {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_FIELD",
      errorDescription:
        "Refusing to send API credentials over insecure http:// to a non-local host. Use https:// or set allowInsecureHttp: true explicitly. Field: baseUrl.",
      field: "baseUrl",
    });
  }

  return baseUrl.replace(/\/+$/, "");
}

function isLocalhost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1" || lower === "[::1]";
}
