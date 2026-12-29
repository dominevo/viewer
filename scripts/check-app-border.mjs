#!/usr/bin/env node
/**
 * Ratchet: the Shell's imports of Cameras' files may only go away (planning#909, stage 6). Cameras will leave this
 * app as a bundle of its own, and each of these imports holds it back. `app-border/line.mjs` says where the line runs.
 *
 * Every crossing of today is a line of the baseline. One that is not there fails; so does a line whose import is
 * gone, until `--update` takes it out. `--update` never adds one: a renamed file is a line edited by hand.
 * Only imports that remain at run time count; tests and `app/dev` are out.
 *
 *   node scripts/check-app-border.mjs [--root <dir>] [--baseline <file>] [--update | --report]
 *
 * `--report` prints the three sets, the crossings each way and the crossings per camera area.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { appBorder, importGraph } from './app-border/graph.mjs'
import { cameraFolder } from './app-border/line.mjs'
import { shellModuleFiles } from './camera-proof/host-lists.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 && args[at + 1] !== undefined ? args[at + 1] : fallback
}
const root = resolve(option('--root', '.'))
const baselineFile = resolve(option('--baseline', join(root, 'scripts/app-border/baseline.json')))

const border = appBorder(importGraph(root), new Set(shellModuleFiles(root).keys()))
const today = border.shellToCameras.map(({ from, to }) => `${from} -> ${to}`).sort()

function report() {
  const areas = new Map()
  for (const { to } of border.shellToCameras) {
    const area = cameraFolder(to) ?? 'single files'
    areas.set(area, (areas.get(area) ?? 0) + 1)
  }
  console.log(`files: ${border.onlyCameras.length} only Cameras, ${border.both.length} both, ${border.onlyShell.length} only the Shell`)
  console.log(`imports: ${today.length} Shell to Cameras, ${border.camerasToShell.length} Cameras to Shell`)
  for (const [area, count] of [...areas].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) console.log(`  ${count}\t${area}`)
}

function check() {
  const known = JSON.parse(readFileSync(baselineFile, 'utf8')).shellToCameras
  const added = today.filter((line) => !known.includes(line))
  const gone = known.filter((line) => !today.includes(line))
  if (added.length > 0) {
    console.error(`✘ ${added.length} new import(s) of Cameras from the Shell:\n  ${added.join('\n  ')}\n`)
    console.error('  Move what both sides need to common ground (src/lib, src/data, src/components/ui), or turn the import around.')
    console.error('  One new import can list others: what it reaches is no longer only Cameras\'.')
  }
  if (gone.length > 0 && !args.includes('--update')) console.error(`✘ ${gone.length} baseline line(s) without an import (node scripts/check-app-border.mjs --update):\n  ${gone.join('\n  ')}`)
  if (gone.length > 0 && args.includes('--update')) {
    writeFileSync(baselineFile, `${JSON.stringify({ shellToCameras: known.filter((line) => today.includes(line)) }, null, 2)}\n`)
    console.log(`app border: ${gone.length} line(s) taken out of the baseline`)
  }
  if (added.length > 0 || (gone.length > 0 && !args.includes('--update'))) process.exit(1)
  console.log(`✓ app border: ${today.length} import(s) of Cameras from the Shell, all in the baseline`)
}

if (args.includes('--report')) report()
else check()
