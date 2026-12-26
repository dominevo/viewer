/**
 * The trees of the designer's variants (planning#1412), one per format of a place: the same trees as the schema doc's
 * "preset trees" list and `modules/push-kit/ios/Tests/Fixtures/presets/` for the variants the engine already drew
 * (value number, gauge arc, control state, camera picture), plus the new ones. A round face (circular, corner) and the
 * inline line cannot draw rows, a bar or a chart: they draw the simple variant of the type. Pure.
 */
import { formatsOf, isRoundFamily, type WidgetFamily, type WidgetPlace, type WidgetType, type WidgetVariant } from './create-flow.js'
import type { PaletteRoleId } from '../../theme/palette-roles.js'

export interface TreeNode {
  readonly kind: string
  readonly [prop: string]: unknown
}

export type Trees = Partial<Record<WidgetFamily, TreeNode>>

/** The colour scale of a gauge: palette role names only. Written on the gauge node (`scale`). */
export interface TreeScale {
  readonly mode: 'gradient' | 'value'
  readonly from: PaletteRoleId
  readonly mid?: PaletteRoleId
  readonly to: PaletteRoleId
}

export interface TreeOptions {
  /** The keys of the value sources, in order (`main`, or `a`...`d` for a list). */
  readonly keys: readonly string[]
  /** The gauge colour scale, or `null` for the single colour. */
  readonly scale: TreeScale | null
  /** The open arc is coloured all along, with the value marked on it. */
  readonly coloured: boolean
  /** The unit beside the value, and beside the range ends. A round face has no room for the ends' one. */
  readonly units: TreeUnits
  /** The person picked an icon. Without one the native side has only its neutral circle, so a value draws none. */
  readonly icon: boolean
  /** The title of a grid or a list; empty for none. */
  readonly title: string
  /** A plain value writes the day's minimum and maximum under it, where there is room for a row. */
  readonly today: boolean
}

export interface TreeUnits {
  readonly value: boolean
  readonly range: boolean
  /** A trend's change on the Home Screen as the tree writes it, always with its unit; true alone only in a widget saved before planning#1653. */
  readonly trend: boolean
}

type Size = 'xxs' | 'xs' | 's' | 'm' | 'l' | 'xl' | 'xxl' | 'display'
type Props = Readonly<Record<string, unknown>>

const text = (bind: string, size: Size, extra: Props = {}): TreeNode => ({ kind: 'text', bind, size, ...extra })
const icon = (size: Size, extra: Props = {}): TreeNode => ({ kind: 'icon', bind: 'design.icon', size, ...extra })
/** A value with its unit, or its number alone (`<key>.number`, a state's word for a value that is one). */
const value = (key: string, size: Size, units: TreeUnits): TreeNode =>
  units.value ? { kind: 'value', bind: key, size, weight: 'semibold' } : text(`${key}.number`, size, { weight: 'semibold', shrink: true })
const name = (size: Size = 's'): TreeNode => text('design.name', size, { ink: 'muted' })
/** The title of a grid or a list. It is the only text a designer tree writes out first in its column (`titleOfTrees`). */
const heading = (title: string): TreeNode => ({ kind: 'text', text: title, size: 's', weight: 'semibold' })
const column = (children: readonly TreeNode[], extra: Props = {}): TreeNode => ({ kind: 'column', children, ...extra })
const row = (children: readonly TreeNode[], extra: Props = {}): TreeNode => ({ kind: 'row', children, ...extra })
const SPACER: TreeNode = { kind: 'spacer' }
const card: Props = { pad: 'm', space: 'xs' }

const trendIcon: TreeNode = { kind: 'icon', bind: 'main.trendIcon', size: 's' }
/** The change of a trend, as a tree writes it or a face adds it. */
export const trendText: TreeNode = { kind: 'text', bind: 'main.trend', size: 'xs', inkBind: 'main.trendInk' }
/** What is drawn only when the hub answered a trend: only a container can be dropped. */
const trending = (children: readonly TreeNode[]): TreeNode => row(children, { space: 'xs', align: 'center', showIf: 'main.hasTrend' })

type End = 'min' | 'max'

const endText = (end: End, size: Size, units: TreeUnits): TreeNode => text(units.range ? `main.${end}Text` : `main.${end}`, size, { ink: 'muted' })
/** The two ends under a bar, each at its own end of it. */
const ends = (units: TreeUnits): TreeNode => row([endText('min', 'xs', units), SPACER, endText('max', 'xs', units)])
/** "5 – 20": the ends of a ring, whose arc has no room for a unit. Dropped when an end has no answer. */
const range = (units: TreeUnits): TreeNode => row([text(units.range ? 'main.rangeText' : 'main.range', 'xs', { ink: 'muted' })], { showIf: 'main.hasRange' })

/**
 * An arc bound to its source's range, not to its value, is coloured all along. An app that does not know it reads only the
 * source of a gauge's bind, and draws the arc filled up to the value.
 */
export const WHOLE_RING_BIND = 'main.range'

function gaugeNode(style: 'ring' | 'full' | 'bar' | 'zones', size: Size, options: TreeOptions, center?: TreeNode): TreeNode {
  const arc = style === 'ring'
  const scaled = options.scale !== null && style !== 'zones'
  return {
    kind: 'gauge',
    bind: arc && options.coloured ? WHOLE_RING_BIND : 'main',
    style,
    size,
    ink: 'accent',
    ...(center !== undefined ? { center } : {}),
    ...(arc ? { marker: true } : {}),
    ...(scaled ? { scale: options.scale } : {}),
  }
}

const centred = (size: Size, extra: Props = {}): TreeNode => text('main.number', size, extra)
const UNIT: TreeNode = text('main.unit', 'xs', { ink: 'muted' })
/** A tree a builder always defines, for the type checker that cannot see it. */
const orSpacer = (node: TreeNode | undefined): TreeNode => node ?? SPACER

// ---------------------------------------------------------------- value

/** A value on the Home Screen: the picked icon over it or beside it, or the name alone at the top. */
function valueCards(picked: boolean, small: readonly TreeNode[], medium: readonly TreeNode[]): Trees {
  return {
    small: column(picked ? [icon('l', { ink: 'accent' }), SPACER, name(), ...small] : [name(), SPACER, ...small], { space: 'xs', grow: true }),
    medium: row([...(picked ? [icon('xxl', { ink: 'accent' })] : []), column([name(), ...(picked ? [] : [SPACER]), ...medium], { grow: true })], { space: 'l', align: 'center' }),
  }
}

/** The flag that is true while the day's extremes a design asked for have no answer. Only a value with today's row has it. */
export const LACKS_TODAY = 'main.lacksToday'

/**
 * The day's minimum and maximum in one row, or the words that say they are not there. An app that does not know the flag
 * draws the numbers and leaves the words out.
 */
function todayRows(size: Size): readonly TreeNode[] {
  const end = (key: string, side: End): TreeNode => row([{ kind: 'icon', key, size: 'xxs', ink: 'muted' }, text(`main.${side}`, size, { ink: 'muted' })], { space: 'xs', align: 'center' })
  return [
    row([end('arrow-down', 'min'), end('arrow-up', 'max')], { space: 'm', align: 'center', showIf: 'main.hasRange' }),
    row([text('main.todayMissing', size, { ink: 'muted', shrink: true })], { showIf: LACKS_TODAY }),
  ]
}

function valueNumber({ units, icon: picked, today }: TreeOptions): Trees {
  const round = centred('l', { weight: 'semibold', shrink: true })
  const under = (size: Size): readonly TreeNode[] => (today ? todayRows(size) : [])
  return {
    ...valueCards(picked, [value('main', 'xxl', units), ...under('s')], [value('main', 'display', units), ...under('m')]),
    accessoryCircular: column(units.value ? [round, UNIT] : [round], { align: 'center' }),
    accessoryRectangular: column([name(), value('main', 'l', units), ...under('xs')]),
    accessoryInline: value('main', 's', units),
  }
}

function valueTrend(options: TreeOptions): Trees {
  const { units } = options
  // `main.trend` always has its unit. Without units the tree holds the arrow alone, and the face writes the bare change after it
  // (`WidgetInterpreter.homeTrend`): a bind for that would be a dash in an app that does not know it.
  const change = trending(units.value || units.trend ? [trendIcon, trendText] : [trendIcon])
  return {
    ...valueNumber(options),
    ...valueCards(options.icon, [value('main', 'xl', units), change], [value('main', 'xxl', units), change]),
    accessoryRectangular: column([name(), row([value('main', 'm', units), trending([trendIcon])], { space: 'xs', align: 'center' })]),
  }
}

// ---------------------------------------------------------------- gauge

// The Home Screen already insets a design (`HOME_MARGIN`): a gauge adds no inset of its own, so it has the whole height.

function ringTrees(style: 'ring' | 'full', options: TreeOptions): Trees {
  const { units } = options
  const ring = (size: Size, center: TreeNode): TreeNode => gaugeNode(style, size, options, center)
  const big = centred('l', { weight: 'semibold', shrink: true })
  const large = centred('xxl', { weight: 'semibold', shrink: true })
  const beside = column([name(), value('main', 'm', units), range(units)])
  // On the Home Screen the ring asks for more than there is: it takes the height the other rows leave it.
  return {
    small: column([ring('display', units.value ? column([big, UNIT], { align: 'center' }) : big), name(), range(units)], { space: 'xs', align: 'center' }),
    medium: row([ring('display', large), column([name(), value('main', 'xxl', units), range(units)], { space: 'xs' })], { space: 'm', align: 'center' }),
    accessoryCircular: ring('l', centred('s')),
    accessoryRectangular: row([ring('l', centred('s', { shrink: true })), beside], { space: 's', align: 'center' }),
    accessoryInline: value('main', 's', units),
  }
}

function barTrees(style: 'bar' | 'zones', options: TreeOptions): Trees {
  const { units } = options
  const strip = (size: Size): TreeNode => gaugeNode(style, size, options)
  const round = ringTrees('ring', options)
  return {
    small: column([name(), SPACER, value('main', 'xxl', units), strip('m'), ends(units)], { space: 's' }),
    medium: column([name(), SPACER, value('main', 'display', units), strip('m'), ends(units)], { space: 's' }),
    accessoryCircular: orSpacer(round.accessoryCircular),
    // The ends sit beside the bar: a face has no height for a line of their own.
    accessoryRectangular: column([name(), value('main', 'm', units), row([endText('min', 'xs', units), strip('s'), endText('max', 'xs', units)], { space: 'xs', align: 'center' })]),
    accessoryInline: value('main', 's', units),
  }
}

/** Three rows: the minimum, the value, the maximum. The value is the large one, so it reads as the current one. */
function stackTrees({ units, icon: picked }: TreeOptions): Trees {
  const arrow: Readonly<Record<End, string>> = { min: 'arrow-down-to-line', max: 'arrow-up-to-line' }
  const shown: Readonly<Record<End, string>> = { min: 'main.hasMin', max: 'main.hasMax' }
  const end = (side: End, size: Size): TreeNode =>
    row([{ kind: 'icon', key: arrow[side], size: 'xs', ink: 'muted' }, endText(side, size, units)], { space: 'xs', align: 'center', showIf: shown[side] })
  const rows = (small: Size, big: Size): readonly TreeNode[] => [end('min', small), value('main', big, units), end('max', small)]
  return {
    small: column([name(), SPACER, ...rows('m', 'xxl')], { space: 'xs', grow: true }),
    medium: row([...(picked ? [icon('xxl', { ink: 'accent' })] : []), column([name(), SPACER, ...rows('m', 'display')], { grow: true })], { space: 'l', align: 'center' }),
    accessoryCircular: column(
      [text('main.min', 'xxs', { ink: 'muted' }), centred('m', { weight: 'semibold', shrink: true }), text('main.max', 'xxs', { ink: 'muted' })],
      { align: 'center' },
    ),
    accessoryRectangular: column([...rows('xs', 'xl')]),
    accessoryInline: value('main', 's', units),
  }
}

// ---------------------------------------------------------------- line

function sparkTrees(style: 'line' | 'area' | 'extremes' | 'bars', options: TreeOptions): Trees {
  const { units } = options
  const chart = (size: Size): TreeNode => ({ kind: 'sparkline', bind: 'main', ink: 'accent', size, ...(style === 'line' ? {} : { style }) })
  return {
    small: column([name(), value('main', 'xl', units), SPACER, chart('l')], card),
    medium: column([row([name(), SPACER, value('main', 'l', units)], { align: 'center' }), chart('xl')], { pad: 'm', space: 's' }),
    accessoryCircular: orSpacer(valueNumber(options).accessoryCircular),
    accessoryRectangular: column([row([name(), SPACER, value('main', 's', units)], { align: 'center' }), chart(style === 'extremes' ? 'l' : 's')]),
    accessoryInline: value('main', 's', units),
  }
}

// ---------------------------------------------------------------- control

function controlState(): Trees {
  const state = text('main.text', 'l', { weight: 'semibold', lines: 2, shrink: true })
  return {
    small: column([icon('xl', { ink: 'accent' }), SPACER, name(), state], card),
    medium: row([icon('xl', { ink: 'accent' }), column([name(), state])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryCircular: column([icon('l')], { align: 'center' }),
    accessoryRectangular: row([icon('l'), column([name(), text('main.text', 'm', { weight: 'semibold' })])], { space: 's', align: 'center' }),
    accessoryInline: text('main.text', 's'),
  }
}

// ---------------------------------------------------------------- camera

function cameraPicture(): Trees {
  const picture = column([{ kind: 'image', bind: 'cam' }])
  return { small: picture, medium: picture }
}

// ---------------------------------------------------------------- list

/** More rows than this leave no room for a title on the small format. */
const SMALL_TITLED_ROWS = 2

/** The lines of a rectangular face, a title included. */
const FACE_ROWS = 3

/** A Home Screen list under its title starts at the widget's own inset, so the title has the whole width. */
const titledCard: Props = { space: 'xs', grow: true }

function listRows({ keys, units, title }: TreeOptions): Trees {
  const first = (count: number): readonly string[] => keys.slice(0, count)
  const labelled = (key: string, size: Size): TreeNode => row([text(`${key}.label`, size, { ink: 'muted' }), SPACER, value(key, size, units)], { space: 's' })
  const stacked = first(3).flatMap((key) => [text(`${key}.label`, 's', { ink: 'muted' }), value(key, 'm', units)])
  const lines = first(4).map((key) => labelled(key, 'm'))
  return {
    small: title === '' || keys.length > SMALL_TITLED_ROWS ? column(stacked, card) : column([heading(title), ...stacked], titledCard),
    medium: title === '' ? column([name(), ...lines], { pad: 'm', space: 's' }) : column([heading(title), ...lines], { ...titledCard, space: 's' }),
    accessoryRectangular: column([...(title === '' ? [] : [heading(title)]), ...first(title === '' ? FACE_ROWS : FACE_ROWS - 1).map((key) => labelled(key, 's'))]),
    accessoryInline: row(first(2).flatMap((key, index) => (index === 0 ? [value(key, 's', units)] : [{ kind: 'text', text: '·', size: 's' }, value(key, 's', units)])), { space: 'xs' }),
  }
}

function listGrid(options: TreeOptions): Trees {
  const { keys, units, title } = options
  const titled = title !== ''
  // Under a title every cell starts at the left of its column, like the title itself.
  const cell = (key: string, size: Size): TreeNode => column([text(`${key}.label`, 'xs', { ink: 'muted' }), value(key, size, units)], titled ? { grow: true } : {})
  const bare = (key: string): TreeNode => (titled ? column([value(key, 's', units)], { grow: true }) : value(key, 's', units))
  const grid = (space: 'xs' | 's', of: (key: string) => TreeNode, extra: Props = {}): TreeNode => ({ kind: 'grid', cols: 2, space, children: keys.slice(0, 4).map(of), ...extra })
  const home = (size: Size): TreeNode =>
    titled ? column([heading(title), grid('s', (key) => cell(key, size))], { ...titledCard, space: 's' }) : grid('s', (key) => cell(key, size), { pad: 'm' })
  return {
    small: home('m'),
    medium: home('l'),
    accessoryRectangular: titled ? column([heading(title), grid('xs', bare)]) : grid('xs', bare),
    accessoryInline: orSpacer(listRows(options).accessoryInline),
  }
}

function listFirstOnly(keys: readonly string[]): TreeNode {
  return column([text(`${keys[0] ?? 'a'}.number`, 'l', { weight: 'semibold', shrink: true })], { align: 'center' })
}

// ---------------------------------------------------------------- routing

function baseTrees(type: WidgetType, variant: WidgetVariant, options: TreeOptions): Trees {
  switch (type) {
    case 'value':
      return variant === 'trend' ? valueTrend(options) : valueNumber(options)
    case 'gauge':
      if (variant === 'bar' || variant === 'zones') return barTrees(variant, options)
      if (variant === 'stack') return stackTrees(options)
      return ringTrees(variant === 'full' ? 'full' : 'ring', options)
    case 'line':
      return sparkTrees(variant === 'area' || variant === 'extremes' || variant === 'bars' ? variant : 'line', options)
    case 'control':
      return controlState()
    case 'camera':
      return cameraPicture()
    case 'list':
      return variant === 'grid' ? listGrid(options) : listRows(options)
  }
}

/**
 * The trees of one variant for every format of `place`. A round face takes the type's simple tree (a bar, a zones strip,
 * a chart or rows are too small there); the corner draws what the circular draws.
 */
export function variantTrees(place: WidgetPlace, type: WidgetType, variant: WidgetVariant, options: TreeOptions): Trees {
  const trees = baseTrees(type, variant, options)
  const roundTree = type === 'list' ? listFirstOnly(options.keys) : trees.accessoryCircular
  const result: Trees = {}
  for (const family of formatsOf(place)) {
    const tree = isRoundFamily(family) ? roundTree : trees[family]
    if (tree !== undefined) result[family] = tree
  }
  return result
}

/** Every node kind a tree uses, children and slots included (the way a design is read back to a type). */
export function kindsOf(node: unknown): ReadonlySet<string> {
  const found = new Set<string>()
  const visit = (current: unknown): void => {
    if (typeof current !== 'object' || current === null) return
    if (Array.isArray(current)) return void current.forEach(visit)
    for (const [prop, child] of Object.entries(current)) {
      if (prop === 'kind' && typeof child === 'string') found.add(child)
      else visit(child)
    }
  }
  visit(node)
  return found
}

/** The first node of `kind` anywhere in a tree, or `null`. */
export function firstOfKind(node: unknown, kind: string): Readonly<Record<string, unknown>> | null {
  if (typeof node !== 'object' || node === null) return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = firstOfKind(child, kind)
      if (found !== null) return found
    }
    return null
  }
  const record: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(node))
  if (record.kind === kind) return record
  for (const child of Object.values(record)) {
    const found = firstOfKind(child, kind)
    if (found !== null) return found
  }
  return null
}

/** What a round face adds under a plain number, read from the design's other trees (`WidgetInterpreter.foot`); a chart of extremes adds nothing. */
export function roundFootOf(trees: Trees): 'trend' | 'line' | null {
  if (hasBindEnding(trees, '.trendIcon')) return 'trend'
  const chart = firstOfKind(trees, 'sparkline')
  return chart !== null && chart.style !== 'extremes' ? 'line' : null
}

/** Whether a node anywhere in a tree is drawn behind the flag `showIf`. */
export function hasGate(node: unknown, showIf: string): boolean {
  if (typeof node !== 'object' || node === null) return false
  if (Array.isArray(node)) return node.some((child) => hasGate(child, showIf))
  return Object.entries(node).some(([prop, child]) => (prop === 'showIf' ? child === showIf : hasGate(child, showIf)))
}

/** Which units a stored design's trees show: a tree with no value at all (a camera) reads as the default. */
export function unitsOfTrees(trees: unknown): TreeUnits {
  const value = kindsOf(trees).has('value') || ['.text', '.unit'].some((bind) => hasBindEnding(trees, bind))
  return { value: value || !hasBindEnding(trees, '.number'), range: hasBindEnding(trees, '.minText') || hasBindEnding(trees, '.rangeText'), trend: hasBindEnding(trees, '.trend') }
}

/** The title a stored grid or list was written with: the written-out text that opens the column of any of its formats. */
export function titleOfTrees(trees: unknown): string {
  if (typeof trees !== 'object' || trees === null) return ''
  for (const tree of Object.values(trees)) {
    if (!isTree(tree) || tree.kind !== 'column' || !Array.isArray(tree.children)) continue
    const first: unknown = tree.children[0]
    if (isTree(first) && first.kind === 'text' && typeof first.text === 'string') return first.text
  }
  return ''
}

function isTree(node: unknown): node is TreeNode {
  return typeof node === 'object' && node !== null && 'kind' in node && typeof node.kind === 'string'
}

/** Whether a bind anywhere in a tree ends with `suffix` (a list row's `.label`, a value's `.trend`). */
export function hasBindEnding(node: unknown, suffix: string): boolean {
  if (typeof node !== 'object' || node === null) return false
  if (Array.isArray(node)) return node.some((child) => hasBindEnding(child, suffix))
  return Object.entries(node).some(([prop, child]) => (prop === 'bind' && typeof child === 'string' ? child.endsWith(suffix) : hasBindEnding(child, suffix)))
}
