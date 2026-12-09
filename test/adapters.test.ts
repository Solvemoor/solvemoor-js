import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AntiCaptchaAdapter,
  CapSolverAdapter,
  NopeCHAAdapter,
  SolvemoorClient,
  TwoCaptchaAdapter,
  ValidationError,
  from2Captcha,
  fromAntiCaptcha,
  fromCapSolver,
  fromNopeCHA,
  type FetchLike,
} from "../src/index.js";

const SITEKEY = "11111111-2222-4333-8444-555555555555";
const URL_TARGET = "https://example.com/challenge";
const API_KEY = "sm_live_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createRecordingClient() {
  const submittedTasks: Array<Record<string, unknown>> = [];
  const fetchStub: FetchLike = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/createTask")) {
      const body = JSON.parse(String(init?.body));
      submittedTasks.push(body.task);
      return new Response(JSON.stringify({ errorId: 0, taskId: "task-adapter-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Request-Id": "req-a-1" },
      });
    }
    if (url.endsWith("/getTaskResult")) {
      return new Response(
        '{"errorId":0,"taskId":"task-adapter-1","status":"ready","solution":{"token":"P1_adapter_token","userAgent":"Mozilla/5.0"},"cost":0.0007}',
        {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Request-Id": "req-a-2" },
        },
      );
    }
    if (url.endsWith("/getBalance")) {
      return new Response('{"errorId":0,"balance":42.125,"prices":{}}', {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Request-Id": "req-a-3" },
      });
    }
    return new Response("Not Found", { status: 404 });
  };

  const client = new SolvemoorClient({
    apiKey: API_KEY,
    fetch: fetchStub,
    initialDelayMs: 0,
    pollIntervalMs: 5,
  });
  return { client, submittedTasks };
}

describe("Migration Adapters", () => {
  it("NopeCHAAdapter maps proxyless, proxy, invisible, and enterprise rqdata accurately", async () => {
    const { client, submittedTasks } = createRecordingClient();
    const nopecha = fromNopeCHA(client);
    assert.ok(nopecha instanceof NopeCHAAdapter);

    const token1 = await nopecha.solveToken({
      type: "hcaptcha",
      sitekey: SITEKEY,
      url: URL_TARGET,
    });
    assert.equal(token1, "P1_adapter_token");
    assert.equal(submittedTasks[0]!.type, "PopularCaptchaTokenProxyLess");
    assert.equal(submittedTasks[0]!.websiteURL, URL_TARGET);
    assert.equal(submittedTasks[0]!.websiteKey, SITEKEY);

    const token2 = await nopecha.solveToken({
      type: "hcaptcha_enterprise",
      sitekey: SITEKEY,
      url: URL_TARGET,
      invisible: true,
      data: { rqdata: "rq-nopecha" },
      useragent: "CustomUA/1.0",
      proxy: { scheme: "socks5", host: "203.0.113.10", port: 1080, username: "u", password: "p" },
    });
    assert.equal(token2, "P1_adapter_token");
    assert.equal(submittedTasks[1]!.type, "PopularCaptchaEnterpriseInvisibleToken");
    assert.equal(submittedTasks[1]!.rqdata, "rq-nopecha");
    assert.equal(submittedTasks[1]!.userAgent, "CustomUA/1.0");
    assert.deepEqual(submittedTasks[1]!.proxy, {
      host: "203.0.113.10",
      port: 1080,
      type: "socks5",
      username: "u",
      password: "p",
    });

    await assert.rejects(
      () => nopecha.solveToken({ type: "recaptcha2", sitekey: SITEKEY, url: URL_TARGET }),
      (err: unknown) => err instanceof ValidationError && err.errorCode === "ERROR_TASK_TYPE_NOT_SUPPORTED",
    );
  });

  it("TwoCaptchaAdapter maps proxy + proxytype, invisible, enterprise, and balance", async () => {
    const { client, submittedTasks } = createRecordingClient();
    const solver = from2Captcha(client);
    assert.ok(solver instanceof TwoCaptchaAdapter);

    const res = await solver.hcaptcha({
      sitekey: SITEKEY,
      pageurl: URL_TARGET,
      invisible: 1,
      enterprise: true,
      data: "rq-2captcha",
      proxy: "user:pass@203.0.113.20:8080",
      proxytype: "HTTPS",
    });
    assert.equal(res.data, "P1_adapter_token");
    assert.equal(res.id, "task-adapter-1");
    assert.equal(res.costDecimal, "0.0007");
    assert.equal(submittedTasks[0]!.type, "PopularCaptchaEnterpriseInvisibleToken");
    assert.equal(submittedTasks[0]!.proxy, "https://user:pass@203.0.113.20:8080");
    assert.equal(submittedTasks[0]!.rqdata, "rq-2captcha");

    const bal = await solver.balance();
    assert.equal(bal, 42.125);
  });

  it("CapSolverAdapter maps HCaptchaTask, HCaptchaTaskProxyLess, HCaptchaEnterpriseTask, and rejects unsupported", async () => {
    const { client, submittedTasks } = createRecordingClient();
    const solver = fromCapSolver(client);
    assert.ok(solver instanceof CapSolverAdapter);

    const r1 = await solver.solve({
      type: "HCaptchaTaskProxyLess",
      websiteURL: URL_TARGET,
      websiteKey: SITEKEY,
      isInvisible: true,
    });
    assert.equal(r1.status, "ready");
    assert.equal(r1.solution.gRecaptchaResponse, "P1_adapter_token");
    assert.equal(r1.solution.token, "P1_adapter_token");
    assert.equal(submittedTasks[0]!.type, "PopularCaptchaInvisibleTokenProxyLess");

    await solver.solve({
      type: "HCaptchaTask",
      websiteURL: URL_TARGET,
      websiteKey: SITEKEY,
      proxy: "http:203.0.113.30:8080:usr:pwd",
    });
    assert.equal(submittedTasks[1]!.type, "PopularCaptchaToken");
    assert.deepEqual(submittedTasks[1]!.proxy, {
      type: "http",
      host: "203.0.113.30",
      port: 8080,
      username: "usr",
      password: "pwd",
    });

    await solver.solve({
      type: "HCaptchaEnterpriseTask",
      websiteURL: URL_TARGET,
      websiteKey: SITEKEY,
      proxyAddress: "203.0.113.31",
      proxyPort: 8080,
      proxyType: "http",
      enterprisePayload: { rqdata: "rq-capsolver" },
    });
    assert.equal(submittedTasks[2]!.type, "PopularCaptchaEnterpriseToken");
    assert.equal(submittedTasks[2]!.rqdata, "rq-capsolver");

    await assert.rejects(
      () =>
        solver.solve({
          type: "HCaptchaEnterpriseTaskProxyLess",
          websiteURL: URL_TARGET,
          websiteKey: SITEKEY,
        }),
      (err: unknown) => err instanceof ValidationError && err.errorCode === "ERROR_TASK_TYPE_NOT_SUPPORTED",
    );

    await assert.rejects(
      () =>
        solver.solve({
          type: "AntiTurnstileTaskProxyLess",
          websiteURL: URL_TARGET,
          websiteKey: SITEKEY,
        }),
      (err: unknown) => err instanceof ValidationError && err.errorCode === "ERROR_TASK_TYPE_NOT_SUPPORTED",
    );
  });

  it("AntiCaptchaAdapter maps solveHCaptchaProxyless, solveHCaptchaProxyOn, and solveTask", async () => {
    const { client, submittedTasks } = createRecordingClient();
    const ac = fromAntiCaptcha(client);
    assert.ok(ac instanceof AntiCaptchaAdapter);

    const t1 = await ac.solveHCaptchaProxyless(URL_TARGET, SITEKEY, "UA/2", false);
    assert.equal(t1, "P1_adapter_token");
    assert.equal(submittedTasks[0]!.type, "PopularCaptchaTokenProxyLess");
    assert.equal(submittedTasks[0]!.userAgent, "UA/2");

    const t2 = await ac.solveHCaptchaProxyOn(
      URL_TARGET,
      SITEKEY,
      "socks5",
      "203.0.113.40",
      1080,
      "login",
      "secret",
      "UA/3",
      true,
      { rqdata: "rq-ac" },
    );
    assert.equal(t2, "P1_adapter_token");
    assert.equal(submittedTasks[1]!.type, "PopularCaptchaEnterpriseInvisibleToken");
    assert.deepEqual(submittedTasks[1]!.proxy, {
      host: "203.0.113.40",
      port: 1080,
      type: "socks5",
      username: "login",
      password: "secret",
    });
    assert.equal(submittedTasks[1]!.rqdata, "rq-ac");

    const r3 = await ac.solveTask({
      type: "HCaptchaTask",
      websiteURL: URL_TARGET,
      websiteKey: SITEKEY,
      proxyType: "http",
      proxyAddress: "203.0.113.41",
      proxyPort: "8080",
    });
    assert.equal(r3.solution.gRecaptchaResponse, "P1_adapter_token");
    assert.equal(submittedTasks[2]!.type, "PopularCaptchaToken");

    await assert.rejects(
      () =>
        ac.solveTask({
          type: "ImageToTextTask",
          websiteURL: URL_TARGET,
          websiteKey: SITEKEY,
        }),
      (err: unknown) => err instanceof ValidationError && err.errorCode === "ERROR_TASK_TYPE_NOT_SUPPORTED",
    );
  });
});
