import type { SolvemoorClient } from "../client.js";
import { ValidationError } from "../errors.js";
import type {
  BalanceResponse,
  ProxyInput,
  SolveOptions,
  SolvemoorClientOptions,
  TaskInput,
} from "../types.js";
import { isTaskType } from "../validation.js";
import {
  buildPopularCaptchaTask,
  buildProxyObjectFromFields,
  parseCompatProxyString,
  resolveAdapterClient,
} from "./common.js";

export interface CapSolverTaskParams {
  type: string;
  websiteURL: string;
  websiteKey: string;
  isInvisible?: boolean;
  enterprisePayload?: {
    rqdata?: string;
    [key: string]: unknown;
  };
  rqdata?: string;
  proxy?: ProxyInput;
  proxyType?: string;
  proxyAddress?: string;
  proxyPort?: number | string;
  proxyLogin?: string;
  proxyPassword?: string;
  userAgent?: string;
}

export interface CapSolverSolveResult {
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
 * Drop-in migration adapter for CapSolver callers.
 */
export class CapSolverAdapter {
  readonly client: SolvemoorClient;

  constructor(
    clientOrApiKey: SolvemoorClient | string,
    options?: Omit<SolvemoorClientOptions, "apiKey">,
  ) {
    this.client = resolveAdapterClient(clientOrApiKey, options);
  }

  async solve(
    taskParams: CapSolverTaskParams,
    solveOptions?: SolveOptions,
  ): Promise<CapSolverSolveResult> {
    const task = mapCapSolverTask(taskParams);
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

  async getBalance(): Promise<BalanceResponse> {
    return this.client.getBalance();
  }
}

export function mapCapSolverTask(params: CapSolverTaskParams): TaskInput {
  const rqdata = params.enterprisePayload?.rqdata ?? params.rqdata;
  const proxy = resolveCapSolverProxy(params);

  // Pass native Solvemoor task types directly
  if (isTaskType(params.type)) {
    const base = {
      websiteURL: params.websiteURL,
      websiteKey: params.websiteKey,
      ...(params.userAgent ? { userAgent: params.userAgent } : {}),
      ...(rqdata !== undefined && rqdata !== "" ? { rqdata } : {}),
    };
    if (
      params.type === "PopularCaptchaTokenProxyLess" ||
      params.type === "PopularCaptchaInvisibleTokenProxyLess"
    ) {
      return { type: params.type, ...base };
    }
    return {
      type: params.type,
      ...base,
      proxy: proxy as ProxyInput,
    };
  }

  switch (params.type) {
    case "HCaptchaTask":
      if (proxy === undefined) {
        throw new ValidationError({
          errorCode: "ERROR_INVALID_PROXY",
          errorDescription: "HCaptchaTask requires a proxy. Field: proxy.",
          field: "proxy",
        });
      }
      return buildPopularCaptchaTask({
        websiteURL: params.websiteURL,
        websiteKey: params.websiteKey,
        invisible: params.isInvisible,
        enterprise: false,
        proxy,
        rqdata,
        userAgent: params.userAgent,
      });

    case "HCaptchaTaskProxyLess":
    case "HCaptchaTaskProxyless":
      return buildPopularCaptchaTask({
        websiteURL: params.websiteURL,
        websiteKey: params.websiteKey,
        invisible: params.isInvisible,
        enterprise: false,
        rqdata,
        userAgent: params.userAgent,
      });

    case "HCaptchaEnterpriseTask":
      return buildPopularCaptchaTask({
        websiteURL: params.websiteURL,
        websiteKey: params.websiteKey,
        invisible: params.isInvisible,
        enterprise: true,
        proxy,
        rqdata,
        userAgent: params.userAgent,
      });

    default:
      throw new ValidationError({
        errorCode: "ERROR_TASK_TYPE_NOT_SUPPORTED",
        errorDescription: `Unsupported CapSolver task type "${params.type}". Supported types: HCaptchaTask, HCaptchaTaskProxyLess, HCaptchaEnterpriseTask.`,
        field: "type",
      });
  }
}

function resolveCapSolverProxy(params: CapSolverTaskParams): ProxyInput | undefined {
  if (params.proxy !== undefined) {
    return typeof params.proxy === "string"
      ? parseCompatProxyString(params.proxy, params.proxyType)
      : params.proxy;
  }
  return buildProxyObjectFromFields({
    proxyType: params.proxyType,
    proxyAddress: params.proxyAddress,
    proxyPort: params.proxyPort,
    proxyLogin: params.proxyLogin,
    proxyPassword: params.proxyPassword,
  });
}

/** 1-line factory for migrating from CapSolver to Solvemoor. */
export function fromCapSolver(
  clientOrApiKey: SolvemoorClient | string,
  options?: Omit<SolvemoorClientOptions, "apiKey">,
): CapSolverAdapter {
  return new CapSolverAdapter(clientOrApiKey, options);
}
