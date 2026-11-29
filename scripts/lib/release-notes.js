#!/usr/bin/env node

/**
 * Release notes for the Android beta GitHub release: the install text, then the
 * `en` lines of the version's `src/app/whats-new.ts` entry. Used by
 * `.github/workflows/android-beta-release.yml`.
 *
 * CLI: node scripts/lib/android-release-notes.js <version>   (prints markdown)
 */

const path = require("path");
const { loadWhatsNew } = require("./check-whats-new");

const TESTFLIGHT_URL = "https://testflight.apple.com/join/vtZK6g6q";

function installText(version) {
  return (
    `Android beta of the Dominevo viewer, version ${version}. ` +
    "Open this file on the phone to install it; Android asks once to allow installs from the browser. " +
    "Later updates arrive over the air; a new APK is published here only for native changes. " +
    `iOS beta: ${TESTFLIGHT_URL}`
  );
}

/** Pure: markdown for `version` from the parsed WHATS_NEW entries. */
function buildNotes(entries, version) {
  const entry = entries.find((e) => e && e.version === version);
  const lines = entry?.notes?.en;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error(`no English what's-new lines for ${version}`);
  }
  return `${installText(version)}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`;
}

function notesForVersion(version, root = process.cwd()) {
  return buildNotes(loadWhatsNew(path.join(root, "src", "app", "whats-new.ts")), version);
}

module.exports = { installText, buildNotes, notesForVersion };

if (require.main === module) {
  const version = process.argv[2];
  if (!version) {
    console.error("Usage: node scripts/lib/android-release-notes.js <version>");
    process.exit(1);
  }
  try {
    process.stdout.write(notesForVersion(version));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
