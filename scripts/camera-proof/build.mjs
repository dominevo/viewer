/**
 * Builds the camera page as a bundle the plugin host can evaluate (planning#909, stage 4). A trial: only the
 * update job (`ota-release.yml`) runs this, and a failure there never holds the update up.
 *
 *   node scripts/camera-proof/build.mjs [--platform ios|android|web] [--out <dir>] [--no-minify] [--detail]
 *
 * Every source goes through the app's own Babel preset, so the bundle has the worklets transform and the React
 * Compiler as the compiled page has. Then: a module that holds state is asked from the shell (`SHELL_MODULES` in
 * `src/camera-proof/shell-core.ts`), a package with native code or state is asked from the host, the rest is copied.
 * Beside the bundle goes `built-<platform>.json`: without it the app says that the trial is not in this version.
 * A module with state that is neither shared nor listed in `own-copies.mjs`, and a package nobody decided about,
 * fail the build. So does a class that `instanceof` would compare across two copies (`class-border.mjs`).
 */
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { brokenClasses, ownClassNames, unknownPackageClasses } from './class-border.mjs'
import { moduleState } from './module-state.mjs'
import { OWN_COPIES, PACKAGE_CLASSES } from './own-copies.mjs'
import { resolveExtensions, resolveOwn } from './viewer-resolve.mjs'
import { hostModuleIds, SHELL_PREFIX, shellModuleFiles } from './host-lists.mjs'

process.env.NODE_ENV = 'production'
process.env.BABEL_ENV = 'production'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(join(ROOT, 'package.json'))
const babel = require('@babel/core')
const { build, transform } = require('esbuild')

const ENTRY = join(ROOT, 'src/camera-proof/entry.tsx')

/** Packages the bundle carries: plain code, no native side, no state the shell also reads. */
const COPIED_PACKAGES = ['react/jsx-runtime', 'react/compiler-runtime', 'lucide-react-native', 'simple-icons', 'zod', '@dominevo/types', '@dominevo/ui-library', '@dominevo/sdk', '@babel/runtime']

const packageOf = (id) => id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/')
const mayCopy = (id) => COPIED_PACKAGES.some((p) => id === p || packageOf(id) === p)

export const PLATFORMS = ['ios', 'android', 'web']

/**
 * On the web the preset is not told its platform: it would point every `react-native` import inside
 * react-native-web, past the host's. So the platform the code asks about is written in before the preset runs;
 * otherwise the preset writes `undefined` and the page takes its native branches.
 */
const WEB_PLATFORM = [
  [require.resolve('babel-preset-expo/build/plugins/define-plugin'), { 'Platform.OS': 'web', 'process.env.EXPO_OS': 'web' }],
  [require.resolve('babel-preset-expo/build/plugins/minify-platform-select-plugin'), { platform: 'web' }],
]

/** The Babel pass Metro would give this file, with ES modules left for esbuild. */
export function transformOwn(file, platform) {
  const result = babel.transformSync(readFileSync(file, 'utf8'), {
    filename: file,
    babelrc: false,
    configFile: false,
    compact: false,
    comments: false,
    sourceType: 'module',
    plugins: platform === 'web' ? WEB_PLATFORM : [],
    presets: [[require.resolve('babel-preset-expo'), { disableImportExportTransform: true }]],
    caller: {
      name: 'metro', bundler: 'metro', platform: platform === 'web' ? undefined : platform, engine: platform === 'web' ? undefined : 'hermes',
      supportsStaticESM: true, supportsReactCompiler: true, isDev: false, isServer: false, isNodeModule: false, projectRoot: ROOT,
    },
  })
  if (result?.code == null) throw new Error(`Babel gave nothing for ${file}`)
  return result.code
}

function viewerPlugin(platform, shellFiles, hostIds, report) {
  const note = (map, key, by) => { map.set(key, (map.get(key) ?? new Set()).add(relative(ROOT, by))) }
  return {
    name: 'viewer',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point' || args.pluginData?.inner === true) return undefined
        if (hostIds.has(args.path)) {
          note(report.host, args.path, args.importer)
          return { path: args.path, external: true }
        }
        const fromPackage = args.importer.includes('node_modules')
        if (args.path.startsWith('.') && !fromPackage) {
          const file = resolveOwn(ROOT, args.importer, args.path, platform)
          if (file === null) throw new Error(`${args.path} from ${args.importer} does not resolve`)
          const id = shellFiles.get(relative(ROOT, file))
          if (id === undefined) return { path: file, sideEffects: false }
          note(report.shell, id, args.importer)
          return { path: id, external: true }
        }
        if (!args.path.startsWith('.') && !args.path.startsWith('/') && !fromPackage && !mayCopy(args.path)) report.undecided.add(`${args.path} (${relative(ROOT, args.importer)})`)
        return undefined
      })
      b.onLoad({ filter: /\.(ts|tsx)$/ }, (args) => {
        if (args.path.includes('node_modules')) return undefined
        return { contents: transformOwn(args.path, platform), loader: 'js', resolveDir: dirname(args.path) }
      })
    },
  }
}

/** Block scoping is lowered as the addon build does it: `packages/develop/src/rn-plugin/build.ts` in the server repo. */
function lowerBlockScoping(source) {
  return babel.transformSync(source, { babelrc: false, configFile: false, compact: false, comments: false, sourceType: 'script', plugins: [require.resolve('@babel/plugin-transform-block-scoping')] }).code
}

/** The modules with state the bundle carries a copy of without anybody having decided so. */
function strayState(files) {
  return files.flatMap((file) => {
    if (!/\.tsx?$/.test(file) || file.includes('node_modules') || OWN_COPIES.has(file)) return []
    const reasons = moduleState(readFileSync(join(ROOT, file), 'utf8'), file)
    return reasons.length === 0 ? [] : [`${file}: ${reasons.map((r) => `${r.kind} ${r.name} ${r.detail}`.replace(/\s+/g, ' ')).join('; ')}`]
  })
}

/** A run cut short leaves the file that was there, never half of a new one. */
function writeWhole(file, text) {
  writeFileSync(`${file}.partial`, text)
  renameSync(`${file}.partial`, file)
}

export async function buildCameraProof({ platform, outFile, minify = true }) {
  const report = { host: new Map(), shell: new Map(), undecided: new Set() }
  const started = performance.now()
  const shellFiles = shellModuleFiles(ROOT)
  const result = await build({
    entryPoints: [ENTRY], absWorkingDir: ROOT, outfile: outFile, bundle: true, write: false, metafile: true,
    format: 'cjs', platform: 'neutral', target: 'es2020', supported: { 'dynamic-import': false },
    mainFields: ['module', 'main'], conditions: platform === 'web' ? ['browser', 'module', 'import'] : ['react-native', 'module', 'import'],
    resolveExtensions: resolveExtensions(platform), logOverride: { 'ignored-bare-import': 'silent' },
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false', 'process.env.EXPO_OS': JSON.stringify(platform) },
    legalComments: 'none', logLevel: 'warning',
    plugins: [viewerPlugin(platform, shellFiles, hostModuleIds(ROOT), report)],
  })
  const output = Object.values(result.metafile.outputs)[0]
  const files = Object.entries(output.inputs).filter(([, v]) => v.bytesInOutput > 0).map(([f]) => f)
  const stray = strayState(files)
  if (stray.length > 0) throw new Error(`modules with state copied into the bundle (share them in shell-core.ts, or say why not in own-copies.mjs):\n  ${stray.join('\n  ')}`)
  if (report.undecided.size > 0) throw new Error(`packages nobody decided about:\n  ${[...report.undecided].join('\n  ')}`)
  const text = result.outputFiles[0].text
  const copied = files.filter((f) => !f.includes('node_modules'))
  const split = [
    ...brokenClasses({ root: ROOT, shell: [...shellFiles.keys()], copied, platform }),
    ...unknownPackageClasses(text, new Set([...ownClassNames(ROOT, copied), ...PACKAGE_CLASSES.keys()])).map((name) => `${name}: a class of a copied package; say in own-copies.mjs why its copy is safe`),
  ]
  if (split.length > 0) throw new Error(`classes that instanceof would compare across two copies (share their module in shell-core.ts):\n  ${split.join('\n  ')}`)
  const raw = lowerBlockScoping(text)
  const code = minify ? (await transform(raw, { minify: true, target: 'es2020', legalComments: 'none' })).code : raw
  mkdirSync(dirname(outFile), { recursive: true })
  writeWhole(outFile, code)
  writeWhole(join(dirname(outFile), `built-${platform}.json`), `${JSON.stringify({ bytes: Buffer.byteLength(code) })}\n`)
  return {
    platform, ms: Math.round(performance.now() - started), rawBytes: Buffer.byteLength(raw), bytes: Buffer.byteLength(code), gzipBytes: gzipSync(code).length,
    ownModules: copied.length, packageFiles: files.length - copied.length, worklets: (raw.match(/__workletHash\s*=/g) ?? []).length,
    shell: [...report.shell.keys()].sort(), host: [...report.host.keys()].sort(), inputs: output.inputs,
  }
}

const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)

async function main() {
  const out = resolve(option('--out') ?? join(ROOT, 'assets/camera-proof'))
  const only = option('--platform')
  if (only !== undefined && !PLATFORMS.includes(only)) throw new Error(`--platform is one of ${PLATFORMS.join(', ')}`)
  for (const platform of only === undefined ? PLATFORMS : [only]) {
    const r = await buildCameraProof({ platform, outFile: join(out, `page-${platform}.jsbundle`), minify: !process.argv.includes('--no-minify') })
    const { inputs, shell, host, ...numbers } = r
    process.stdout.write(`${JSON.stringify({ ...numbers, shell: shell.length, host: host.length })}\n`)
    if (process.argv.includes('--detail')) process.stdout.write(`host: ${host.join(' ')}\nshell: ${shell.map((s) => s.slice(SHELL_PREFIX.length)).join(' ')}\n${Object.entries(inputs).sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput).slice(0, 25).map(([f, v]) => `${v.bytesInOutput} ${f}`).join('\n')}\n`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
