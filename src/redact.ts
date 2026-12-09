import type { ProxyInput } from "./types.js";

const API_KEY_PATTERN = /\bsm_(?:live|worker|test)_[A-Za-z0-9_-]{4,}\b/g;
const URL_CREDENTIALS_PATTERN = /((?:https?|socks5):\/\/)([^/\s@:]+):([^/\s@]+)@/gi;

/**
 * Redacts Solvemoor API keys (`sm_live_...`), proxy credentials (`scheme://user:pass@`),
 * and any caller-provided secret strings from text before it can reach an error message or log.
 */
export function redactSecrets(input: string, extraSecrets?: ReadonlyArray<string | undefined>): string {
  let result = input
    .replace(API_KEY_PATTERN, "[REDACTED_API_KEY]")
    .replace(URL_CREDENTIALS_PATTERN, "$1[REDACTED]@");

  if (extraSecrets) {
    for (const secret of extraSecrets) {
      if (secret && secret.length > 0) {
        result = result.split(secret).join("[REDACTED]");
      }
    }
  }
  return result;
}

/**
 * Returns a non-sensitive display prefix for an API key (never reveals the secret body).
 */
export function maskApiKey(apiKey: string | undefined): string {
  if (!apiKey) return "[UNSET]";
  return "[REDACTED]";
}

/**
 * Returns a log-safe string representation of a proxy without credentials.
 */
export function redactProxy(proxy: ProxyInput): string {
  if (typeof proxy === "string") {
    return proxy.replace(URL_CREDENTIALS_PATTERN, "$1[REDACTED]@");
  }
  const scheme = (proxy.type ?? "http").toLowerCase();
  const auth = proxy.username || proxy.password ? "[REDACTED]@" : "";
  return `${scheme}://${auth}${proxy.host}:${String(proxy.port)}`;
}
