import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AbortError,
  AuthError,
  BalanceError,
  NetworkError,
  RateLimitError,
  ServerError,
  ServiceUnavailableError,
  SolveError,
  SolvemoorClient,
  TaskExpiredError,
  TaskNotFoundError,
  TimeoutError,
  ValidationError,
  type FetchLike,
  type TaskInput,
} from "../src/index.js";

const VALID_SITEKEY = "00000000-0000-4000-8000-000000000000";
const VALID_URL = "https://example.com/login";
const TEST_API_KEY = "sm_live_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function jsonResponse(
  body: string | Record<string, unknown>,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Response(text, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-Id": "req-test-001",
      ...headers,
    },
  });
}

describe("SolvemoorClient — Core Endpoints", () => {
  it("createTask sends POST /createTask with clientKey and task payload", async () => {
    const captured: Array<{ url: string; method?: string; body?: string; contentType?: string }> = [];
    const fetchStub: FetchLike = async (input, init) => {
      const headers = new Headers(init?.headers);
      captured.push({
        url: String(input),
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
        contentType: headers.get("content-type") ?? undefined,
      });
      return jsonResponse({ errorId: 0, taskId: "7f3c9d5e-2a1b-4c8d-9e0f-1a2b3c4d5e6f" }, 200, {
        "X-Request-Id": "req-create-1",
      });
    };

    const client = new SolvemoorClient({ apiKey: TEST_API_KEY, fetch: fetchStub });
    const res = await client.createTask({
      type: "PopularCaptchaTokenProxyLess",
      websiteURL: VALID_URL,
      websiteKey: VALID_SITEKEY,
    });

    assert.equal(res.errorId, 0);
    assert.equal(res.taskId, "7f3c9d5e-2a1b-4c8d-9e0f-1a2b3c4d5e6f");
    assert.equal(res.requestId, "req-create-1");
    assert.equal(captured.length, 1);
    assert.equal(captured[0]!.url, "https://api.solvemoor.com/createTask");
    assert.equal(captured[0]!.method, "POST");
    assert.match(captured[0]!.contentType ?? "", /application\/json/i);

    const parsedBody = JSON.parse(captured[0]!.body!);
    assert.equal(parsedBody.clientKey, TEST_API_KEY);
    assert.equal(parsedBody.task.type, "PopularCaptchaTokenProxyLess");
    assert.equal(parsedBody.task.websiteURL, VALID_URL);
    assert.equal(parsedBody.task.websiteKey, VALID_SITEKEY);
  });

  it("supports all 6 real PopularCaptcha task types including ProxyObject and string proxy", async () => {
    const submittedTypes: string[] = [];
    const fetchStub: FetchLike = async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      submittedTypes.push(body.task.type);
      return jsonResponse({ errorId: 0, taskId: "7f3c9d5e-2a1b-4c8d-9e0f-1a2b3c4d5e6f" });
    };

    const client = new SolvemoorClient({ apiKey: TEST_API_KEY, fetch: fetchStub });
    const tasks: TaskInput[] = [
      {
        type: "PopularCaptchaToken",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
        proxy: "http://user:secretpass@203.0.113.1:8080",
      },
      {
        type: "PopularCaptchaTokenProxyLess",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
      },
      {
        type: "PopularCaptchaInvisibleToken",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
        proxy: { host: "203.0.113.2", port: "1080", type: "socks5", username: "u", password: "p" },
      },
      {
        type: "PopularCaptchaInvisibleTokenProxyLess",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
        userAgent: "Mozilla/5.0",
      },
      {
        type: "PopularCaptchaEnterpriseToken",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
        proxy: "socks5://203.0.113.3:1080",
        rqdata: "enterprise-rqdata-1",
      },
      {
        type: "PopularCaptchaEnterpriseInvisibleToken",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
        proxy: { host: "proxy.example.net", port: 8443, type: "https" },
      },
    ];

    for (const task of tasks) {
      await client.createTask(task);
    }

    assert.deepEqual(submittedTypes, [
      "PopularCaptchaToken",
      "PopularCaptchaTokenProxyLess",
      "PopularCaptchaInvisibleToken",
      "PopularCaptchaInvisibleTokenProxyLess",
      "PopularCaptchaEnterpriseToken",
      "PopularCaptchaEnterpriseInvisibleToken",
    ]);
  });

  it("getBalance preserves exact decimal strings without IEEE-754 drift", async () => {
    const rawJson =
      '{"errorId":0,"balance":1234567890.12345678,"prices":{"PopularCaptchaToken":0.00060001,"PopularCaptchaEnterpriseToken":0.00700000}}';
    const fetchStub: FetchLike = async () =>
      jsonResponse(rawJson, 200, { "X-Request-Id": "req-bal-1" });

    const client = new SolvemoorClient({ apiKey: TEST_API_KEY, fetch: fetchStub });
    const bal = await client.getBalance();

    assert.equal(bal.errorId, 0);
    assert.equal(bal.balanceDecimal, "1234567890.12345678");
    assert.equal(bal.pricesDecimal.PopularCaptchaToken, "0.00060001");
    assert.equal(bal.pricesDecimal.PopularCaptchaEnterpriseToken, "0.00700000");
    assert.equal(bal.prices.PopularCaptchaToken, 0.00060001);
    assert.equal(bal.requestId, "req-bal-1");
  });

  it("getTaskResult handles processing, ready (with exact costDecimal), and HTTP 200 failed", async () => {
    let call = 0;
    const fetchStub: FetchLike = async () => {
      call++;
      if (call === 1) {
        return jsonResponse(
          { errorId: 0, taskId: "task-1", status: "processing" },
          200,
          { "X-Request-Id": "req-r-1" },
        );
      }
      if (call === 2) {
        return jsonResponse(
          '{"errorId":0,"taskId":"task-1","status":"ready","solution":{"token":"P1_token_abc","userAgent":"Mozilla/5.0"},"cost":0.00070005}',
          200,
          { "X-Request-Id": "req-r-2" },
        );
      }
      return jsonResponse(
        { errorId: 1, taskId: "task-2", status: "failed", errorCode: "ERROR_CAPTCHA_UNSOLVABLE", cost: 0 },
        200,
        { "X-Request-Id": "req-r-3" },
      );
    };

    const client = new SolvemoorClient({ apiKey: TEST_API_KEY, fetch: fetchStub });

    const r1 = await client.getTaskResult("task-1");
    assert.equal(r1.status, "processing");
    assert.equal(r1.requestId, "req-r-1");

    const r2 = await client.getTaskResult("task-1");
    assert.equal(r2.status, "ready");
    if (r2.status === "ready") {
      assert.equal(r2.solution.token, "P1_token_abc");
      assert.equal(r2.solution.userAgent, "Mozilla/5.0");
      assert.equal(r2.costDecimal, "0.00070005");
      assert.equal(r2.cost, 0.00070005);
    }

    const r3 = await client.getTaskResult("task-2");
    assert.equal(r3.status, "failed");
    if (r3.status === "failed") {
      assert.equal(r3.errorId, 1);
      assert.equal(r3.errorCode, "ERROR_CAPTCHA_UNSOLVABLE");
      assert.equal(r3.errorDescription, "The captcha could not be solved after the maximum attempts.");
      assert.equal(r3.cost, 0);
      assert.equal(r3.costDecimal, "0");
      assert.equal(r3.requestId, "req-r-3");
    }
  });

  it("getPublicPrices and getPublicStats work without an apiKey and preserve nulls", async () => {
    const fetchStub: FetchLike = async (input, init) => {
      assert.equal(init?.method, "GET");
      const url = String(input);
      if (url.endsWith("/api/public/prices")) {
        return jsonResponse(
          '{"items":[{"type":"PopularCaptchaToken","price_usd":0.00070001,"proxy_required":true,"invisible":false,"enterprise":false,"enabled":true},{"type":"PopularCaptchaEnterpriseToken","price_usd":null,"proxy_required":true,"invisible":false,"enterprise":true,"enabled":false}],"updated_at":"2026-11-12T00:00:00Z"}',
          200,
          { "X-Request-Id": "req-pub-p" },
        );
      }
      return jsonResponse(
        {
          window: "24h",
          items: [
            { type: "PopularCaptchaToken", samples: 120, success_rate: 0.975, p50_ms: 1840.25, p95_ms: 4210.5 },
            { type: "PopularCaptchaTokenProxyLess", samples: 12, success_rate: null, p50_ms: null, p95_ms: null },
          ],
        },
        200,
        { "X-Request-Id": "req-pub-s" },
      );
    };

    const publicClient = new SolvemoorClient({ fetch: fetchStub });
    const prices = await publicClient.getPublicPrices();
    assert.equal(prices.items.length, 2);
    assert.equal(prices.items[0]!.price_usd_decimal, "0.00070001");
    assert.equal(prices.items[1]!.price_usd, null);
    assert.equal(prices.items[1]!.price_usd_decimal, null);
    assert.equal(prices.updated_at, "2026-11-12T00:00:00Z");

    const stats = await publicClient.getPublicStats();
    assert.equal(stats.window, "24h");
    assert.equal(stats.items[0]!.success_rate, 0.975);
    assert.equal(stats.items[1]!.samples, 12);
    assert.equal(stats.items[1]!.success_rate, null);
    assert.equal(stats.items[1]!.p50_ms, null);
    assert.equal(stats.items[1]!.p95_ms, null);
  });
});

describe("SolvemoorClient — solve(), Polling, Cancellation & Retries", () => {
  it("solve() polls until ready and invokes onPoll on each processing tick", async () => {
    let pollCalls = 0;
    const fetchStub: FetchLike = async (input) => {
      const url = String(input);
      if (url.endsWith("/createTask")) {
        return jsonResponse({ errorId: 0, taskId: "task-happy" }, 200, { "X-Request-Id": "req-c" });
      }
      pollCalls++;
      if (pollCalls < 3) {
        return jsonResponse({ errorId: 0, taskId: "task-happy", status: "processing" });
      }
      return jsonResponse(
        '{"errorId":0,"taskId":"task-happy","status":"ready","solution":{"token":"P1_solved_xyz","userAgent":"UA/1"},"cost":0.0007}',
        200,
        { "X-Request-Id": "req-ready" },
      );
    };

    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      fetch: fetchStub,
      initialDelayMs: 5,
      pollIntervalMs: 10,
      maxPollIntervalMs: 20,
    });

    const ticks: number[] = [];
    const solved = await client.solve(
      {
        type: "PopularCaptchaTokenProxyLess",
        websiteURL: VALID_URL,
        websiteKey: VALID_SITEKEY,
      },
      {
        onPoll: (info) => ticks.push(info.attempt),
      },
    );

    assert.equal(solved.taskId, "task-happy");
    assert.equal(solved.solution.token, "P1_solved_xyz");
    assert.equal(solved.costDecimal, "0.0007");
    assert.equal(solved.requestId, "req-ready");
    assert.deepEqual(ticks, [1, 2]);
    assert.equal(pollCalls, 3);
  });

  it("solve() stops polling immediately on HTTP 200 status=failed and throws SolveError with X-Request-Id", async () => {
    let pollCalls = 0;
    const fetchStub: FetchLike = async (input) => {
      if (String(input).endsWith("/createTask")) {
        return jsonResponse({ errorId: 0, taskId: "task-fail-1" });
      }
      pollCalls++;
      return jsonResponse(
        { errorId: 1, taskId: "task-fail-1", status: "failed", errorCode: "ERROR_PROXY_BANNED", cost: 0 },
        200,
        { "X-Request-Id": "req-fail-hdr" },
      );
    };

    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      fetch: fetchStub,
      initialDelayMs: 0,
      pollIntervalMs: 10,
    });

    await assert.rejects(
      () =>
        client.solve({
          type: "PopularCaptchaToken",
          websiteURL: VALID_URL,
          websiteKey: VALID_SITEKEY,
          proxy: "http://203.0.113.10:8080",
        }),
      (err: unknown) => {
        assert.ok(err instanceof SolveError);
        assert.equal(err.errorCode, "ERROR_PROXY_BANNED");
        assert.equal(err.httpStatus, 200);
        assert.equal(err.taskId, "task-fail-1");
        assert.equal(err.requestId, "req-fail-hdr");
        return true;
      },
    );
    assert.equal(pollCalls, 1);
  });

  it("solve() throws TimeoutError containing taskId when solveTimeoutMs expires", async () => {
    const fetchStub: FetchLike = async (input) => {
      if (String(input).endsWith("/createTask")) {
        return jsonResponse({ errorId: 0, taskId: "task-slow" });
      }
      return jsonResponse({ errorId: 0, taskId: "task-slow", status: "processing" });
    };

    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      fetch: fetchStub,
      initialDelayMs: 5,
      pollIntervalMs: 15,
      maxPollIntervalMs: 15,
    });

    await assert.rejects(
      () =>
        client.solve(
          {
            type: "PopularCaptchaTokenProxyLess",
            websiteURL: VALID_URL,
            websiteKey: VALID_SITEKEY,
          },
          { solveTimeoutMs: 45 },
        ),
      (err: unknown) => {
        assert.ok(err instanceof TimeoutError);
        assert.equal(err.errorCode, "SDK_TIMEOUT");
        assert.equal(err.taskId, "task-slow");
        return true;
      },
    );
  });

  it("solve() aborts immediately (<50ms) during polling sleep when AbortSignal fires", async () => {
    const fetchStub: FetchLike = async (input) => {
      if (String(input).endsWith("/createTask")) {
        return jsonResponse({ errorId: 0, taskId: "task-abort" });
      }
      return jsonResponse({ errorId: 0, taskId: "task-abort", status: "processing" });
    };

    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      fetch: fetchStub,
      initialDelayMs: 5_000,
      pollIntervalMs: 5_000,
    });

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);

    const start = Date.now();
    await assert.rejects(
      () =>
        client.solve(
          {
            type: "PopularCaptchaTokenProxyLess",
            websiteURL: VALID_URL,
            websiteKey: VALID_SITEKEY,
          },
          { signal: controller.signal },
        ),
      (err: unknown) => {
        assert.ok(err instanceof AbortError);
        assert.equal(err.errorCode, "SDK_ABORTED");
        return true;
      },
    );
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 200, `Expected fast abort during sleep, got ${elapsed}ms`);
  });

  it("anti-double-charge: createTask NEVER retries on NetworkError, 500, 502, or 504 by default", async () => {
    const scenarios: Array<{ name: string; responder: () => Promise<Response>; expectedErr: Function }> = [
      {
        name: "network disconnect",
        responder: async () => {
          throw new TypeError("socket hang up");
        },
        expectedErr: NetworkError,
      },
      {
        name: "HTTP 500 ERROR_INTERNAL",
        responder: async () =>
          jsonResponse(
            {
              errorId: 1,
              errorCode: "ERROR_INTERNAL",
              errorDescription: "An unexpected server error occurred.",
              requestId: "req-500",
            },
            500,
          ),
        expectedErr: ServerError,
      },
      {
        name: "HTTP 502 bad gateway",
        responder: async () => new Response("Bad Gateway", { status: 502 }),
        expectedErr: ServerError,
      },
      {
        name: "HTTP 504 ERROR_GATEWAY_TIMEOUT",
        responder: async () =>
          jsonResponse(
            {
              errorId: 1,
              errorCode: "ERROR_GATEWAY_TIMEOUT",
              errorDescription: "The gateway timed out waiting for an internal service.",
              requestId: "req-504",
            },
            504,
          ),
        expectedErr: ServerError,
      },
    ];

    for (const scenario of scenarios) {
      let calls = 0;
      const client = new SolvemoorClient({
        apiKey: TEST_API_KEY,
        maxRetries: 3,
        fetch: async () => {
          calls++;
          return scenario.responder();
        },
      });

      await assert.rejects(
        () =>
          client.createTask({
            type: "PopularCaptchaTokenProxyLess",
            websiteURL: VALID_URL,
            websiteKey: VALID_SITEKEY,
          }),
        (err: unknown) => err instanceof scenario.expectedErr,
        `Failed scenario: ${scenario.name}`,
      );
      assert.equal(calls, 1, `createTask must call fetch exactly once on ${scenario.name}`);
    }
  });

  it("createTask retries guaranteed pre-hold 429 and 503 errors while honoring Retry-After", async () => {
    let calls = 0;
    const fetchStub: FetchLike = async () => {
      calls++;
      if (calls === 1) {
        return jsonResponse(
          {
            errorId: 1,
            errorCode: "ERROR_RATE_LIMITED",
            errorDescription: "The key exceeded its rate limit. Check Retry-After.",
            requestId: "req-429",
          },
          429,
          { "Retry-After": "0" },
        );
      }
      if (calls === 2) {
        return jsonResponse(
          {
            errorId: 1,
            errorCode: "ERROR_NO_SLOT_AVAILABLE",
            errorDescription: "No matching worker or queue capacity is available. Check Retry-After.",
            requestId: "req-503",
          },
          503,
          { "Retry-After": "0" },
        );
      }
      return jsonResponse({ errorId: 0, taskId: "task-after-retry" });
    };

    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      maxRetries: 3,
      fetch: fetchStub,
    });

    const res = await client.createTask({
      type: "PopularCaptchaTokenProxyLess",
      websiteURL: VALID_URL,
      websiteKey: VALID_SITEKEY,
    });

    assert.equal(calls, 3);
    assert.equal(res.taskId, "task-after-retry");
  });

  it("getTaskResult and getBalance retry on 500 and network errors safely", async () => {
    let calls = 0;
    const fetchStub: FetchLike = async () => {
      calls++;
      if (calls === 1) {
        throw new TypeError("ECONNRESET");
      }
      if (calls === 2) {
        return jsonResponse(
          {
            errorId: 1,
            errorCode: "ERROR_INTERNAL",
            errorDescription: "An unexpected server error occurred.",
            requestId: "req-err",
          },
          500,
        );
      }
      return jsonResponse({ errorId: 0, balance: 5.5, prices: {} });
    };

    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      maxRetries: 3,
      fetch: fetchStub,
    });

    const bal = await client.getBalance();
    assert.equal(calls, 3);
    assert.equal(bal.balanceDecimal, "5.5");
  });

  it("surfaces RateLimitError with retryAfterSeconds and ServiceUnavailableError when retries exhausted", async () => {
    const client429 = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      maxRetries: 0,
      fetch: async () =>
        jsonResponse(
          {
            errorId: 1,
            errorCode: "ERROR_RATE_LIMITED",
            errorDescription: "The key exceeded its rate limit. Check Retry-After.",
            requestId: "req-rl",
          },
          429,
          { "Retry-After": "12" },
        ),
    });

    await assert.rejects(
      () => client429.getBalance(),
      (err: unknown) => {
        assert.ok(err instanceof RateLimitError);
        assert.equal(err.retryAfterSeconds, 12);
        assert.equal(err.retryAfterMs, 12_000);
        assert.equal(err.requestId, "req-rl");
        assert.equal(err.retryable, true);
        return true;
      },
    );

    const client503 = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      maxRetries: 0,
      fetch: async () =>
        jsonResponse(
          {
            errorId: 1,
            errorCode: "ERROR_MAINTENANCE",
            errorDescription: "The service is in maintenance mode.",
            requestId: "req-maint",
          },
          503,
          { "Retry-After": "60" },
        ),
    });

    await assert.rejects(
      () => client503.getBalance(),
      (err: unknown) => {
        assert.ok(err instanceof ServiceUnavailableError);
        assert.equal(err.retryAfterSeconds, 60);
        assert.equal(err.safeToRetryCreateTask, true);
        return true;
      },
    );
  });

  it("maps 401/402/404/410 client API errors cleanly and validates inputs fail-fast", async () => {
    const makeClient = (code: string, status: number, desc = "err") =>
      new SolvemoorClient({
        apiKey: TEST_API_KEY,
        maxRetries: 0,
        fetch: async () =>
          jsonResponse({ errorId: 1, errorCode: code, errorDescription: desc, requestId: "r" }, status),
      });

    await assert.rejects(
      () => makeClient("ERROR_KEY_DOES_NOT_EXIST", 401).getBalance(),
      (e) => e instanceof AuthError,
    );
    await assert.rejects(
      () =>
        makeClient("ERROR_ZERO_BALANCE", 402).createTask({
          type: "PopularCaptchaTokenProxyLess",
          websiteURL: VALID_URL,
          websiteKey: VALID_SITEKEY,
        }),
      (e) => e instanceof BalanceError,
    );
    await assert.rejects(
      () => makeClient("ERROR_NO_SUCH_TASK", 404).getTaskResult("00000000-0000-4000-8000-000000000000"),
      (e) => e instanceof TaskNotFoundError,
    );
    await assert.rejects(
      () => makeClient("ERROR_TASK_EXPIRED", 410).getTaskResult("00000000-0000-4000-8000-000000000000"),
      (e) => e instanceof TaskExpiredError,
    );

    // Client-side fail-fast validation (0 network calls)
    let called = false;
    const localClient = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      fetch: async () => {
        called = true;
        return jsonResponse({});
      },
    });

    await assert.rejects(
      () =>
        localClient.createTask({
          type: "PopularCaptchaTokenProxyLess",
          websiteURL: "ftp://example.com",
          websiteKey: VALID_SITEKEY,
        }),
      (e: unknown) => e instanceof ValidationError && e.errorCode === "ERROR_INVALID_WEBSITE_URL",
    );
    await assert.rejects(
      () =>
        localClient.createTask({
          type: "PopularCaptchaTokenProxyLess",
          websiteURL: VALID_URL,
          websiteKey: "not-a-uuid",
        }),
      (e: unknown) => e instanceof ValidationError && e.errorCode === "ERROR_INVALID_WEBSITE_KEY",
    );
    assert.equal(called, false);
  });

  it("blocks insecure http:// for non-localhost unless allowInsecureHttp is enabled", () => {
    assert.throws(
      () => new SolvemoorClient({ apiKey: TEST_API_KEY, baseUrl: "http://api.solvemoor.com" }),
      (e: unknown) => e instanceof ValidationError && e.field === "baseUrl",
    );

    // localhost and 127.0.0.1 are permitted
    const local = new SolvemoorClient({ apiKey: TEST_API_KEY, baseUrl: "http://localhost:8080" });
    assert.equal(local.baseUrl, "http://localhost:8080");

    const explicit = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      baseUrl: "http://internal-gateway.local",
      allowInsecureHttp: true,
    });
    assert.equal(explicit.baseUrl, "http://internal-gateway.local");
  });

  it("fails fast without overshooting deadline when Retry-After exceeds solveTimeoutMs", async () => {
    let calls = 0;
    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      maxRetries: 3,
      fetch: async () => {
        calls++;
        return jsonResponse(
          {
            errorId: 1,
            errorCode: "ERROR_RATE_LIMITED",
            errorDescription: "The key exceeded its rate limit. Check Retry-After.",
            requestId: "req-rl-long",
          },
          429,
          { "Retry-After": "60" },
        );
      },
    });

    const start = Date.now();
    await assert.rejects(
      () =>
        client.solve(
          {
            type: "PopularCaptchaTokenProxyLess",
            websiteURL: VALID_URL,
            websiteKey: VALID_SITEKEY,
          },
          { solveTimeoutMs: 100 },
        ),
      (err: unknown) => err instanceof RateLimitError && err.retryAfterSeconds === 60,
    );
    const elapsed = Date.now() - start;
    assert.equal(calls, 1);
    assert.ok(elapsed < 250, `Expected fast fail when Retry-After > deadline, got ${elapsed}ms`);
  });

  it("extracts exact decimals even when string values contain fake numeric keys", async () => {
    const rawJson =
      '{"note":"\\"balance\\": 999.99","errorId":0,"balance":0.00060001,"prices":{"PopularCaptchaToken":1234567890.12345678}}';
    const client = new SolvemoorClient({
      apiKey: TEST_API_KEY,
      fetch: async () => jsonResponse(rawJson),
    });
    const bal = await client.getBalance();
    assert.equal(bal.balanceDecimal, "0.00060001");
    assert.equal(bal.pricesDecimal.PopularCaptchaToken, "1234567890.12345678");
  });

  it("guards against accidental browser execution unless dangerouslyAllowBrowser is set", () => {
    const g = globalThis as Record<string, unknown>;
    const prevWin = g.window;
    const prevDoc = g.document;
    try {
      g.window = {};
      g.document = {};
      assert.throws(
        () => new SolvemoorClient({ apiKey: TEST_API_KEY, fetch: async () => jsonResponse({}) }),
        (err: unknown) => err instanceof ValidationError,
      );
      const allowed = new SolvemoorClient({
        apiKey: TEST_API_KEY,
        dangerouslyAllowBrowser: true,
        fetch: async () => jsonResponse({}),
      });
      assert.equal(allowed.baseUrl, "https://api.solvemoor.com");
    } finally {
      if (prevWin === undefined) delete g.window;
      else g.window = prevWin;
      if (prevDoc === undefined) delete g.document;
      else g.document = prevDoc;
    }
  });
});
