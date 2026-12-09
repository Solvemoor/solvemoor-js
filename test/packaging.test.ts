import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// dist-test/test/ -> sdks/typescript
const SDK_ROOT = path.resolve(__dirname, "..", "..");

describe("Dual ESM + CJS Build & Type Declarations", () => {
  it("emits ESM, CJS, package.json markers, and .d.ts files cleanly", () => {
    const requiredFiles = [
      "dist/esm/package.json",
      "dist/esm/index.js",
      "dist/esm/index.d.ts",
      "dist/esm/compat.js",
      "dist/esm/compat.d.ts",
      "dist/esm/adapters/index.js",
      "dist/esm/adapters/index.d.ts",
      "dist/cjs/package.json",
      "dist/cjs/index.js",
      "dist/cjs/index.d.ts",
      "dist/cjs/compat.js",
      "dist/cjs/compat.d.ts",
      "dist/cjs/adapters/index.js",
      "dist/cjs/adapters/index.d.ts",
    ];
    for (const rel of requiredFiles) {
      assert.ok(fs.existsSync(path.join(SDK_ROOT, rel)), `Missing built artifact: ${rel}`);
    }
  });

  it("loads both ESM (import) and CJS (require) bundles cleanly at runtime", async () => {
    const esmEntry = pathToFileURL(path.join(SDK_ROOT, "dist", "esm", "index.js")).href;
    const esmCompat = pathToFileURL(path.join(SDK_ROOT, "dist", "esm", "compat.js")).href;

    const esmMod = await import(esmEntry);
    const esmCompatMod = await import(esmCompat);

    assert.equal(typeof esmMod.SolvemoorClient, "function");
    assert.equal(esmMod.TASK_TYPES.length, 6);
    assert.equal(esmMod.CLIENT_ERROR_CODES.length, 32);
    assert.equal(typeof esmCompatMod.fromCapSolver, "function");
    assert.equal(typeof esmCompatMod.from2Captcha, "function");
    assert.equal(typeof esmCompatMod.fromNopeCHA, "function");
    assert.equal(typeof esmCompatMod.fromAntiCaptcha, "function");

    const require = createRequire(import.meta.url);
    const cjsMod = require(path.join(SDK_ROOT, "dist", "cjs", "index.js"));
    const cjsCompatMod = require(path.join(SDK_ROOT, "dist", "cjs", "compat.js"));

    assert.equal(typeof cjsMod.SolvemoorClient, "function");
    assert.equal(cjsMod.TASK_TYPES.length, 6);
    assert.equal(cjsMod.CLIENT_ERROR_CODES.length, 32);
    assert.equal(typeof cjsCompatMod.fromCapSolver, "function");
    assert.equal(typeof cjsCompatMod.from2Captcha, "function");
    assert.equal(typeof cjsCompatMod.fromNopeCHA, "function");
    assert.equal(typeof cjsCompatMod.fromAntiCaptcha, "function");
  });

  it("excludes confidential upstream vendor references across manifest, source, and dist", () => {
    const pattern = /any[\s_.-]*solv/i;
    const filesToCheck: string[] = [
      path.join(SDK_ROOT, "package.json"),
      path.join(SDK_ROOT, "README.md"),
    ];
    const collectFiles = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          collectFiles(full);
        } else if (entry.isFile()) {
          filesToCheck.push(full);
        }
      }
    };
    collectFiles(path.join(SDK_ROOT, "src"));
    collectFiles(path.join(SDK_ROOT, "test"));
    collectFiles(path.join(SDK_ROOT, "dist"));

    for (const file of filesToCheck) {
      const content = fs.readFileSync(file, "utf8");
      assert.equal(
        pattern.test(content),
        false,
        `Confidential vendor string found in ${path.relative(SDK_ROOT, file)}`,
      );
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(SDK_ROOT, "package.json"), "utf8")) as {
      version: string;
    };
    assert.equal(pkg.version, "0.1.1");
  });
});
