import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import util from "node:util";
import {
  AuthError,
  AuthenticationError,
  BalanceError,
  CLIENT_ERROR_CATALOG,
  CLIENT_ERROR_CODES,
  InsufficientBalanceError,
  NetworkError,
  RateLimitError,
  ServerError,
  ServiceUnavailableError,
  SolveError,
  SolvemoorClient,
  TASK_TYPES,
  TaskExpiredError,
  TaskFailedError,
  TaskNotFoundError,
  ValidationError,
  createApiError,
  extractFieldFromDescription,
  parseRetryAfterSeconds,
  redactProxy,
  redactSecrets,
  type ClientErrorCode,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// dist-test/test/ -> sdks/typescript -> sdks -> repo root
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");

function parseGoClientErrors(goSource: string): Array<{
  code: string;
  httpStatus: number;
  description: string;
}> {
  const blockMatch = /var ClientErrors = \[\]Error\{([\s\S]*?)\n\}/.exec(goSource);
  assert.ok(blockMatch, "Could not locate var ClientErrors block in gateway/internal/errs/errors.go");
  const block = blockMatch[1]!;

  const entries: Array<{ code: string; httpStatus: number; description: string }> = [];
  const lineRegex =
    /\{Code:\s*"([^"]+)",\s*HTTPStatus:\s*(\d+),\s*Description:\s*"([^"]+)",\s*Group:\s*GroupClient\}/g;

  let match: RegExpExecArray | null;
  while ((match = lineRegex.exec(block)) !== null) {
    entries.push({
      code: match[1]!,
      httpStatus: Number.parseInt(match[2]!, 10),
      description: match[3]!,
    });
  }
  return entries;
}

function parseOpenApiTaskTypes(openApiYaml: string): string[] {
  const match = /    TaskType:\r?\n      type: string\r?\n      enum:\r?\n((?:        - [^\r\n]+\r?\n)+)/.exec(
    openApiYaml,
  );
  assert.ok(match, "Could not locate TaskType enum in docs/openapi.yaml");
  return match[1]!
    .trim()
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*-\s*/, "").trim());
}

describe("Contract Parity — gateway/internal/errs/errors.go & docs/openapi.yaml", () => {
  it("CLIENT_ERROR_CODES & CLIENT_ERROR_CATALOG match gateway/internal/errs/errors.go 100% (32/32)", () => {
    const errorsGoPath = path.join(REPO_ROOT, "gateway", "internal", "errs", "errors.go");
    const goSource = fs.readFileSync(errorsGoPath, "utf8");
    const goErrors = parseGoClientErrors(goSource);

    assert.equal(goErrors.length, 32, "Expected 32 ClientErrors in Go catalog");
    assert.equal(CLIENT_ERROR_CODES.length, 32, "Expected 32 CLIENT_ERROR_CODES in TS SDK");

    const goCodes = goErrors.map((e) => e.code);
    assert.deepEqual([...CLIENT_ERROR_CODES], goCodes);

    for (const goEntry of goErrors) {
      const sdkEntry = CLIENT_ERROR_CATALOG[goEntry.code as ClientErrorCode];
      assert.ok(sdkEntry, `Missing catalog entry for ${goEntry.code}`);
      assert.equal(sdkEntry.httpStatus, goEntry.httpStatus, `HTTP status mismatch for ${goEntry.code}`);
      assert.equal(sdkEntry.description, goEntry.description, `Description mismatch for ${goEntry.code}`);

      const err = createApiError({ errorCode: goEntry.code, requestId: "req-parity" });
      assert.equal(err.errorCode, goEntry.code);
      assert.equal(err.code, goEntry.code);
      assert.equal(err.httpStatus, goEntry.httpStatus);
      assert.equal(err.errorDescription, goEntry.description);
      assert.equal(err.requestId, "req-parity");
    }
  });

  it("TASK_TYPES matches docs/openapi.yaml TaskType enum 100% (6/6)", () => {
    const openApiPath = path.join(REPO_ROOT, "docs", "openapi.yaml");
    const yaml = fs.readFileSync(openApiPath, "utf8");
    const specTypes = parseOpenApiTaskTypes(yaml);

    assert.equal(specTypes.length, 6);
    assert.deepEqual([...TASK_TYPES], specTypes);
  });

  it("maps every error category to its exact subclass and alias", () => {
    assert.ok(createApiError({ errorCode: "ERROR_KEY_DISABLED" }) instanceof AuthError);
    assert.ok(createApiError({ errorCode: "ERROR_BLOCKED" }) instanceof AuthenticationError);
    assert.ok(createApiError({ errorCode: "ERROR_ZERO_BALANCE" }) instanceof BalanceError);
    assert.ok(createApiError({ errorCode: "ERROR_ZERO_BALANCE" }) instanceof InsufficientBalanceError);
    assert.ok(createApiError({ errorCode: "ERROR_MISSING_FIELD" }) instanceof ValidationError);
    assert.ok(createApiError({ errorCode: "ERROR_NO_SUCH_TASK" }) instanceof TaskNotFoundError);
    assert.ok(createApiError({ errorCode: "ERROR_TASK_EXPIRED" }) instanceof TaskExpiredError);
    assert.ok(createApiError({ errorCode: "ERROR_CAPTCHA_UNSOLVABLE" }) instanceof SolveError);
    assert.ok(createApiError({ errorCode: "ERROR_WORKER_FAILURE" }) instanceof TaskFailedError);
    assert.ok(createApiError({ errorCode: "ERROR_RATE_LIMITED" }) instanceof RateLimitError);
    assert.ok(createApiError({ errorCode: "ERROR_NO_SLOT_AVAILABLE" }) instanceof ServiceUnavailableError);
    assert.ok(createApiError({ errorCode: "ERROR_INTERNAL" }) instanceof ServerError);
  });

  it("parses Field: <name>. from descriptions and Retry-After integer/HTTP-date headers", () => {
    assert.equal(extractFieldFromDescription("A required field is missing. Field: rqdata."), "rqdata");
    assert.equal(extractFieldFromDescription("No field marker here."), undefined);

    const err = createApiError({
      errorCode: "ERROR_MISSING_FIELD",
      errorDescription: "A required field is missing. Field: rqdata.",
    });
    assert.equal(err.field, "rqdata");

    assert.equal(parseRetryAfterSeconds("42"), 42);
    assert.equal(parseRetryAfterSeconds("0"), 0);
    assert.equal(parseRetryAfterSeconds("invalid"), undefined);

    const nowMs = Date.UTC(2026, 11, 5, 10, 0, 0);
    assert.equal(parseRetryAfterSeconds("Sat, 05 Dec 2026 10:00:15 GMT", nowMs), 15);
  });
});

describe("Security — Zero Secret Leakage & Redaction", () => {
  const secretKey = "sm_live_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const secretProxyPass = "SuperSecretProxyPass99!";
  const secretRqdata = "rqdata_sensitive_challenge_payload_xyz";

  it("never leaks apiKey via JSON.stringify, Object.keys, or util.inspect", () => {
    const client = new SolvemoorClient({
      apiKey: secretKey,
      fetch: async () => new Response("{}"),
    });

    const jsonOut = JSON.stringify(client);
    const inspectOut = util.inspect(client);
    const keys = Object.keys(client);

    assert.ok(!jsonOut.includes(secretKey), "JSON.stringify leaked apiKey");
    assert.ok(!jsonOut.includes("sm_live_"), "JSON.stringify leaked apiKey prefix");
    assert.ok(!inspectOut.includes(secretKey), "util.inspect leaked apiKey");
    assert.ok(!inspectOut.includes("sm_live_"), "util.inspect leaked apiKey prefix");
    assert.ok(!keys.includes("apiKey"), "apiKey must not be an enumerable property");
  });

  it("redacts apiKey, proxy credentials, and rqdata from network error messages", async () => {
    const client = new SolvemoorClient({
      apiKey: secretKey,
      maxRetries: 0,
      fetch: async () => {
        throw new Error(
          `connect failed with key ${secretKey} proxy http://alice:${secretProxyPass}@203.0.113.5:8080 rqdata=${secretRqdata}`,
        );
      },
    });

    await assert.rejects(
      () =>
        client.createTask({
          type: "PopularCaptchaEnterpriseToken",
          websiteURL: "https://example.com",
          websiteKey: "00000000-0000-4000-8000-000000000000",
          proxy: `http://alice:${secretProxyPass}@203.0.113.5:8080`,
          rqdata: secretRqdata,
        }),
      (err: unknown) => {
        assert.ok(err instanceof NetworkError);
        const combined = `${err.message}\n${err.stack ?? ""}\n${JSON.stringify(err)}`;
        assert.ok(!combined.includes(secretKey), "apiKey leaked into NetworkError");
        assert.ok(!combined.includes(secretProxyPass), "proxy password leaked into NetworkError");
        assert.ok(!combined.includes(secretRqdata), "rqdata leaked into NetworkError");
        return true;
      },
    );
  });

  it("redactSecrets and redactProxy scrub credentials accurately", () => {
    const scrubbed = redactSecrets(
      `Authorization sm_live_1234567890abcdef socks5://bob:mySecret@198.51.100.1:1080`,
    );
    assert.ok(!scrubbed.includes("sm_live_1234567890abcdef"));
    assert.ok(!scrubbed.includes("mySecret"));

    assert.equal(
      redactProxy({ host: "198.51.100.1", port: 8080, username: "bob", password: "pw", type: "http" }),
      "http://[REDACTED]@198.51.100.1:8080",
    );
    assert.equal(
      redactProxy("https://bob:pw@198.51.100.1:8443"),
      "https://[REDACTED]@198.51.100.1:8443",
    );
  });
});
