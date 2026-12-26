#!/usr/bin/env node

/**
 * Dominevo native release — ONE command for iOS and Android.
 * Usage: node scripts/release-native.js [patch|minor|major]   (default patch)
 *
 * Bumps version (package.json), runtimeVersion, iOS buildNumber and Android
 * versionCode together, writes public/native-release.json, commits, pushes, then
 * creates and pushes tag `beta-<version>`. That tag starts
 * .github/workflows/native-beta-release.yml: the APK build, the iOS build with
 * TestFlight upload (GitHub-hosted runners, no EAS Build), and ONE GitHub
 * release. Nothing is built locally.
 */

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { gateOrExit, nextVersion } = require("./lib/check-whats-new");
const { easProjectGateOrExit, ascAppIdOrExit } = require("./lib/check-ship-identity");
const { releaseTag, bumpNativeConfig, nativeReleaseJson } = require("./lib/native-release");

const colors = { reset: "\x1b[0m", red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", blue: "\x1b[34m" };
const log = (c, m) => console.log(`${colors[c]}${m}${colors.reset}`);
const info = (m) => log("blue", `ℹ️  ${m}`);
const ok = (m) => log("green", `✅ ${m}`);
const warn = (m) => log("yellow", `⚠️  ${m}`);
const err = (m) => log("red", `❌ ${m}`);

function run(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    info(`Running: ${cmd} ${args.join(" ")}`);
    const child = spawn(cmd, args, { stdio: "inherit", shell: false, ...options });
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))));
    child.on("error", reject);
  });
}

const root = process.cwd();
const configPath = path.join(root, "app.config.ts");
const pkgPath = path.join(root, "package.json");
const nativeReleasePath = path.join(root, "public", "native-release.json");
if (!fs.existsSync(configPath) || !fs.existsSync(pkgPath)) {
  err("app.config.ts / package.json not found. Run from project root.");
  process.exit(1);
}

const bumpType = process.argv[2] || "patch";
if (!["patch", "minor", "major"].includes(bumpType)) {
  err(`Invalid bump type: ${bumpType}. Use: patch, minor, major`);
  process.exit(1);
}

const currentVersion = JSON.parse(fs.readFileSync(pkgPath, "utf8")).version;
const newVersion = nextVersion(currentVersion, bumpType);
const tag = releaseTag(newVersion);

// Refuse before any side effect: EAS project, App Store app id, the what's-new
// notes for newVersion (`--skip-whats-new` bypasses, loudly), a free tag.
easProjectGateOrExit();
const storeAppId = ascAppIdOrExit();
gateOrExit({ bumpType });
const tagCheck = spawnSync("git", ["ls-remote", "--tags", "origin", tag], { encoding: "utf8" });
if (tagCheck.status === 0 && tagCheck.stdout.trim() !== "") {
  err(`Tag ${tag} already exists on origin.`);
  process.exit(1);
}

let bumped;
try {
  bumped = bumpNativeConfig(fs.readFileSync(configPath, "utf8"), newVersion);
} catch (e) {
  err(e.message);
  process.exit(1);
}
info(`Version: ${currentVersion} → ${newVersion}; buildNumber ${bumped.buildNumber}; versionCode ${bumped.versionCode}`);

const backupPath = `${configPath}.backup`;
fs.copyFileSync(configPath, backupPath);
fs.writeFileSync(configPath, bumped.config);
ok("app.config.ts updated");

const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = newVersion;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
ok("package.json updated");

// The newest native build, for the app to compare itself with (served by the hub
// at /viewer/dominevo/native-release.json after the next `build:orchestrator`).
fs.writeFileSync(
  nativeReleasePath,
  nativeReleaseJson({
    version: newVersion,
    buildNumber: bumped.buildNumber,
    storeAppId,
    publishedAt: new Date().toISOString(),
  }),
);
ok("public/native-release.json written");

async function main() {
  try {
    // The lockfile's root version must follow package.json or EAS `npm ci` fails.
    await run("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund"]);
    ok("package-lock.json synced");

    // The binary carries the generated player page, not the embed sources: without this it ships the page of the last
    // OTA. Same step, same place as release-ota.js.
    info("Syncing native and web embed assets...");
    await run("npm", ["run", "sync:embed"]);
    ok("Embed assets synced");

    await run("git", ["add", "package.json", "app.config.ts", "package-lock.json",
      "assets/embed/dominevo-embed.html", "public/embed", "public/native-release.json"]);
    await run("git", [
      "commit",
      "-m",
      `chore(native): bump version to ${newVersion} (build ${bumped.buildNumber}, versionCode ${bumped.versionCode})`,
    ]);
    await run("git", ["push"]);
    ok("Changes committed and pushed");

    await run("git", ["tag", tag]);
    await run("git", ["push", "origin", tag]);
    ok(`Tag ${tag} pushed`);

    try {
      fs.unlinkSync(backupPath);
    } catch {}
    ok(`🎉 Native release v${newVersion} tagged; CI builds Android + iOS and publishes the GitHub release`);
  } catch (e) {
    err(`Release failed: ${e.message}`);
    try {
      fs.copyFileSync(backupPath, configPath);
      fs.unlinkSync(backupPath);
      warn("app.config.ts restored from backup");
    } catch {}
    process.exit(1);
  }
}

main();
