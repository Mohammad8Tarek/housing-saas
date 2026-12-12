#!/usr/bin/env node
/**
 * Dependency gate for CI.
 *
 * `pnpm audit` reports everything, including advisories in build-only tooling
 * that the deployed server never runs. Failing the build on all of it would
 * turn the pipeline red on day one and teach everyone to ignore it. This gate
 * fails on:
 *   - any critical advisory, always;
 *   - any high advisory that is not in .audit-baseline.json;
 *   - a baseline entry that has passed its review date (so the list cannot rot).
 *
 * Usage: node scripts/ci/audit-gate.mjs [--audit path/to/audit.json]
 */

import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const baselinePath = resolve(repoRoot, ".audit-baseline.json");

function readAuditJson() {
  const argIndex = process.argv.indexOf("--audit");
  if (argIndex > -1 && process.argv[argIndex + 1]) {
    return JSON.parse(readFileSync(process.argv[argIndex + 1], "utf8"));
  }
  try {
    const out = execFileSync("pnpm", ["audit", "--json"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return JSON.parse(out);
  } catch (err) {
    // pnpm exits non-zero when it finds anything; the JSON is still on stdout.
    if (err.stdout) {
      try {
        return JSON.parse(err.stdout);
      } catch {
        /* fall through */
      }
    }
    throw new Error("Could not read pnpm audit output");
  }
}

const audit = readAuditJson();
const advisories = Object.values(audit.advisories ?? {});
const baseline = existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, "utf8"))
  : { accepted: [] };
const accepted = new Map(
  (baseline.accepted ?? []).map((entry) => [entry.id, entry]),
);

const today = new Date().toISOString().slice(0, 10);
const failures = [];
const expired = [];
const acceptedHits = [];

for (const advisory of advisories) {
  const id = advisory.github_advisory_id ?? `advisory-${advisory.id}`;
  const severity = String(advisory.severity ?? "").toLowerCase();
  const entry = accepted.get(id);

  if (entry && entry.expires && entry.expires < today) {
    expired.push(`${id} (${advisory.module_name}) expired ${entry.expires}`);
  }

  if (severity === "critical") {
    failures.push(
      `CRITICAL ${advisory.module_name}: ${advisory.title} (${id}) — fix before merging`,
    );
    continue;
  }
  if (severity !== "high") continue;

  if (entry && !(entry.expires && entry.expires < today)) {
    acceptedHits.push(`${advisory.module_name} (${id}) — ${entry.reason ?? "accepted"}`);
    continue;
  }
  failures.push(`HIGH ${advisory.module_name}: ${advisory.title} (${id})`);
}

const counts = audit.metadata?.vulnerabilities ?? {};
console.log(
  `pnpm audit: ${counts.critical ?? 0} critical, ${counts.high ?? 0} high, ` +
    `${counts.moderate ?? 0} moderate, ${counts.low ?? 0} low`,
);
if (acceptedHits.length) {
  console.log(`\nAccepted (baseline, not failing the build):`);
  for (const line of acceptedHits) console.log(`  - ${line}`);
}
if (expired.length) {
  console.log(`\nBaseline entries past their review date:`);
  for (const line of expired) console.log(`  - ${line}`);
}
if (failures.length) {
  console.error(`\nFailing on ${failures.length} advisory(ies):`);
  for (const line of failures) console.error(`  - ${line}`);
  process.exit(1);
}
if (expired.length) {
  console.error(
    "\nFailing: review the expired baseline entries and either fix them or extend the date.",
  );
  process.exit(1);
}
console.log("\nDependency gate passed.");
