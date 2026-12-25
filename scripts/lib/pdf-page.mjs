/**
 * pdf-page — builds `assets/pdf/pdf-page.html`, the one self-contained page that draws a PDF (planning#1577): the page's own
 * code (`embed/pdf/`), PDF.js, its worker, two image decoders and two symbol fonts, all inline. It asks the network for nothing.
 * The built page is committed, as the embed player is, so an install without `pdfjs-dist` still ships it; its first line
 * says which sources and which PDF.js it was made from, and a spec compares them.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build, version as esbuildVersion } from 'esbuild'

const ROOT = resolve(import.meta.dirname, '../..')
/** The version the committed page is made from. */
export const PDFJS_VERSION = '6.5.438'
/** The bundler that made it: another version writes other bytes from the same sources. */
export const ESBUILD_VERSION = '0.28.2'
export const PDF_PAGE = resolve(ROOT, 'assets/pdf/pdf-page.html')

/** Decoders of scanned images (JBIG2, JPEG 2000) and the two fonts no system replaces well. */
const DATA_FILES = ['wasm/jbig2.wasm', 'wasm/openjpeg.wasm', 'standard_fonts/FoxitSymbol.pfb', 'standard_fonts/FoxitDingbats.pfb']
const LICENCES = ['LICENSE', 'wasm/LICENSE_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG', 'standard_fonts/LICENSE_FOXIT']
/** WebViews that take the syntax as it is; the library's `legacy` build brings the missing methods. */
const TARGET = ['chrome110', 'safari16.4']

/** `PDFJS_DIST` names an unpacked `pdfjs-dist` when it is not installed. */
export function pdfjsFolder() {
  return process.env['PDFJS_DIST'] ?? resolve(ROOT, 'node_modules/pdfjs-dist')
}

function sourceFiles() {
  const list = (folder) =>
    readdirSync(resolve(ROOT, folder), { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith('.d.ts'))
      .map((entry) => `${folder}/${entry.name}`)
  return [...list('embed/pdf'), ...list('shared/pdf'), 'scripts/lib/pdf-page.mjs'].sort()
}

/** One line that changes when the page would. */
export function pdfPageStamp() {
  const hash = createHash('sha256')
  for (const file of sourceFiles()) hash.update(file).update('\0').update(readFileSync(resolve(ROOT, file))).update('\0')
  return `pdf-page ${hash.digest('hex').slice(0, 16)} pdfjs-dist ${PDFJS_VERSION} esbuild ${ESBUILD_VERSION}`
}

export function assertBuilder(version) {
  if (version !== ESBUILD_VERSION) throw new Error(`esbuild is ${version}, the page is made with ${ESBUILD_VERSION}`)
}

/** Text that can sit inside a script element: neither its end nor a comment's start may appear in it. */
function inScript(source) {
  return source.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
}

const text = (contents) => ({ contents: `export default ${JSON.stringify(contents)}`, loader: 'js' })

async function bundle(entry, plugins = []) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: TARGET,
    legalComments: 'none',
    charset: 'utf8',
    // `import.meta` and Node's modules are only on the library's Node paths, never taken here.
    define: { 'import.meta.url': '""' },
    logOverride: { 'empty-import-meta': 'silent' },
    external: ['node:*'],
    plugins,
  })
  return result.outputFiles[0].text
}

function pdfjsPlugin(dist, worker) {
  const data = Object.fromEntries(DATA_FILES.map((file) => [file.split('/').pop(), readFileSync(resolve(dist, file)).toString('base64')]))
  return {
    name: 'pdfjs',
    setup(api) {
      api.onResolve({ filter: /^virtual:pdfjs$/ }, () => ({ path: resolve(dist, 'legacy/build/pdf.mjs') }))
      api.onResolve({ filter: /^virtual:pdfjs-/ }, (args) => ({ path: args.path, namespace: 'pdfjs' }))
      api.onLoad({ filter: /.*/, namespace: 'pdfjs' }, (args) =>
        args.path === 'virtual:pdfjs-worker' ? text(worker) : { contents: JSON.stringify(data), loader: 'json' },
      )
    },
  }
}

/** The page may run its own inline script and the worker made from it, compile the decoders, and nothing else. */
export function contentPolicy(script) {
  const hash = createHash('sha256').update(script).digest('base64')
  return [
    "default-src 'none'",
    `script-src 'sha256-${hash}' 'wasm-unsafe-eval'`,
    'worker-src blob:',
    'img-src blob: data:',
    'font-src blob: data:',
    "style-src 'unsafe-inline'",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ')
}

export async function buildPdfPage() {
  assertBuilder(esbuildVersion)
  const dist = pdfjsFolder()
  if (!existsSync(dist)) throw new Error('pdfjs-dist is not installed: set PDFJS_DIST to an unpacked copy')
  const { version } = JSON.parse(readFileSync(resolve(dist, 'package.json'), 'utf8'))
  if (version !== PDFJS_VERSION) throw new Error(`pdfjs-dist is ${version}, the page is made from ${PDFJS_VERSION}`)
  const worker = await bundle(resolve(dist, 'legacy/build/pdf.worker.mjs'))
  const script = inScript(await bundle(resolve(ROOT, 'embed/pdf/main.ts'), [pdfjsPlugin(dist, worker)]))
  const licences = LICENCES.map((file) => readFileSync(resolve(dist, file), 'utf8')).join('\n----\n').replace(/--/g, '- -')
  return readFileSync(resolve(ROOT, 'embed/pdf/page.html'), 'utf8')
    .replace('<!doctype html>', () => `<!doctype html>\n<!-- ${pdfPageStamp()}\nThird-party notices\n${licences}\n-->`)
    .replace('%CSP%', () => contentPolicy(script))
    .replace('%SCRIPT%', () => script)
}
