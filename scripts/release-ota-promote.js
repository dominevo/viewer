#!/usr/bin/env node

/**
 * Promote the beta OTA to stable: dispatches `viewer-pin.yml` on the server
 * repository with `promote=true`, which copies the beta update to the stable
 * track byte for byte, then prints the run URL.
 * Usage: node scripts/release-ota-promote.js        (takes no argument: there is no tag to name)
 * An OTA lands on beta; run this only on the operator's OK.
 */

const { execFileSync } = require("child_process");

const SERVER_REPO = "dominevo/server";
const WORKFLOW = "viewer-pin.yml";

/** `{ ok: true }` for no arguments, otherwise the reason it refuses. */
function parsePromoteArgs(argv) {
  if (argv.length === 0) return { ok: true };
  const looksLikeTag = argv.some((a) => /^(ota|beta)-|^v?\d+\.\d+/.test(a));
  return {
    ok: false,
    reason: looksLikeTag
      ? "promote takes no tag: the server copies beta to stable byte for byte"
      : "promote takes no arguments",
  };
}

function dispatchArgs() {
  return ["workflow", "run", WORKFLOW, "--repo", SERVER_REPO, "-f", "promote=true"];
}

function main() {
  const parsed = parsePromoteArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`❌ ${parsed.reason}`);
    process.exit(1);
  }
  execFileSync("gh", dispatchArgs(), { stdio: "inherit" });
  const url = execFileSync(
    "gh",
    ["run", "list", "--repo", SERVER_REPO, "--workflow", WORKFLOW, "--limit", "1", "--json", "url", "--jq", ".[0].url"],
    { encoding: "utf8" },
  ).trim();
  console.log(`✅ promote dispatched: ${url}`);
}

if (require.main === module) main();

module.exports = { parsePromoteArgs, dispatchArgs, SERVER_REPO, WORKFLOW };
