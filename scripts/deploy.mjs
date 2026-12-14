#!/usr/bin/env node
// Build dist/qsl/ from the static site sources, then deploy with Wrangler.
// Usage: node scripts/deploy.mjs [--dry-run | --build-only]
import { cpSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, "qsl"), { recursive: true });

cpSync(join(root, "index.html"), join(dist, "qsl", "index.html"));
cpSync(join(root, "src"), join(dist, "qsl", "src"), { recursive: true });

// مسیر تازه بدون query برای ثبت در BotFather (کش webview تلگرام را دور می ریزد).
cpSync(join(dist, "qsl", "index.html"), join(dist, "qsl", "v3", "index.html"));
cpSync(join(dist, "qsl", "src"), join(dist, "qsl", "v3", "src"), { recursive: true });

if (!existsSync(join(dist, "qsl", "src", "app.js"))) {
  console.error("dist build failed: src/app.js missing");
  process.exit(1);
}

console.log("dist/qsl built (index.html + src/)");

// فقط ساخت خروجی برای CI؛ خود دپلوی را GitHub Actions انجام می‌دهد.
if (process.argv.includes("--build-only")) process.exit(0);

const dryRun = process.argv.includes("--dry-run");
const wrangler = process.platform === "win32" ? "npx.cmd" : "npx";
const args = ["wrangler", "deploy", ...(dryRun ? ["--dry-run"] : [])];
const res = spawnSync(wrangler, args, {
  stdio: "inherit",
  cwd: root,
  shell: process.platform === "win32",
});
process.exit(res.status ?? 1);
