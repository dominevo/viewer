/**
 * Builds and runs the trial on this Mac, with no simulator and no window: one view of the generated camera with its
 * tone, a line a second of what really left the sound renderer (the tap of the trial app), then the view's own line.
 * The tone is quiet, and it is heard on this Mac's speakers.
 *
 *   [TRIAL_SECONDS=12 TRIAL_SOUND_LAG_MS=100 TRIAL_SOUND_BURST_MS=3500 …] node modules/live-picture/scripts/run-trial-mac.mjs --out <dir>
 *
 * The environment names are those of `build-trial-app.mjs` without the prefix, and `TRIAL_SOUND_BURST_OVER_MS` (the
 * older sound comes spread over so long), `TRIAL_STALLS` (so many stands, then a steady line), `TRIAL_MUTE_AT` and
 * `TRIAL_UNMUTE_AT` (seconds), `TRIAL_TONE_LEVEL`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { values } = parseArgs({ options: { out: { type: 'string' } } })
if (values.out === undefined) {
  console.error('name a folder: --out <dir>')
  process.exit(2)
}
const out = path.resolve(values.out)
mkdirSync(out, { recursive: true })
const PARTS = ['live-call/ios/Core', 'live-call/ios/Carriers', 'live-picture/ios/Core', 'live-picture/ios/Render', 'live-picture/ios/Trial', 'live-picture/ios/Trial/Mac']
const sources = PARTS.flatMap((dir) => readdirSync(path.join(MODULES, dir)).filter((name) => name.endsWith('.swift')).map((name) => path.join(MODULES, dir, name)))
const tap = path.join(out, 'librendered.dylib')
execFileSync('clang', ['-dynamiclib', '-framework', 'AudioToolbox', '-framework', 'CoreFoundation', '-install_name', '@executable_path/librendered.dylib',
  path.join(MODULES, 'live-picture/ios/Trial/App/RenderedSound.m'), '-o', tap], { stdio: 'inherit' })
execFileSync('swiftc', ['-O', '-swift-version', '5', '-module-name', 'LivePictureTrial', ...sources, tap, '-o', path.join(out, 'trial')], { stdio: 'inherit' })
process.exitCode = spawnSync(path.join(out, 'trial'), { stdio: 'inherit' }).status ?? 1
