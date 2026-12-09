import type { SolvemoorClient } from "../client.js";
import type {
  ProxyInput,
  SolveOptions,
  SolvemoorClientOptions,
} from "../types.js";
import {
  buildPopularCaptchaTask,
  parseCompatProxyString,
  resolveAdapterClient,
} from "./common.js";

export interface TwoCaptchaHCaptchaParams {
  sitekey: string;
  pageurl?: string;
  /** Alias for `pageurl` accepted by some 2Captcha wrappers. */
  url?: string;
  /** Enterprise `rqdata` string. */
  data?: string;
  invisible?: boolean | 0 | 1;
  enterprise?: boolean | 0 | 1;
  /** Proxy string (e.g. `"user:pass@1.2.3.4:8080"` or `"http://..."`) or `ProxyObject`. */
  proxy?: ProxyInput;
  /** Proxy protocol (`"HTTP"`, `"HTTPS"`, `"SOCKS5"`). Defaults to `"HTTP"`. */
  proxytype?: string;
  userAgent?: string;
}

export interface TwoCaptchaSolveResult {
  /** Solved captcha token (2Captcha JS SDK field name). */
  data: string;
  /** Solvemoor task UUID (2Captcha JS SDK field name). */
  id: string;
  userAgent?: string;
  cost: number;
  costDecimal: string;
}

/**
 * Drop-in migration adapter for 2Captcha (`@2captcha/captcha-solver`) callers.
 */
export class TwoCaptchaAdapter {
  readonly client: SolvemoorClient;

  constructor(
    clientOrApiKey: SolvemoorClient | string,
    options?: Omit<SolvemoorClientOptions, "apiKey">,
  ) {
    this.client = resolveAdapterClient(clientOrApiKey, options);
  }

  async hcaptcha(
    params: TwoCaptchaHCaptchaParams,
    solveOptions?: SolveOptions,
  ): Promise<TwoCaptchaSolveResult> {
    const websiteURL = params.pageurl ?? params.url ?? "";
    const proxy =
      params.proxy === undefined
        ? undefined
        : typeof params.proxy === "string"
          ? parseCompatProxyString(params.proxy, params.proxytype)
          : params.proxy;

    const task = buildPopularCaptchaTask({
      websiteURL,
      websiteKey: params.sitekey,
      invisible: Boolean(params.invisible),
      enterprise: Boolean(params.enterprise),
      proxy,
      rqdata: params.data,
      userAgent: params.userAgent,
    });

    const solved = await this.client.solve(task, solveOptions);
    return {
      data: solved.solution.token,
      id: solved.taskId,
      ...(solved.solution.userAgent !== undefined ? { userAgent: solved.solution.userAgent } : {}),
      cost: solved.cost,
      costDecimal: solved.costDecimal,
    };
  }

  /** Returns the available USD balance as a number, matching 2Captcha's `solver.balance()`. */
  async balance(): Promise<number> {
    const res = await this.client.getBalance();
    return res.balance;
  }
}

/** 1-line factory for migrating from 2Captcha to Solvemoor. */
export function from2Captcha(
  clientOrApiKey: SolvemoorClient | string,
  options?: Omit<SolvemoorClientOptions, "apiKey">,
): TwoCaptchaAdapter {
  return new TwoCaptchaAdapter(clientOrApiKey, options);
}

/** Alias for `from2Captcha`. */
export const fromTwoCaptcha = from2Captcha;
