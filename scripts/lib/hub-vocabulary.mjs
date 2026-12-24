/**
 * The hub's graphics vocabulary, read from the PUBLISHED `@dominevo/types` (the same copy metro, vitest and CI
 * resolve), and the exhaustiveness rules every viewer graphics map is held to (planning#1409): a tile kind, a device
 * type or a tone the hub knows and a generated map does not is a build failure that NAMES it. There is no generic
 * fallback glyph and no default colour: a gap is fixed in the viewer's map, never papered over.
 *
 * `DeviceType` carries real device types only here (roles are `DeviceRole`, a separate enum), so every value is a
 * "real type". When the hub exports a `TILE_BY_TYPE` classification this module reads it instead.
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/**
 * The colour tokens one tile tone is painted with (`ink`: outline glyph and icon, `fill`/`on`: solid glyph). Mirrors
 * `tonePalette` in `src/components/tiles/tile-model.ts`; `check-kind-palette` fails when the two disagree.
 */
export const TONE_TOKENS = {
  primary: { ink: 'primary', fill: 'primaryToneFill', on: 'primaryToneOn' },
  success: { ink: 'success', fill: 'successFill', on: 'successOn' },
  warning: { ink: 'warning', fill: 'warningFill', on: 'warningOn' },
  danger: { ink: 'danger', fill: 'dangerFill', on: 'dangerOn' },
  info: { ink: 'info', fill: 'infoFill', on: 'infoOn' },
  heat: { ink: 'heat', fill: 'heatFill', on: 'heatOn' },
  muted: { ink: 'foregroundMuted', fill: 'neutralFill', on: 'neutralOn' },
}

const GENERIC_TYPE = 'generic'

/**
 * The only device types allowed to wear the generic icon: the generic type itself, and `container`, which the hub
 * deliberately maps to the same box. Any other type landing on the generic key is a type the hub forgot to map.
 */
const GENERIC_ICON_TYPES = [GENERIC_TYPE, 'container']

/** The vocabulary the hub publishes. */
export function readHubVocabulary() {
  const hub = require('@dominevo/types/client')
  const looks = hub.tileLookRows()
  return {
    iconKeys: [...hub.ICON_KEYS],
    tileKinds: [...hub.TILE_KINDS],
    deviceTypes: Object.values(hub.DeviceType),
    /** The catalog key a device type wears. */
    deviceTypeIconKey: (type) => hub.deviceTypeIconKey(type),
    /** The tones a tile kind paints with, over every role and state. */
    tonesOfKind: (kind) => [...new Set(looks.filter((row) => row.kind === kind).map((row) => row.tone))].sort(),
  }
}

/** The tile kinds of the vocabulary with no look row at all (the hub drew nothing for them). */
export function tileKindsWithoutLook(vocab) {
  return vocab.tileKinds.filter((kind) => vocab.tonesOfKind(kind).length === 0)
}

/**
 * Every icon gap of the catalog, one readable line each: a device type whose icon is not a catalog key, a tile
 * kind that paints no tone, a catalog key (or a device type's key) with no lucide node.
 */
export function iconGaps(vocab, nodeKeys) {
  const have = new Set(nodeKeys)
  const catalog = new Set(vocab.iconKeys)
  const genericKey = vocab.deviceTypeIconKey(GENERIC_TYPE)
  const gaps = []
  for (const type of vocab.deviceTypes) {
    const key = vocab.deviceTypeIconKey(type)
    // `deviceTypeIconKey` answers the generic key for a type its table lacks, so that answer is a gap unless allowed.
    if (key === genericKey && !GENERIC_ICON_TYPES.includes(type)) {
      gaps.push(`device type "${type}" wears the generic icon "${key}": the hub has no icon mapped for it`)
    } else if (!catalog.has(key)) gaps.push(`device type "${type}" wears "${key}", which is not a catalog icon key`)
    else if (!have.has(key)) gaps.push(`device type "${type}" wears "${key}", which has no lucide node`)
  }
  for (const key of vocab.iconKeys) if (!have.has(key)) gaps.push(`icon key "${key}" has no lucide node`)
  for (const kind of tileKindsWithoutLook(vocab)) gaps.push(`tile kind "${kind}" has no tile look`)
  return gaps
}

/** The palette tokens a tone needs that the carried set lacks, `tone: token` per line; an unknown tone is a gap too. */
export function paletteGaps(vocab, carriedTokens) {
  const have = new Set(carriedTokens)
  const gaps = []
  for (const kind of vocab.tileKinds) {
    for (const tone of vocab.tonesOfKind(kind)) {
      const tokens = TONE_TOKENS[tone]
      if (tokens === undefined) {
        gaps.push(`tile kind "${kind}" paints tone "${tone}", which the viewer has no tokens for`)
        continue
      }
      for (const token of Object.values(tokens)) {
        if (!have.has(token)) gaps.push(`tile kind "${kind}" tone "${tone}" needs palette token "${token}"`)
      }
    }
  }
  return [...new Set(gaps)]
}

/** The tones every tile kind paints that the viewer's tone switch (`caseTones`) has no `case` for. */
export function toneSwitchGaps(vocab, caseTones) {
  const have = new Set(caseTones)
  const gaps = []
  for (const kind of vocab.tileKinds) {
    for (const tone of vocab.tonesOfKind(kind)) {
      if (!have.has(tone)) gaps.push(`tile kind "${kind}" paints tone "${tone}", which tile-model has no case for`)
    }
  }
  return gaps
}

/** Exit non-zero with every gap listed, or return. */
export function failOnGaps(label, gaps) {
  if (gaps.length === 0) return
  console.error(`${label}: ${gaps.length} gap(s) against the hub vocabulary, no fallback is drawn`)
  for (const gap of gaps) console.error(`  - ${gap}`)
  process.exit(1)
}
