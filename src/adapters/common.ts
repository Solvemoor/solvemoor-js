import { SolvemoorClient } from "../client.js";
import { ValidationError } from "../errors.js";
import type {
  ProxyInput,
  ProxyObject,
  ProxyProtocol,
  SolvemoorClientOptions,
  TaskInput,
} from "../types.js";

export function resolveAdapterClient(
  clientOrApiKey: SolvemoorClient | string,
  options?: Omit<SolvemoorClientOptions, "apiKey">,
): SolvemoorClient {
  if (clientOrApiKey instanceof SolvemoorClient) {
    return clientOrApiKey;
  }
  return new SolvemoorClient({ ...options, apiKey: clientOrApiKey });
}

export function buildPopularCaptchaTask(params: {
  websiteURL: string;
  websiteKey: string;
  invisible?: boolean;
  enterprise?: boolean;
  proxy?: ProxyInput;
  rqdata?: string;
  userAgent?: string;
}): TaskInput {
  const invisible = Boolean(params.invisible);
  const enterprise = Boolean(params.enterprise);
  const optionalFields = {
    ...(params.userAgent ? { userAgent: params.userAgent } : {}),
    ...(params.rqdata !== undefined && params.rqdata !== "" ? { rqdata: params.rqdata } : {}),
  };

  if (enterprise) {
    if (params.proxy === undefined) {
      throw new ValidationError({
        errorCode: "ERROR_TASK_TYPE_NOT_SUPPORTED",
        errorDescription:
          "Solvemoor Enterprise task types require a proxy (proxyless enterprise task types are not supported).",
        field: "proxy",
      });
    }
    return {
      type: invisible
        ? "PopularCaptchaEnterpriseInvisibleToken"
        : "PopularCaptchaEnterpriseToken",
      websiteURL: params.websiteURL,
      websiteKey: params.websiteKey,
      proxy: params.proxy,
      ...optionalFields,
    };
  }

  if (params.proxy !== undefined) {
    return {
      type: invisible ? "PopularCaptchaInvisibleToken" : "PopularCaptchaToken",
      websiteURL: params.websiteURL,
      websiteKey: params.websiteKey,
      proxy: params.proxy,
      ...optionalFields,
    };
  }

  return {
    type: invisible ? "PopularCaptchaInvisibleTokenProxyLess" : "PopularCaptchaTokenProxyLess",
    websiteURL: params.websiteURL,
    websiteKey: params.websiteKey,
    ...optionalFields,
  };
}

export function normalizeProxyProtocol(raw?: string): ProxyProtocol {
  const lower = (raw ?? "http").trim().toLowerCase();
  if (lower === "http" || lower === "https" || lower === "socks5") {
    return lower;
  }
  throw new ValidationError({
    errorCode: "ERROR_INVALID_PROXY",
    errorDescription: "Proxy protocol must be http, https, or socks5. Field: proxy.",
    field: "proxy",
  });
}

export function buildProxyObjectFromFields(fields: {
  proxyType?: string;
  proxyAddress?: string;
  proxyPort?: number | string;
  proxyLogin?: string;
  proxyPassword?: string;
}): ProxyObject | undefined {
  const host = fields.proxyAddress?.trim();
  if (!host) {
    return undefined;
  }
  const rawPort = fields.proxyPort;
  let port: number;
  if (typeof rawPort === "number") {
    port = rawPort;
  } else if (typeof rawPort === "string" && /^\d{1,5}$/.test(rawPort.trim())) {
    port = Number.parseInt(rawPort.trim(), 10);
  } else {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "Proxy port must be an integer between 1 and 65535. Field: proxy.",
      field: "proxy",
    });
  }

  return {
    host,
    port,
    type: normalizeProxyProtocol(fields.proxyType),
    ...(fields.proxyLogin ? { username: fields.proxyLogin } : {}),
    ...(fields.proxyPassword !== undefined && fields.proxyPassword !== ""
      ? { password: fields.proxyPassword }
      : {}),
  };
}

/**
 * Parses common third-party proxy string formats (`scheme://user:pass@host:port`,
 * `user:pass@host:port`, `scheme:host:port:user:pass`, `host:port:user:pass`, `host:port`)
 * into a Solvemoor `ProxyInput` without ever embedding credentials in error messages.
 */
export function parseCompatProxyString(raw: string, defaultProtocol?: string): ProxyInput {
  const trimmed = raw.trim();
  if (trimmed === "") {
    throw new ValidationError({
      errorCode: "ERROR_INVALID_PROXY",
      errorDescription: "The proxy is missing or invalid. Field: proxy.",
      field: "proxy",
    });
  }

  // Already a URL with scheme
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed;
  }

  // `user:pass@host:port` or `host:port` (2Captcha style)
  if (trimmed.includes("@")) {
    const scheme = normalizeProxyProtocol(defaultProtocol);
    return `${scheme}://${trimmed}`;
  }

  // Colon-delimited formats: `host:port`, `host:port:user:pass`, `scheme:host:port`, `scheme:host:port:user:pass`
  const parts = trimmed.split(":");
  if (parts.length === 2 && /^\d{1,5}$/.test(parts[1] ?? "")) {
    return {
      type: normalizeProxyProtocol(defaultProtocol),
      host: parts[0]!,
      port: Number.parseInt(parts[1]!, 10),
    };
  }
  if (parts.length === 3 && ["http", "https", "socks5"].includes((parts[0] ?? "").toLowerCase())) {
    if (!/^\d{1,5}$/.test(parts[2] ?? "")) {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_PROXY",
        errorDescription: "The proxy is missing or invalid. Field: proxy.",
        field: "proxy",
      });
    }
    return {
      type: normalizeProxyProtocol(parts[0]),
      host: parts[1]!,
      port: Number.parseInt(parts[2]!, 10),
    };
  }
  if (parts.length === 4 && /^\d{1,5}$/.test(parts[1] ?? "")) {
    return {
      type: normalizeProxyProtocol(defaultProtocol),
      host: parts[0]!,
      port: Number.parseInt(parts[1]!, 10),
      username: parts[2]!,
      password: parts[3]!,
    };
  }
  if (parts.length >= 5 && ["http", "https", "socks5"].includes((parts[0] ?? "").toLowerCase())) {
    if (!/^\d{1,5}$/.test(parts[2] ?? "")) {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_PROXY",
        errorDescription: "The proxy is missing or invalid. Field: proxy.",
        field: "proxy",
      });
    }
    return {
      type: normalizeProxyProtocol(parts[0]),
      host: parts[1]!,
      port: Number.parseInt(parts[2]!, 10),
      username: parts[3]!,
      password: parts.slice(4).join(":"),
    };
  }

  // Fallback to URL prefix with default scheme; Solvemoor validation will verify
  const scheme = normalizeProxyProtocol(defaultProtocol);
  return `${scheme}://${trimmed}`;
}
