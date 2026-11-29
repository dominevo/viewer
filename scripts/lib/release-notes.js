#!/usr/bin/env node

/**
 * Release notes for the GitHub release of a native beta: the Android install
 * text, the `en` lines of the version's `src/app/whats-new.ts` entry, the iOS
 * TestFlight line and the EAS build pages. Used by
 * `.github/workflows/native-beta-release.yml`.
 *
 * The OTA release (`ota-<version>`) has its own notes: `buildOtaNotes`.
 *
 * CLI: node scripts/lib/release-notes.js ota <version> --runtime R --update-url U [--tag T]
 *      node scripts/lib/release-notes.js <version> --build-number N
 *        [--android-url URL] [--ios-status success|failure|cancelled|skipped] [--ios-url URL]
 */

const path = require("path");
const { loadWhatsNew } = require("./check-whats-new");

const TESTFLIGHT_URL = "https://testflight.apple.com/join/vtZK6g6q";

function installText(version) {
  return (
    `Android beta of the Dominevo viewer, version ${version}. ` +
    "Open this file on the phone to install it; Android asks once to allow installs from the browser. " +
    "Later updates arrive over the air; a new APK is published here only for native changes."
  );
}

function iosLine({ version, buildNumber, iosStatus }) {
  return iosStatus === "success"
    ? `iOS: TestFlight build ${buildNumber} (${version}). Join the beta: ${TESTFLIGHT_URL}`
    : `iOS: the build or TestFlight submit did not complete for ${version} (${iosStatus}); no new TestFlight build yet. Join the existing beta: ${TESTFLIGHT_URL}`;
}

/** Pure: markdown for `version` from the parsed WHATS_NEW entries. */
function buildNotes(entries, version, { buildNumber, iosStatus = "success", androidUrl, iosUrl } = {}) {
  const entry = entries.find((e) => e && e.version === version);
  const lines = entry?.notes?.en;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error(`no English what's-new lines for ${version}`);
  }
  const builds = [androidUrl && `- Android build: ${androidUrl}`, iosUrl && `- iOS build: ${iosUrl}`].filter(Boolean);
  return [
    installText(version),
    lines.map((l) => `- ${l}`).join("\n"),
    iosLine({ version, buildNumber, iosStatus }),
    ...(builds.length ? [`EAS builds:\n${builds.join("\n")}`] : []),
  ].join("\n\n") + "\n";
}

function notesForVersion(version, opts, root = process.cwd()) {
  return buildNotes(loadWhatsNew(path.join(root, "src", "app", "whats-new.ts")), version, opts);
}

const notesForOtaVersion = (version, opts, root = process.cwd()) =>
  buildOtaNotes(loadWhatsNew(path.join(root, "src", "app", "whats-new.ts")), version, opts);

const otaTag = (version) => `ota-${version}`;

/** Version bump commits are noise in a release's commit list. */
const BUMP_SUBJECT = /^chore(\([a-z]+\))?: bump version\b/;

/** Pure: the `- subject` lines of `git log --format=%s`, bump commits dropped. */
function commitList(subjects) {
  return subjects
    .map((l) => l.trim())
    .filter((l) => l !== "" && !BUMP_SUBJECT.test(l))
    .map((l) => `- ${l}`);
}

/** Pure: markdown for an OTA release. */
function buildOtaNotes(entries, version, { runtimeVersion, updateUrl, subjects = [] } = {}) {
  const entry = entries.find((e) => e && e.version === version);
  const lines = entry?.notes?.en;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error(`no English what's-new lines for ${version}`);
  }
  const commits = commitList(subjects);
  return [
    lines.map((l) => `- ${l}`).join("\n"),
    `Runtime ${runtimeVersion} — reaches installs of native ${runtimeVersion}.`,
    ...(updateUrl ? [`EAS update: ${updateUrl}`] : []),
    ...(commits.length ? [`Changes since the previous release:\n${commits.join("\n")}`] : []),
  ].join("\n\n") + "\n";
}

module.exports = { installText, iosLine, buildNotes, notesForVersion, otaTag, commitList, buildOtaNotes };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const flag = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  if (argv[0] === "ota") {
    const version = argv[1];
    const { execFileSync } = require("child_process");
    const tag = flag("tag") || otaTag(version);
    let subjects = [];
    try {
      const tags = execFileSync("git", ["tag", "--list", "ota-*", "beta-*", "--sort=-creatordate"], { encoding: "utf8" })
        .split("\n")
        .filter((t) => t && t !== tag);
      const range = tags.length ? `${tags[0]}..${tag}` : tag;
      subjects = execFileSync("git", ["log", "--format=%s", range], { encoding: "utf8" }).split("\n");
    } catch (e) {
      console.error(`could not list commits: ${e.message}`);
    }
    try {
      process.stdout.write(
        notesForOtaVersion(version, { runtimeVersion: flag("runtime"), updateUrl: flag("update-url"), subjects }),
      );
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
    process.exit(0);
  }
  const version = argv[0];
  if (!version || version.startsWith("--")) {
    console.error("Usage: node scripts/lib/release-notes.js <version> --build-number N [--android-url U] [--ios-status S] [--ios-url U]");
    process.exit(1);
  }
  try {
    process.stdout.write(
      notesForVersion(version, {
        buildNumber: flag("build-number"),
        iosStatus: flag("ios-status") || "success",
        androidUrl: flag("android-url"),
        iosUrl: flag("ios-url"),
      }),
    );
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
