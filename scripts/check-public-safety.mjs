#!/usr/bin/env node
// Guards the PUBLIC repository: fails if any tracked/staged file looks like internal
// material or a credential. Run in CI and before every push (`pnpm safety`).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

const rules = [
  { name: "internal-classification", re: /Classification:\**\s*INTERNAL/i },
  { name: "internal-spec-file", path: /SPECIFICATION_INTERNAL/i },
  { name: "anthropic-key", re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "openai-key", re: /sk-(proj-)?[A-Za-z0-9]{32,}/ },
  { name: "stripe-secret", re: /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}/ },
  { name: "stripe-webhook-secret", re: /whsec_[A-Za-z0-9]{16,}/ },
  { name: "cloudflare-token-assignment", re: /CLOUDFLARE_API_TOKEN\s*=\s*["']?[A-Za-z0-9_-]{30,}/ },
  { name: "private-key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const self = "scripts/check-public-safety.mjs";
const failures = [];
for (const f of files) {
  for (const r of rules) if (r.path?.test(f)) failures.push(`${f}: ${r.name}`);
  if (f === self || /\.(png|jpe?g|webp|ico|woff2?|ttf|wasm|pdf|zip)$/i.test(f)) continue;
  let text;
  try { text = readFileSync(f, "utf8"); } catch { continue; }
  for (const r of rules) if (r.re?.test(text)) failures.push(`${f}: ${r.name}`);
}
if (failures.length) {
  console.error("Public-safety check FAILED:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log(`Public-safety check passed (${files.length} files).`);
