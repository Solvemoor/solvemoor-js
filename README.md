# @solvemoor/sdk

[![npm version](https://img.shields.io/npm/v/%40solvemoor%2Fsdk.svg)](https://www.npmjs.com/package/@solvemoor/sdk)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)](https://nodejs.org/)
[![Claim $0.10 Test Credit](https://solvemoor.com/api/public/badge/GH_JS_TRIAL.svg)](https://solvemoor.com/go/GH_JS_TRIAL)

Official TypeScript / Node.js SDK for the [Solvemoor](https://solvemoor.com) Client API (`https://api.solvemoor.com`).

- **Zero runtime dependencies** — uses native `fetch`, `AbortController`, and `URL` (Node.js >= 18, Bun, Deno, Edge runtimes).
- **Dual ESM + CommonJS** with full TypeScript `.d.ts` declarations.
- **Exact decimal preservation** — returns `balanceDecimal`, `costDecimal`, and `pricesDecimal` parsed directly from raw JSON alongside OpenAPI numeric fields.
- **Anti-double-charge safety** — never auto-retries `/createTask` on ambiguous errors (network disconnect, timeout, 500, 502, 504), while automatically honoring `Retry-After` on guaranteed pre-hold `429`/`503` rejections.
- **Typed error hierarchy** covering all 32 Solvemoor Client API error codes, `X-Request-Id`, and `Retry-After`.
- **Zero secret leakage** — `apiKey` lives in a private field (`#apiKey`), and `apiKey`, proxy passwords, `rqdata`, and solved tokens are scrubbed from errors and serialization.
- **1-line drop-in migration adapters** for NopeCHA, 2Captcha, CapSolver, and Anti-Captcha.

## Installation

```bash
npm install @solvemoor/sdk
```

## Quickstart

```ts
import { SolvemoorClient } from "@solvemoor/sdk";

// Reads SOLVEMOOR_API_KEY from process.env if apiKey is omitted
const client = new SolvemoorClient({
  apiKey: process.env.SOLVEMOOR_API_KEY,
});

const solved = await client.solve({
  type: "PopularCaptchaTokenProxyLess",
  websiteURL: "https://example.com/login",
  websiteKey: "00000000-0000-4000-8000-000000000000",
});

console.log("Task ID:", solved.taskId);
console.log("Cost (exact USD):", solved.costDecimal);
// Use solved.solution.token in your request (do not log solved tokens)
```

## Supported Task Types

All 6 Solvemoor Client API task types are supported with strict TypeScript discriminated unions:

| Task Type | Proxy | Invisible | Enterprise | `rqdata` |
| --- | --- | --- | --- | --- |
| `PopularCaptchaToken` | Required (`string` or `ProxyObject`) | No | No | Optional |
| `PopularCaptchaTokenProxyLess` | None | No | No | Optional |
| `PopularCaptchaInvisibleToken` | Required | Yes | No | Optional |
| `PopularCaptchaInvisibleTokenProxyLess` | None | Yes | No | Optional |
| `PopularCaptchaEnterpriseToken` | Required | No | Yes | Required for standard keys; optional for partner keys |
| `PopularCaptchaEnterpriseInvisibleToken` | Required | Yes | Yes | Required for standard keys; optional for partner keys |

### Proxy Formats

Proxy-required tasks accept either a URL string (`http://`, `https://`, `socks5://`) or a `ProxyObject`:

```ts
const solved = await client.solve({
  type: "PopularCaptchaEnterpriseToken",
  websiteURL: "https://example.com/checkout",
  websiteKey: "00000000-0000-4000-8000-000000000000",
  proxy: {
    host: "203.0.113.10",
    port: 8080,
    username: "proxy-user",
    password: "proxy-password",
    type: "http",
  },
  rqdata: "single-use-rqdata-value",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
});
```

## Balance, Manual Polling & Public Endpoints

```ts
// Balance + enabled task prices (decimal-safe strings for ledger math)
const balance = await client.getBalance();
console.log(balance.balanceDecimal, balance.pricesDecimal);

// Manual createTask + getTaskResult
const { taskId } = await client.createTask({
  type: "PopularCaptchaTokenProxyLess",
  websiteURL: "https://example.com/login",
  websiteKey: "00000000-0000-4000-8000-000000000000",
});
const result = await client.getTaskResult(taskId);

// Unauthenticated public endpoints
const publicClient = new SolvemoorClient();
const prices = await publicClient.getPublicPrices();
const stats = await publicClient.getPublicStats();
```

## Cancellation, Deadlines & Error Handling

```ts
import {
  SolvemoorClient,
  AuthError,
  BalanceError,
  RateLimitError,
  SolveError,
  TimeoutError,
  ValidationError,
} from "@solvemoor/sdk";

const controller = new AbortController();
const client = new SolvemoorClient({ apiKey: process.env.SOLVEMOOR_API_KEY });

try {
  const solved = await client.solve(
    {
      type: "PopularCaptchaTokenProxyLess",
      websiteURL: "https://example.com/login",
      websiteKey: "00000000-0000-4000-8000-000000000000",
    },
    {
      solveTimeoutMs: 90_000,
      pollIntervalMs: 1_500,
      signal: controller.signal,
    },
  );
  console.log(solved.taskId);
} catch (err) {
  if (err instanceof RateLimitError) {
    console.error("Rate limited, retry after (s):", err.retryAfterSeconds, err.requestId);
  } else if (err instanceof BalanceError) {
    console.error("Insufficient balance:", err.errorCode);
  } else if (err instanceof SolveError) {
    console.error("Task failed (cost=0):", err.errorCode, err.taskId, err.requestId);
  } else if (err instanceof TimeoutError) {
    console.error("Timed out; taskId can still be polled:", err.taskId);
  } else if (err instanceof AuthError || err instanceof ValidationError) {
    console.error(err.errorCode, err.field, err.requestId);
  }
}
```

## 1-Line Migration Adapters (`@solvemoor/sdk/compat`)

### From CapSolver

```ts
import { fromCapSolver } from "@solvemoor/sdk/compat";

const solver = fromCapSolver(process.env.SOLVEMOOR_API_KEY!);
const res = await solver.solve({
  type: "HCaptchaTaskProxyLess",
  websiteURL: "https://example.com/login",
  websiteKey: "00000000-0000-4000-8000-000000000000",
});
// res.solution.gRecaptchaResponse and res.solution.token both contain the solved token
```

### From 2Captcha

```ts
import { from2Captcha } from "@solvemoor/sdk/compat";

const solver = from2Captcha(process.env.SOLVEMOOR_API_KEY!);
const res = await solver.hcaptcha({
  sitekey: "00000000-0000-4000-8000-000000000000",
  pageurl: "https://example.com/login",
  proxy: "user:pass@203.0.113.10:8080",
  proxytype: "HTTP",
});
// res.data contains the token; res.id contains the Solvemoor task UUID
```

### From NopeCHA

```ts
import { fromNopeCHA } from "@solvemoor/sdk/compat";

const nopecha = fromNopeCHA(process.env.SOLVEMOOR_API_KEY!);
const token = await nopecha.solveToken({
  type: "hcaptcha",
  sitekey: "00000000-0000-4000-8000-000000000000",
  url: "https://example.com/login",
});
```

### From Anti-Captcha

```ts
import { fromAntiCaptcha } from "@solvemoor/sdk/compat";

const ac = fromAntiCaptcha(process.env.SOLVEMOOR_API_KEY!);
const token = await ac.solveHCaptchaProxyOn(
  "https://example.com/login",
  "00000000-0000-4000-8000-000000000000",
  "http",
  "203.0.113.10",
  8080,
  "proxy-user",
  "proxy-pass",
);
```

## Resources

- [Documentation](https://solvemoor.com/docs) — Client API reference, authentication, and task schemas
- [Solutions](https://solvemoor.com/solutions) — Integration guides and supported workflows
- [Migration Guides](https://solvemoor.com/docs/migrations) — Switching from CapSolver, 2Captcha, NopeCHA, and Anti-Captcha
- [MCP Server](https://solvemoor.com/mcp) — Model Context Protocol endpoint for AI coding assistants
- [LLM Index (`llms.txt`)](https://solvemoor.com/llms.txt) — Machine-readable documentation index
- [Service Status](https://status.solvemoor.com) — Live operational status and incident history

## Development

```bash
npm run build
npm test
```
