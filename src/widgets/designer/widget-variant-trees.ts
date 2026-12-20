/**
 * The trees of the designer's variants (planning#1412), one per format of a place: the same trees as the schema doc's
 * "preset trees" list and `modules/push-kit/ios/Tests/Fixtures/presets/` for the variants the engine already drew
 * (value number, gauge arc, control state, camera picture), plus the new ones. A round face (circular, corner) and the
 * inline line cannot draw rows, a bar or a chart: they draw the simple variant of the type. Pure.
 *
 * Trees are loose records here: the installed `@dominevo/types` may not know a new gauge style or a `scale` yet, which
 * is exactly why the new variants sit behind `schema-gate.ts`.
 */
import { FAMILIES_OF_PLACE, isRoundFamily, type WidgetFamily, type WidgetPlace, type WidgetType, type WidgetVariant } from './create-flow.js'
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
  /** The hub's schema accepts the new vocabulary: the arc marker and the scale are written. */
  readonly accepts: boolean
  /** The gauge colour scale, or `null` for the single colour. */
  readonly scale: TreeScale | null
}

type Size = 'xxs' | 'xs' | 's' | 'm' | 'l' | 'xl' | 'xxl'
type Props = Readonly<Record<string, unknown>>

const text = (bind: string, size: Size, extra: Props = {}): TreeNode => ({ kind: 'text', bind, size, ...extra })
const icon = (size: Size, extra: Props = {}): TreeNode => ({ kind: 'icon', bind: 'design.icon', size, ...extra })
const value = (bind: string, size: Size): TreeNode => ({ kind: 'value', bind, size, weight: 'semibold' })
const name = (size: Size = 's'): TreeNode => text('design.name', size, { ink: 'muted' })
const column = (children: readonly TreeNode[], extra: Props = {}): TreeNode => ({ kind: 'column', children, ...extra })
const row = (children: readonly TreeNode[], extra: Props = {}): TreeNode => ({ kind: 'row', children, ...extra })
const SPACER: TreeNode = { kind: 'spacer' }
const card: Props = { pad: 'm', space: 'xs' }

const trendIcon: TreeNode = { kind: 'icon', bind: 'main.trendIcon', size: 's', inkBind: 'main.trendInk', showIf: 'main.hasTrend' }
const trendText: TreeNode = { kind: 'text', bind: 'main.trend', size: 'xs', inkBind: 'main.trendInk', showIf: 'main.hasTrend' }
const ends: TreeNode = row([text('main.min', 'xs', { ink: 'muted' }), SPACER, text('main.max', 'xs', { ink: 'muted' })])

function gaugeNode(style: 'ring' | 'full' | 'bar' | 'zones', size: Size, options: TreeOptions, center?: TreeNode): TreeNode {
  const arc = style === 'ring'
  const scaled = options.accepts && options.scale !== null && style !== 'zones'
  return {
    kind: 'gauge',
    bind: 'main',
    style,
    size,
    ink: 'accent',
    ...(center !== undefined ? { center } : {}),
    ...(arc && options.accepts ? { marker: true } : {}),
    ...(scaled ? { scale: options.scale } : {}),
  }
}

const centred = (size: Size, extra: Props = {}): TreeNode => text('main.number', size, extra)
/** A tree a builder always defines, for the type checker that cannot see it. */
const orSpacer = (node: TreeNode | undefined): TreeNode => node ?? SPACER

// ---------------------------------------------------------------- value

function valueNumber(): Trees {
  return {
    small: column([icon('l', { ink: 'accent' }), SPACER, name(), value('main', 'xxl')], card),
    medium: row([icon('xl', { ink: 'accent' }), column([name(), value('main', 'xxl')])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryCircular: column([centred('l', { weight: 'semibold', shrink: true })], { align: 'center' }),
    accessoryRectangular: column([name(), value('main', 'l')]),
    accessoryInline: value('main', 's'),
  }
}

function valueTrend(): Trees {
  const change = row([trendIcon, trendText], { space: 'xs', align: 'center' })
  return {
    ...valueNumber(),
    small: column([icon('l', { ink: 'accent' }), SPACER, name(), value('main', 'xl'), change], card),
    medium: row([icon('xl', { ink: 'accent' }), column([name(), value('main', 'xl'), change])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryRectangular: column([name(), row([value('main', 'm'), trendIcon], { space: 'xs', align: 'center' })]),
  }
}

// ---------------------------------------------------------------- gauge

function ringTrees(style: 'ring' | 'full', options: TreeOptions): Trees {
  const ring = (size: Size, center: Size, extra: Props = {}): TreeNode => gaugeNode(style, size, options, centred(center, extra))
  return {
    small: column([ring('xl', 'l', { weight: 'semibold' }), name()], { ...card, align: 'center' }),
    medium: row([ring('xl', 'l', { weight: 'semibold' }), column([name(), text('main.text', 'm', { weight: 'semibold' })])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryCircular: ring('l', 's'),
    accessoryRectangular: row([ring('l', 's'), column([name(), text('main.text', 'm', { weight: 'semibold' })])], { space: 's', align: 'center' }),
    accessoryInline: value('main', 's'),
  }
}

function barTrees(style: 'bar' | 'zones', options: TreeOptions): Trees {
  const strip = (size: Size): TreeNode => gaugeNode(style, size, options)
  const round = ringTrees('ring', options)
  return {
    small: column([name(), value('main', 'xl'), strip('m'), ends], { ...card, space: 's' }),
    medium: column([name(), value('main', 'xl'), strip('m'), ends], { pad: 'm', space: 's' }),
    accessoryCircular: orSpacer(round.accessoryCircular),
    accessoryRectangular: column([name(), text('main.text', 'm', { weight: 'semibold' }), strip('s')]),
    accessoryInline: value('main', 's'),
  }
}

// ---------------------------------------------------------------- line

function sparkTrees(style: 'line' | 'area' | 'extremes' | 'bars'): Trees {
  const chart = (size: Size): TreeNode => ({ kind: 'sparkline', bind: 'main', ink: 'accent', size, ...(style === 'line' ? {} : { style }) })
  return {
    small: column([name(), value('main', 'xl'), SPACER, chart('l')], card),
    medium: column([row([name(), SPACER, value('main', 'l')], { align: 'center' }), chart('xl')], { pad: 'm', space: 's' }),
    accessoryCircular: orSpacer(valueNumber().accessoryCircular),
    accessoryRectangular: column([row([name(), SPACER, value('main', 's')], { align: 'center' }), chart('s')]),
    accessoryInline: value('main', 's'),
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

const labelled = (key: string, size: Size): TreeNode => row([text(`${key}.label`, size, { ink: 'muted' }), SPACER, value(key, size)], { space: 's' })

function listRows(keys: readonly string[]): Trees {
  const first = (count: number): readonly string[] => keys.slice(0, count)
  return {
    small: column(first(3).flatMap((key) => [text(`${key}.label`, 's', { ink: 'muted' }), value(key, 'm')]), card),
    medium: column([name(), ...first(4).map((key) => labelled(key, 'm'))], { pad: 'm', space: 's' }),
    accessoryRectangular: column(first(2).map((key) => labelled(key, 's'))),
    accessoryInline: row(first(2).flatMap((key, index) => (index === 0 ? [value(key, 's')] : [{ kind: 'text', text: '·', size: 's' }, value(key, 's')])), { space: 'xs' }),
  }
}

function listGrid(keys: readonly string[]): Trees {
  const cell = (key: string, size: Size): TreeNode => column([text(`${key}.label`, 'xs', { ink: 'muted' }), value(key, size)])
  const grid = (size: Size, extra: Props): TreeNode => ({ kind: 'grid', cols: 2, space: 's', children: keys.slice(0, 4).map((key) => cell(key, size)), ...extra })
  return {
    small: grid('m', { pad: 'm' }),
    medium: grid('l', { pad: 'm' }),
    accessoryRectangular: { kind: 'grid', cols: 2, space: 'xs', children: keys.slice(0, 4).map((key) => value(key, 's')) },
    accessoryInline: orSpacer(listRows(keys).accessoryInline),
  }
}

function listFirstOnly(keys: readonly string[]): TreeNode {
  return column([text(`${keys[0] ?? 'a'}.number`, 'l', { weight: 'semibold', shrink: true })], { align: 'center' })
}

// ---------------------------------------------------------------- routing

function baseTrees(type: WidgetType, variant: WidgetVariant, options: TreeOptions): Trees {
  switch (type) {
    case 'value':
      return variant === 'trend' ? valueTrend() : valueNumber()
    case 'gauge':
      if (variant === 'bar' || variant === 'zones') return barTrees(variant, options)
      return ringTrees(variant === 'full' ? 'full' : 'ring', options)
    case 'line':
      return sparkTrees(variant === 'area' || variant === 'extremes' || variant === 'bars' ? variant : 'line')
    case 'control':
      return controlState()
    case 'camera':
      return cameraPicture()
    case 'list':
      return variant === 'grid' ? listGrid(options.keys) : listRows(options.keys)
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
  for (const family of FAMILIES_OF_PLACE[place]) {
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

/** Whether a bind anywhere in a tree ends with `suffix` (a list row's `.label`, a value's `.trend`). */
export function hasBindEnding(node: unknown, suffix: string): boolean {
  if (typeof node !== 'object' || node === null) return false
  if (Array.isArray(node)) return node.some((child) => hasBindEnding(child, suffix))
  return Object.entries(node).some(([prop, child]) => (prop === 'bind' && typeof child === 'string' ? child.endsWith(suffix) : hasBindEnding(child, suffix)))
}
