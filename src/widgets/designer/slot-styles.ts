/**
 * Which types and styles each slot offers (planning#1653), read off what the slot draws: a style with no tree there, one
 * that draws the same as a style before it, and a type that comes down to the plain number are not offered. Pure.
 */
import { WIDGET_TYPES, WIDGET_VARIANTS, isRoundFamily, isVariantOf, type VariantDef, type WidgetFamily, type WidgetType, type WidgetVariant } from './create-flow.js'
import { firstOfKind, hasBindEnding, roundFootOf, variantTrees, type TreeOptions } from './widget-variant-trees.js'

/** The same keys for every type, and nothing optional: only the style makes two drawings differ. */
const BARE: TreeOptions = { keys: ['main', 'b'], scale: null, coloured: false, units: { value: false, range: false }, icon: false, today: false, title: '' }

/** What `family` draws of a style, as a text to compare; `null` when it draws nothing. */
function drawnIn(family: WidgetFamily, type: WidgetType, variant: WidgetVariant): string | null {
  const trees = variantTrees(family === 'small' || family === 'medium' ? 'home' : 'watch', type, variant, BARE)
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

/** Whether one of the formats can write `unit`: a circle has a place for it only under a plain number, and for "%" in a full ring. */
export function writesUnit({ families, type, variant }: StyledSlots, unit: string | null): boolean {
  return families.some((family) => family !== 'accessoryCircular' || (type === 'value' && variant === 'number') || (variant === 'full' && unit?.startsWith('%') === true))
}
