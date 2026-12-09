#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sdkRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(sdkRoot, "..", "..");
const checkOnly = process.argv.includes("--check");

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

function runTsc(args) {
  const { cmd, prefixArgs } = findTscCommand();
  const res = spawnSync(cmd, [...prefixArgs, ...args], {
    cwd: sdkRoot,
    stdio: "inherit",
    shell: process.platform === "win32" && cmd.endsWith(".cmd"),
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (checkOnly) {
  runTsc(["-p", "tsconfig.esm.json", "--noEmit"]);
  runTsc(["-p", "tsconfig.cjs.json", "--noEmit"]);
  console.log("TypeScript typecheck passed (ESM + CJS).");
  process.exit(0);
}

fs.rmSync(path.join(sdkRoot, "dist"), { recursive: true, force: true });

runTsc(["-p", "tsconfig.esm.json"]);
runTsc(["-p", "tsconfig.cjs.json"]);

fs.writeFileSync(
  path.join(sdkRoot, "dist", "esm", "package.json"),
  `${JSON.stringify({ type: "module" }, null, 2)}\n`,
  "utf8",
);
fs.writeFileSync(
  path.join(sdkRoot, "dist", "cjs", "package.json"),
  `${JSON.stringify({ type: "commonjs" }, null, 2)}\n`,
  "utf8",
);

console.log("Built @solvemoor/sdk dual ESM + CJS + .d.ts into dist/.");
