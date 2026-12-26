/**
 * Which types and styles each slot offers and how many values it takes (planning#1653), read off what the slot draws: a style with no tree there, one
 * that draws the same as a style before it, and a type that comes down to the plain number are not offered. Pure.
 */
import { LIST_MAX_ROWS, WIDGET_TYPES, WIDGET_VARIANTS, isRoundFamily, isVariantOf, type VariantDef, type WidgetFamily, type WidgetPlace, type WidgetType, type WidgetVariant } from './create-flow.js'
import { firstOfKind, hasBindEnding, roundFootOf, variantTrees, titleOfTrees, type TreeNode, type TreeOptions } from './widget-variant-trees.js'

/** The same keys for every type, and nothing optional: only the style makes two drawings differ. */
const BARE: TreeOptions = { keys: ['main', 'b'], scale: null, coloured: false, units: { value: false, range: false, trend: false }, icon: false, today: false, title: '' }

/** A place that has `family`. */
function placeDrawing(family: WidgetFamily): WidgetPlace {
  return family === 'small' || family === 'medium' ? 'home' : 'watch'
}

/** What `family` draws of a style, as a text to compare; `null` when it draws nothing. */
function drawnIn(family: WidgetFamily, type: WidgetType, variant: WidgetVariant): string | null {
  const trees = variantTrees(placeDrawing(family), type, variant, BARE)
  const tree = trees[family]
  if (tree === undefined) return null
  const zones = variant === 'zones'
  if (family === 'accessoryCorner') {
    // The corner is parts, not a tree (`WidgetInterpreter.corner`): an icon, or the number with the one curved gauge.
    if (firstOfKind(tree, 'icon') !== null) return 'icon'
    return firstOfKind(tree, 'gauge') !== null || hasBindEnding(tree, '.min') ? `gauge ${String(zones)}` : 'number'
  }
  return JSON.stringify(isRoundFamily(family) ? [tree, zones, roundFootOf(trees)] : tree)
}

function stylesOf(type: WidgetType, family: WidgetFamily): readonly WidgetVariant[] {
  const all: readonly VariantDef[] = WIDGET_VARIANTS[type]
  const seen = new Set<string | null>([null, ...(type === 'value' ? [] : [drawnIn(family, 'value', 'number')])])
  return all.flatMap(({ id: variant }) => {
    if (!isVariantOf(type, variant)) return []
    const drawn = drawnIn(family, type, variant)
    if (seen.has(drawn)) return []
    seen.add(drawn)
    return [variant]
  })
}

/** The styles of `type` that at least one of `families` draws, the first being the one a new widget starts on. */
export function stylesFor(type: WidgetType, families: readonly WidgetFamily[]): readonly WidgetVariant[] {
  const offered = new Set(families.flatMap((family) => stylesOf(type, family)))
  const all: readonly VariantDef[] = WIDGET_VARIANTS[type]
  return all.flatMap(({ id }) => [...offered].filter((variant) => variant === id))
}

/** The types with a style of their own in at least one of `families`. */
export function typesFor(families: readonly WidgetFamily[]): readonly WidgetType[] {
  return WIDGET_TYPES.filter((type) => stylesFor(type, families).length > 0)
}

/** Whether one of `families` has rows of text: a title, or the day's extremes under a value. */
export function hasRowRoom(families: readonly WidgetFamily[]): boolean {
  return families.some((family) => !isRoundFamily(family) && family !== 'accessoryInline')
}

interface StyledSlots {
  readonly families: readonly WidgetFamily[]
  readonly type: WidgetType
  readonly variant: WidgetVariant
}

/** Whether one of the formats can write `unit`: a circle has a place for it only under a plain number, and for "%" in a full ring; a corner with a gauge only for a sign beside the number (`WidgetCorner`). */
export function writesUnit({ families, type, variant }: StyledSlots, unit: string | null): boolean {
  const sign = unit?.startsWith('°') === true || unit?.startsWith('%') === true
  return families.some((family) => (family === 'accessoryCorner' && type === 'gauge' ? sign : family !== 'accessoryCircular') || (type === 'value' && variant === 'number') || (variant === 'full' && unit?.startsWith('%') === true))
}

/** As many source keys as a design can hold. */
const EVERY_KEY = ['a', 'b', 'c', 'd'].slice(0, LIST_MAX_ROWS)

/** The sources a tree draws: the part before the dot of each of its binds, the design's own name aside. */
function sourcesIn(node: unknown): ReadonlySet<string> {
  if (typeof node !== 'object' || node === null) return new Set()
  if (Array.isArray(node)) return new Set(node.flatMap((child) => [...sourcesIn(child)]))
  return new Set(Object.entries(node).flatMap(([prop, child]) => {
    if (prop !== 'bind' || typeof child !== 'string') return [...sourcesIn(child)]
    const [source = child] = child.split('.')
    return source === 'design' ? [] : [source]
  }))
}

interface TitledSlots extends StyledSlots {
  readonly title: string
}

/**
 * The most values a design takes: what the format with the most room draws of it, counted in its tree. Never less than one.
 * Where a title is drawn only over fewer values, those are the most it takes.
 */
export function mostValues({ families, type, variant, title }: TitledSlots): number {
  const counts = families.map((family) => {
    const heading = title.trim()
    const treeOf = (keys: readonly string[]): TreeNode | undefined => variantTrees(placeDrawing(family), type, variant, { ...BARE, keys, title: heading })[family]
    const titled = EVERY_KEY.map((_, index) => treeOf(EVERY_KEY.slice(0, EVERY_KEY.length - index))).find((tree) => titleOfTrees({ tree }) === heading)
    return sourcesIn(titled ?? treeOf(EVERY_KEY)).size
  })
  return Math.max(1, ...counts)
}

/** Whether `next` draws every value `draft` draws now: a style or a title that would drop one is not offered. */
export function keepsValues(draft: TitledSlots & { readonly bindings: readonly unknown[] }, next: Partial<Pick<TitledSlots, 'variant' | 'title'>>): boolean {
  return mostValues({ ...draft, ...next }) >= Math.min(draft.bindings.length, mostValues(draft))
}
