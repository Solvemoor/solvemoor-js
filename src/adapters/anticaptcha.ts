import type { SolvemoorClient } from "../client.js";
import { ValidationError } from "../errors.js";
import type {
  ProxyInput,
  SolveOptions,
  SolvemoorClientOptions,
} from "../types.js";
import {
  buildPopularCaptchaTask,
  buildProxyObjectFromFields,
  parseCompatProxyString,
  resolveAdapterClient,
} from "./common.js";

export interface AntiCaptchaEnterprisePayload {
  rqdata?: string;
  [key: string]: unknown;
}

export interface AntiCaptchaTaskParams {
  type: string;
  websiteURL: string;
  websiteKey: string;
  isInvisible?: boolean;
  enterprise?: boolean;
  enterprisePayload?: AntiCaptchaEnterprisePayload;
  rqdata?: string;
  userAgent?: string;
  proxy?: ProxyInput;
  proxyType?: string;
  proxyAddress?: string;
  proxyPort?: number | string;
  proxyLogin?: string;
  proxyPassword?: string;
}

export interface AntiCaptchaTaskResult {
  taskId: string;
  status: "ready";
  solution: {
    gRecaptchaResponse: string;
    token: string;
    userAgent?: string;
  };
  cost: number;
  costDecimal: string;
}

/**
 * Drop-in migration adapter for Anti-Captcha (`@antiadmin/anticaptchaofficial`) callers.
 */
export class AntiCaptchaAdapter {
  readonly client: SolvemoorClient;

  constructor(
    clientOrApiKey: SolvemoorClient | string,
    options?: Omit<SolvemoorClientOptions, "apiKey">,
  ) {
    this.client = resolveAdapterClient(clientOrApiKey, options);
  }

  /**
   * Mirrors `ac.solveHCaptchaProxyless(url, sitekey, userAgent, isInvisible, enterprisePayload)`
   * and returns the solved token string.
   */
  async solveHCaptchaProxyless(
    websiteURL: string,
    websiteKey: string,
    userAgent?: string,
    isInvisible?: boolean,
    enterprisePayload?: AntiCaptchaEnterprisePayload,
    solveOptions?: SolveOptions,
  ): Promise<string> {
    const task = buildPopularCaptchaTask({
      websiteURL,
      websiteKey,
      invisible: isInvisible,
      enterprise: false,
      rqdata: enterprisePayload?.rqdata,
      userAgent,
    });
    const solved = await this.client.solve(task, solveOptions);
    return solved.solution.token;
  }

  /**
   * Mirrors `ac.solveHCaptchaProxyOn(...)`, converts `proxyType/proxyAddress/proxyPort/proxyLogin/proxyPassword`
   * to a Solvemoor `ProxyObject`, and returns the solved token string.
   */
  async solveHCaptchaProxyOn(
    websiteURL: string,
    websiteKey: string,
    proxyType: string,
    proxyAddress: string,
    proxyPort: number | string,
    proxyLogin?: string,
    proxyPassword?: string,
    userAgent?: string,
    isInvisible?: boolean,
    enterprisePayload?: AntiCaptchaEnterprisePayload,
    enterprise?: boolean,
    solveOptions?: SolveOptions,
  ): Promise<string> {
    const proxy = buildProxyObjectFromFields({
      proxyType,
      proxyAddress,
      proxyPort,
      proxyLogin,
      proxyPassword,
    });
    if (!proxy) {
      throw new ValidationError({
        errorCode: "ERROR_INVALID_PROXY",
        errorDescription: "proxyAddress and proxyPort are required for solveHCaptchaProxyOn. Field: proxy.",
        field: "proxy",
      });
    }

    const useEnterprise = Boolean(enterprise) || Boolean(enterprisePayload?.rqdata);
    const task = buildPopularCaptchaTask({
      websiteURL,
      websiteKey,
      invisible: isInvisible,
      enterprise: useEnterprise,
      proxy,
      rqdata: enterprisePayload?.rqdata,
      userAgent,
    });
    const solved = await this.client.solve(task, solveOptions);
    return solved.solution.token;
  }

  /**
   * Object-style Anti-Captcha task solver supporting `HCaptchaTaskProxyless`,
   * `HCaptchaTask`, and `HCaptchaEnterpriseTask`.
   */
  async solveTask(
    params: AntiCaptchaTaskParams,
    solveOptions?: SolveOptions,
  ): Promise<AntiCaptchaTaskResult> {
    const rqdata = params.enterprisePayload?.rqdata ?? params.rqdata;
    const proxy =
      params.proxy !== undefined
        ? typeof params.proxy === "string"
          ? parseCompatProxyString(params.proxy, params.proxyType)
          : params.proxy
        : buildProxyObjectFromFields({
            proxyType: params.proxyType,
            proxyAddress: params.proxyAddress,
            proxyPort: params.proxyPort,
            proxyLogin: params.proxyLogin,
            proxyPassword: params.proxyPassword,
          });

    let task;
    switch (params.type) {
      case "HCaptchaTaskProxyless":
      case "HCaptchaTaskProxyLess":
        task = buildPopularCaptchaTask({
          websiteURL: params.websiteURL,
          websiteKey: params.websiteKey,
          invisible: params.isInvisible,
          enterprise: false,
          rqdata,
          userAgent: params.userAgent,
        });
        break;
      case "HCaptchaTask":
        if (!proxy) {
          throw new ValidationError({
            errorCode: "ERROR_INVALID_PROXY",
            errorDescription: "HCaptchaTask requires proxy fields. Field: proxy.",
            field: "proxy",
          });
        }
        task = buildPopularCaptchaTask({
          websiteURL: params.websiteURL,
          websiteKey: params.websiteKey,
          invisible: params.isInvisible,
          enterprise: Boolean(params.enterprise),
          proxy,
          rqdata,
          userAgent: params.userAgent,
        });
        break;
      case "HCaptchaEnterpriseTask":
        task = buildPopularCaptchaTask({
          websiteURL: params.websiteURL,
          websiteKey: params.websiteKey,
          invisible: params.isInvisible,
          enterprise: true,
          proxy,
          rqdata,
          userAgent: params.userAgent,
        });
        break;
      default:
        throw new ValidationError({
          errorCode: "ERROR_TASK_TYPE_NOT_SUPPORTED",
          errorDescription: `Unsupported Anti-Captcha task type "${params.type}". Supported types: HCaptchaTaskProxyless, HCaptchaTask, HCaptchaEnterpriseTask.`,
          field: "type",
        });
    }

    const solved = await this.client.solve(task, solveOptions);
    return {
      taskId: solved.taskId,
      status: "ready",
      solution: {
        gRecaptchaResponse: solved.solution.token,
        token: solved.solution.token,
        ...(solved.solution.userAgent !== undefined
          ? { userAgent: solved.solution.userAgent }
          : {}),
      },
      cost: solved.cost,
      costDecimal: solved.costDecimal,
    };
  }

  /** Returns the available USD balance as a number, matching Anti-Captcha's `getBalance()`. */
  async getBalance(): Promise<number> {
    const res = await this.client.getBalance();
    return res.balance;
  }
}

/** 1-line factory for migrating from Anti-Captcha to Solvemoor. */
export function fromAntiCaptcha(
  clientOrApiKey: SolvemoorClient | string,
  options?: Omit<SolvemoorClientOptions, "apiKey">,
): AntiCaptchaAdapter {
  return new AntiCaptchaAdapter(clientOrApiKey, options);
}
