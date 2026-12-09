import type { SolvemoorClient } from "../client.js";
import { ValidationError } from "../errors.js";
import type {
  ProxyInput,
  SolvedTask,
  SolveOptions,
  SolvemoorClientOptions,
} from "../types.js";
import {
  buildPopularCaptchaTask,
  normalizeProxyProtocol,
  parseCompatProxyString,
  resolveAdapterClient,
} from "./common.js";

export interface NopeCHAProxyObject {
  scheme?: string;
  type?: string;
  host: string;
  port: number | string;
  username?: string;
  password?: string;
}

export interface NopeCHATokenParams {
  /** Captcha type (e.g. `"hcaptcha"` or `"hcaptcha_enterprise"`). Defaults to `"hcaptcha"`. */
  type?: string;
  sitekey: string;
  url: string;
  data?: {
    rqdata?: string;
    [key: string]: unknown;
  };
  rqdata?: string;
  useragent?: string;
  userAgent?: string;
  proxy?: ProxyInput | NopeCHAProxyObject;
  invisible?: boolean;
  enterprise?: boolean;
}

const SUPPORTED_NOPECHA_TYPES = new Set([
  "hcaptcha",
  "hcaptcha_enterprise",
  "popularcaptcha",
]);

/**
 * Drop-in migration adapter for NopeCHA `solveToken()` callers.
 */
export class NopeCHAAdapter {
  readonly client: SolvemoorClient;

  constructor(
    clientOrApiKey: SolvemoorClient | string,
    options?: Omit<SolvemoorClientOptions, "apiKey">,
  ) {
    this.client = resolveAdapterClient(clientOrApiKey, options);
  }

  /** Solves a token challenge and returns the solved token string, matching NopeCHA's `solveToken`. */
  async solveToken(params: NopeCHATokenParams, solveOptions?: SolveOptions): Promise<string> {
    const solved = await this.solveTokenDetailed(params, solveOptions);
    return solved.solution.token;
  }

  /** Same as `solveToken()`, returning the full `SolvedTask` with `taskId` and exact `costDecimal`. */
  async solveTokenDetailed(
    params: NopeCHATokenParams,
    solveOptions?: SolveOptions,
  ): Promise<SolvedTask> {
    const rawType = (params.type ?? "hcaptcha").trim().toLowerCase();
    if (!SUPPORTED_NOPECHA_TYPES.has(rawType)) {
      throw new ValidationError({
        errorCode: "ERROR_TASK_TYPE_NOT_SUPPORTED",
        errorDescription: `Unsupported NopeCHA task type "${params.type}". Only hcaptcha / PopularCaptcha token tasks are supported.`,
        field: "type",
      });
    }

    const enterprise = Boolean(params.enterprise) || rawType === "hcaptcha_enterprise";
    const rqdata = params.data?.rqdata ?? params.rqdata;
    const userAgent = params.useragent ?? params.userAgent;
    const proxy = convertNopeCHAProxy(params.proxy);

    const task = buildPopularCaptchaTask({
      websiteURL: params.url,
      websiteKey: params.sitekey,
      invisible: params.invisible,
      enterprise,
      proxy,
      rqdata,
      userAgent,
    });

    return this.client.solve(task, solveOptions);
  }
}

function convertNopeCHAProxy(
  proxy: ProxyInput | NopeCHAProxyObject | undefined,
): ProxyInput | undefined {
  if (proxy === undefined) return undefined;
  if (typeof proxy === "string") {
    return parseCompatProxyString(proxy);
  }
  const rawScheme = "scheme" in proxy && proxy.scheme ? proxy.scheme : proxy.type;
  const rawPort = proxy.port;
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
    host: proxy.host,
    port,
    type: normalizeProxyProtocol(rawScheme),
    ...(proxy.username ? { username: proxy.username } : {}),
    ...(proxy.password !== undefined && proxy.password !== "" ? { password: proxy.password } : {}),
  };
}

/** 1-line factory for migrating from NopeCHA to Solvemoor. */
export function fromNopeCHA(
  clientOrApiKey: SolvemoorClient | string,
  options?: Omit<SolvemoorClientOptions, "apiKey">,
): NopeCHAAdapter {
  return new NopeCHAAdapter(clientOrApiKey, options);
}
