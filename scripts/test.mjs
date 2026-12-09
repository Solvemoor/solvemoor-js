#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sdkRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(sdkRoot, "..", "..");

function findTscCommand() {
  const candidates = [
    path.join(sdkRoot, "node_modules", "typescript", "bin", "tsc"),
    path.join(repoRoot, "web", "node_modules", "typescript", "bin", "tsc"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return { cmd: process.execPath, prefixArgs: [candidate] };
    }
  }
  const fallbackCmd = process.platform === "win32" ? "tsc.cmd" : "tsc";
  return { cmd: fallbackCmd, prefixArgs: [] };
}

function findNodeTypesRoot() {
  const localTypes = path.join(sdkRoot, "node_modules", "@types");
  if (fs.existsSync(path.join(localTypes, "node"))) {
    return localTypes;
  }
  const monorepoTypes = path.join(repoRoot, "web", "node_modules", "@types");
  if (fs.existsSync(path.join(monorepoTypes, "node"))) {
    return monorepoTypes;
  }
  return null;
}

// 1. Build dual ESM + CJS dist first so packaging tests can exercise real artifacts
const buildRes = spawnSync(process.execPath, [path.join(__dirname, "build.mjs")], {
  cwd: sdkRoot,
  stdio: "inherit",
});
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

// 2. Compile tests into dist-test/
fs.rmSync(path.join(sdkRoot, "dist-test"), { recursive: true, force: true });

const { cmd, prefixArgs } = findTscCommand();
const tscArgs = ["-p", "tsconfig.test.json"];
const typesRoot = findNodeTypesRoot();
if (typesRoot) {
  tscArgs.push("--typeRoots", typesRoot);
}

const compileRes = spawnSync(cmd, [...prefixArgs, ...tscArgs], {
  cwd: sdkRoot,
  stdio: "inherit",
  shell: process.platform === "win32" && cmd.endsWith(".cmd"),
});
if (compileRes.status !== 0) {
  process.exit(compileRes.status ?? 1);
}

// Ensure Node treats dist-test as ESM
fs.writeFileSync(
  path.join(sdkRoot, "dist-test", "package.json"),
  `${JSON.stringify({ type: "module" }, null, 2)}\n`,
  "utf8",
);

// 3. Collect compiled test files and run via node --test
const testDir = path.join(sdkRoot, "dist-test", "test");
const testFiles = fs
  .readdirSync(testDir)
  .filter((name) => name.endsWith(".test.js"))
  .sort()
  .map((name) => path.join(testDir, name));

if (testFiles.length === 0) {
  console.error("No compiled test files found in dist-test/test.");
  process.exit(1);
}

const testRes = spawnSync(process.execPath, ["--test", ...testFiles], {
  cwd: sdkRoot,
  stdio: "inherit",
});
process.exit(testRes.status ?? 1);
