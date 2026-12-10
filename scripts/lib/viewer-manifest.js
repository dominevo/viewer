'use strict'
/**
 * The viewer web bundle's manifest, written next to the staged export by the desktop packaging
 * (`packages/desktop/scripts/stage-viewer-web.mjs`): the version, the minimum shell bridge the bundle
 * needs (`src/app/bridge-contract.json`, the one source `src/app/bridge-contract.ts` also reads) and
 * every file with its size and sha256.
 */
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const MANIFEST_NAME = 'viewer-manifest.json'
const { bridgeContract } = require('../../src/app/bridge-contract.json')

/** POSIX relative paths of every file under `root`, sorted; the manifest itself is never listed. */
function listFiles(root) {
  const out = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) out.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
  walk(root)
  return out.filter((p) => p !== MANIFEST_NAME).sort()
}

/** Writes `<root>/viewer-manifest.json` and returns the manifest object. */
function writeViewerManifest({ root, version, files }) {
  const entries = [...files].sort().map((rel) => {
    const bytes = fs.readFileSync(path.join(root, ...rel.split('/')))
    return { path: rel, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }
  })
  const manifest = { version, bridgeContract, files: entries }
  fs.writeFileSync(path.join(root, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

module.exports = { writeViewerManifest, listFiles, MANIFEST_NAME }
