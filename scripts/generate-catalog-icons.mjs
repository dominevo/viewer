/**
 * Generate the NATIVE icon catalog `modules/push-kit/ios/Core/CatalogIcons.generated.swift` (planning#1297): one SVG
 * path (`d`) per key of the `@dominevo/types` icon catalog, converted from the SAME lucide nodes the viewer's
 * `CatalogIcon` draws (`src/lib/icon-nodes.generated.ts`), so a device wears the same icon in the app and in a
 * notification. Every lucide element (circle, rect, line, polyline, polygon, ellipse) becomes path data here, at
 * generation time; `Core/SVGPath.swift` reads it back and the extension strokes it in the 24 box like lucide does
 * (width 2, round caps and joins).
 *
 * The file lives in `Core/`, which every kit target already compiles, so a watch app or a widget gets the catalog
 * with no wiring. The generator is the only writer. `--check` writes nothing and exits 1 when the file on disk
 * differs from what the generator would write; `npm run ts-check` runs it.
 *
 * Run `npm run gen:catalog-icons` after `npm run gen:icon-nodes`, commit the output.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { failOnGaps, iconGaps, readHubVocabulary } from './lib/hub-vocabulary.mjs'
import { REMOTE_CONTROL_KEY, REMOTE_CONTROL_NODE } from '../src/lib/remote-control-node.ts'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const SOURCE = path.join(ROOT, 'src/lib/icon-nodes.generated.ts')
export const CATALOG_FILE = path.join(ROOT, 'modules/push-kit/ios/Core/CatalogIcons.generated.swift')

/** The catalog key -> node data, read back from the generated TypeScript (one `"key": [...],` line per icon). */
export function readIconNodes(source = fs.readFileSync(SOURCE, 'utf8')) {
  const nodes = new Map()
  for (const line of source.split('\n')) {
    const match = /^ {2}("[^"]+"): (\[.*\]),$/.exec(line)
    if (match) nodes.set(JSON.parse(match[1]), JSON.parse(match[2]))
  }
  if (nodes.size === 0) throw new Error(`no icon nodes found in ${SOURCE}`)
  return nodes
}

/**
 * The glyphs the viewer owns because the hub's catalogue has none (lucide has no remote control): key -> node data, drawn
 * by the app from the same node and written after the catalogue's keys, so a native surface wears the same glyph.
 */
export const VIEWER_ICON_NODES = new Map([[REMOTE_CONTROL_KEY, REMOTE_CONTROL_NODE]])

/** A coordinate with at most 4 decimals and no trailing zeros. */
function num(value) {
  const rounded = Math.round(value * 10000) / 10000
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function attr(attrs, name, fallback) {
  const raw = attrs[name]
  if (raw === undefined) {
    if (fallback === undefined) throw new Error(`missing attribute ${name}`)
    return fallback
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) throw new Error(`attribute ${name} is not a number: ${raw}`)
  return value
}

function pointsOf(attrs) {
  const numbers = String(attrs.points).trim().split(/[\s,]+/).map(Number)
  if (numbers.length < 4 || numbers.length % 2 !== 0 || numbers.some((n) => !Number.isFinite(n))) {
    throw new Error(`bad points: ${attrs.points}`)
  }
  const points = []
  for (let i = 0; i < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]])
  return points
}

function ellipse(cx, cy, rx, ry) {
  return `M${num(cx - rx)} ${num(cy)}a${num(rx)} ${num(ry)} 0 1 0 ${num(2 * rx)} 0a${num(rx)} ${num(ry)} 0 1 0 ${num(-2 * rx)} 0z`
}

function rect(attrs) {
  const x = attr(attrs, 'x', 0)
  const y = attr(attrs, 'y', 0)
  const w = attr(attrs, 'width')
  const h = attr(attrs, 'height')
  const hasRx = attrs.rx !== undefined
  const hasRy = attrs.ry !== undefined
  let rx = hasRx ? attr(attrs, 'rx') : hasRy ? attr(attrs, 'ry') : 0
  let ry = hasRy ? attr(attrs, 'ry') : rx
  rx = Math.min(rx, w / 2)
  ry = Math.min(ry, h / 2)
  if (rx === 0 || ry === 0) return `M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}z`
  const arc = (dx, dy) => `a${num(rx)} ${num(ry)} 0 0 1 ${num(dx)} ${num(dy)}`
  return (
    `M${num(x + rx)} ${num(y)}h${num(w - 2 * rx)}${arc(rx, ry)}v${num(h - 2 * ry)}${arc(-rx, ry)}` +
    `h${num(-(w - 2 * rx))}${arc(-rx, -ry)}v${num(-(h - 2 * ry))}${arc(rx, -ry)}z`
  )
}

/** One lucide element as SVG path data. A tag the generator does not know throws: no icon is dropped silently. */
export function pathOf([tag, attrs]) {
  switch (tag) {
    case 'path': {
      // A path that opens with a relative `m` is relative to the ORIGIN, not to where the element before it ended.
      const d = String(attrs.d).trim()
      return d.startsWith('m') ? `M0 0${d}` : d
    }
    case 'circle':
      return ellipse(attr(attrs, 'cx'), attr(attrs, 'cy'), attr(attrs, 'r'), attr(attrs, 'r'))
    case 'ellipse':
      return ellipse(attr(attrs, 'cx'), attr(attrs, 'cy'), attr(attrs, 'rx'), attr(attrs, 'ry'))
    case 'rect':
      return rect(attrs)
    case 'line':
      return `M${num(attr(attrs, 'x1'))} ${num(attr(attrs, 'y1'))}L${num(attr(attrs, 'x2'))} ${num(attr(attrs, 'y2'))}`
    case 'polyline':
    case 'polygon': {
      const [first, ...rest] = pointsOf(attrs)
      const body = `M${num(first[0])} ${num(first[1])}${rest.map(([x, y]) => `L${num(x)} ${num(y)}`).join('')}`
      return tag === 'polygon' ? `${body}z` : body
    }
    default:
      throw new Error(`unknown icon element <${tag}>`)
  }
}

/** One icon: its elements as one path (sub-paths are independent under a stroke). */
export function dOf(node) {
  return node.map(pathOf).join('')
}

function swiftString(value) {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/**
 * The build-time off pairing (planning#1382): a key maps to `<key>-off` whenever the catalog has that sibling. Derived
 * from the keys, never a hand-written table, so a new `-off` icon is picked up by regenerating. Sorted by key.
 */
export function offVariantsOf(keys) {
  const have = new Set(keys)
  return [...have].filter((key) => have.has(`${key}-off`)).sort().map((key) => [key, `${key}-off`])
}

/** The whole Swift file. */
export function expectedSource(nodes = new Map([...readIconNodes(), ...VIEWER_ICON_NODES])) {
  const lines = [...nodes].map(([key, node]) => `    ${swiftString(key)}: ${swiftString(dOf(node))},`)
  const pairs = offVariantsOf(nodes.keys()).map(([key, off]) => `    ${swiftString(key)}: ${swiftString(off)},`)
  return [
    '// GENERATED by scripts/generate-catalog-icons.mjs from src/lib/icon-nodes.generated.ts. Do not edit.',
    '// One SVG path (24 box, stroked 2 wide with round caps and joins) per key of the icon catalog (planning#1297).',
    '',
    'public enum CatalogIcons {',
    '  public static let paths: [String: String] = [',
    ...lines,
    '  ]',
    '',
    '  /// A key -> its `<key>-off` sibling, where the catalog has one (planning#1382).',
    '  public static let offVariants: [String: String] = [',
    ...pairs,
    '  ]',
    '}',
    '',
  ].join('\n')
}

/** The problem with the file on disk, or null. */
export function drift(source = expectedSource()) {
  if (!fs.existsSync(CATALOG_FILE)) return 'missing'
  return fs.readFileSync(CATALOG_FILE, 'utf8') === source ? null : 'stale'
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const nodes = readIconNodes()
  // Exhaustive against the hub (planning#1409): every gap fails the run, generate and --check alike.
  failOnGaps('catalog icons', iconGaps(readHubVocabulary(), nodes.keys()))
  const source = expectedSource(new Map([...nodes, ...VIEWER_ICON_NODES]))
  if (process.argv.includes('--check')) {
    const problem = drift(source)
    if (problem !== null) {
      console.error(`${path.relative(ROOT, CATALOG_FILE)} is ${problem} against src/lib/icon-nodes.generated.ts`)
      console.error('run: npm run gen:catalog-icons')
      process.exit(1)
    }
    console.log(`catalog icons: ${nodes.size} icons up to date`)
  } else {
    fs.writeFileSync(CATALOG_FILE, source)
    console.log(`wrote ${nodes.size} icons to ${path.relative(ROOT, CATALOG_FILE)}`)
  }
}
