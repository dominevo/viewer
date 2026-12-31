/**
 * The remote layout the viewer draws: the saved grid of a `remote` extension
 * (columns × rows, buttons, group frames), read from the hub's template store.
 * The admin UI draws the same payload; here it is parsed STRUCTURALLY, because
 * the schema's value is not part of the viewer's `@dominevo/types/client` entry.
 * A payload that is not a remote layout is `null` — "we cannot draw it", never
 * an empty remote.
 *
 * Pure: no React, no hub. The sheet (`RemoteSheet.tsx`) places what this returns.
 */

import '../../lib/framework-catalogs.js'
import { remoteRoleIcon, remoteRoleLabel, remoteRoleLegend, type VocabLocale } from '@dominevo/types/client'
import { resolveAppBrand, type AppBrand } from './app-brand-icons.js'
import { DEFAULT_APP_LOCALE, appLocaleOf } from '../../../shared/app-locales.js'

export interface RemoteLayoutButton {
  readonly id: string
  readonly role: string
  readonly row: number
  readonly col: number
  readonly rowSpan: number
  readonly colSpan: number
  readonly icon?: string
  readonly label?: string
  readonly shape?: string
  readonly tone?: string
}

export interface RemoteLayoutGroup {
  readonly id: string
  readonly frame: string
  readonly row: number
  readonly col: number
  readonly rowSpan: number
  readonly colSpan: number
}

export interface RemoteLayout {
  readonly columns: number
  readonly rows: number
  readonly buttons: readonly RemoteLayoutButton[]
  readonly groups: readonly RemoteLayoutGroup[]
}

/** The role of the widget key that opens the source picker. It is not a command: no bound role backs it. */
export const SOURCE_SELECT_ROLE = 'source_select'

/** What a declared source is to the picker, when the hub says (`category`). */
export type RemoteSourceCategory = 'channel' | 'app' | 'input'

/**
 * A source the operator declared: a channel by number (`digits`), an input by key sequence, or a
 * source with an infrared code of its own (`ir`, picked by name; the hub sends the code).
 */
export type RemoteSource =
  | {
      readonly kind: 'digits'
      readonly id: string
      readonly name: string
      readonly number: string
      readonly category?: RemoteSourceCategory
    }
  | {
      readonly kind: 'sequence'
      readonly id: string
      readonly name: string
      readonly steps: readonly string[]
      readonly category?: RemoteSourceCategory
    }
  | { readonly kind: 'ir'; readonly id: string; readonly name: string; readonly category?: RemoteSourceCategory }

/** How the power key of a player is pressed (`none`: the player has neither a discrete pair nor a toggle). */
export type RemotePowerStyle = 'discrete' | 'toggle' | 'none'

/** The answer of `mediaPlayerCommands.describe`: the roles a press can reach, their names and the sources. */
export interface RemoteDescription {
  /** The roles that resolve (override, native or the player's own method); an `absent` role is not here. */
  readonly roles: readonly string[]
  /** The role's own name by role (a custom key's "Red"). */
  readonly names: ReadonlyMap<string, string>
  readonly power: RemotePowerStyle
  /** The declared sources; empty when the hub sent none. */
  readonly sources: readonly RemoteSource[]
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function posInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
}

function spanInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1
}

function optString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined
}

function parseButton(raw: unknown): RemoteLayoutButton | null {
  if (!isRecord(raw)) return null
  const { id, role, row, col, rowSpan, colSpan } = raw
  if (typeof id !== 'string' || typeof role !== 'string') return null
  if (!posInt(row) || !posInt(col) || !spanInt(rowSpan) || !spanInt(colSpan)) return null
  const icon = optString(raw.icon)
  const label = optString(raw.label)
  const shape = optString(raw.shape)
  const tone = optString(raw.tone)
  return {
    id, role, row, col, rowSpan, colSpan,
    ...(icon === undefined ? {} : { icon }),
    ...(label === undefined ? {} : { label }),
    ...(shape === undefined ? {} : { shape }),
    ...(tone === undefined ? {} : { tone }),
  }
}

function parseGroup(raw: unknown): RemoteLayoutGroup | null {
  if (!isRecord(raw)) return null
  const { id, frame, row, col, rowSpan, colSpan } = raw
  if (typeof id !== 'string' || typeof frame !== 'string') return null
  if (!posInt(row) || !posInt(col) || !spanInt(rowSpan) || !spanInt(colSpan)) return null
  return { id, frame, row, col, rowSpan, colSpan }
}

/** A stored template payload as a layout, or `null` when it is not a remote layout. */
export function parseRemoteLayout(payload: unknown): RemoteLayout | null {
  if (!isRecord(payload)) return null
  const { columns, rows, buttons, groups } = payload
  if (!spanInt(columns) || !spanInt(rows) || !Array.isArray(buttons)) return null
  const parsedButtons = buttons.map(parseButton)
  if (parsedButtons.some((b) => b === null)) return null
  const parsedGroups = Array.isArray(groups) ? groups.map(parseGroup) : []
  if (parsedGroups.some((g) => g === null)) return null
  return {
    columns,
    rows,
    buttons: parsedButtons.filter((b): b is RemoteLayoutButton => b !== null),
    groups: parsedGroups.filter((g): g is RemoteLayoutGroup => g !== null),
  }
}

/** The resolutions a press can reach; `absent`, and any value this app does not know, is not pressable. */
const PRESSABLE_RESOLUTIONS: ReadonlySet<unknown> = new Set(['override', 'native', 'own-method'])

/** The `mediaPlayerCommands.describe` answer, or `null` when it is not that shape (unknown, not "no commands"). */
export function parseRemoteDescription(raw: unknown): RemoteDescription | null {
  if (!isRecord(raw) || !Array.isArray(raw.roles)) return null
  const roles: string[] = []
  const names = new Map<string, string>()
  for (const entry of raw.roles) {
    if (!isRecord(entry) || typeof entry.role !== 'string') continue
    if (!PRESSABLE_RESOLUTIONS.has(entry.resolution)) continue
    roles.push(entry.role)
    // Only a custom key's label is its own name; a standard role's label is the hub's
    // English word, and the key pad names those in the device's language instead.
    const name = entry.role.startsWith('custom:') ? optString(entry.label) : undefined
    if (name !== undefined) names.set(entry.role, name)
  }
  const power = raw.power === 'discrete' || raw.power === 'toggle' ? raw.power : 'none'
  return { roles, names, power, sources: parseRemoteSources(raw.sources) }
}

function parseCategory(raw: unknown): { readonly category?: RemoteSourceCategory } {
  return raw === 'channel' || raw === 'app' || raw === 'input' ? { category: raw } : {}
}

function parseSource(raw: unknown): RemoteSource | null {
  if (!isRecord(raw)) return null
  const { id, name } = raw
  if (typeof id !== 'string' || typeof name !== 'string' || name.trim() === '') return null
  const category = parseCategory(raw.category)
  if (raw.kind === 'digits') {
    return typeof raw.number === 'string' && raw.number !== ''
      ? { kind: 'digits', id, name, number: raw.number, ...category }
      : null
  }
  if (raw.kind === 'sequence') {
    if (!Array.isArray(raw.steps)) return null
    const steps = raw.steps.filter((s): s is string => typeof s === 'string')
    return steps.length > 0 ? { kind: 'sequence', id, name, steps, ...category } : null
  }
  if (raw.kind === 'ir') return { kind: 'ir', id, name, ...category }
  return null
}

/** The declared sources out of a `describe` answer; anything malformed is left out, absent is none. */
export function parseRemoteSources(raw: unknown): readonly RemoteSource[] {
  if (!Array.isArray(raw)) return []
  return raw.map(parseSource).filter((s): s is RemoteSource => s !== null)
}

/** Whether a layout key is the source picker widget. */
export function isSourceSelect(button: RemoteLayoutButton): boolean {
  return button.role === SOURCE_SELECT_ROLE
}

/**
 * Whether the source picker key is drawn. `commands` undefined/null is the remote not having answered
 * (unknown): nothing is drawn, and nothing is claimed either. Declared sources are the only reason to draw it.
 */
export function sourceKeyVisible(commands: Pick<RemoteDescription, 'sources'> | null | undefined): boolean {
  return commands != null && commands.sources.length > 0
}

export interface SourceSections {
  /** `digits` sources, in channel-number order. */
  readonly channels: readonly Extract<RemoteSource, { kind: 'digits' }>[]
  /** Every other source (a key sequence, an infrared code), in declared order. */
  readonly inputs: readonly Exclude<RemoteSource, { kind: 'digits' }>[]
}

/** The picker's two sections: Channels (number + name) and Inputs (sequences, codes). */
export function sourceSections(sources: readonly RemoteSource[]): SourceSections {
  const channels: Extract<RemoteSource, { kind: 'digits' }>[] = []
  const inputs: Exclude<RemoteSource, { kind: 'digits' }>[] = []
  for (const source of sources) {
    if (source.kind === 'digits') channels.push(source)
    else inputs.push(source)
  }
  channels.sort((a, b) => Number(a.number) - Number(b.number))
  return { channels, inputs }
}

const SOURCES_LABEL: Readonly<Record<VocabLocale, string>> = { en: 'Sources', it: 'Sorgenti' }

/** The source picker key's printed name when the current source is unknown. */
export function sourceKeyFallbackLabel(locale: VocabLocale): string {
  return SOURCES_LABEL[locale]
}

/** The vocabulary's locales: the app language as `it` or `en` (anything else is English). */
export function vocabLocale(language: string | undefined): VocabLocale {
  return appLocaleOf(language) ?? DEFAULT_APP_LOCALE
}

/** A key's name: its own label, else the shared vocabulary's name for its role in `locale`. */
export function keyName(button: RemoteLayoutButton, locale: VocabLocale): string {
  if (isSourceSelect(button)) return button.label ?? sourceKeyFallbackLabel(locale)
  return button.label ?? resolveAppBrand(button.icon)?.label ?? remoteRoleLabel(button.role, locale)
}

/** A key's glyph: the layout's own icon, else the vocabulary's (a custom or unknown role wears the circle). */
export function keyIcon(button: RemoteLayoutButton): string {
  return button.icon ?? remoteRoleIcon(button.role)
}

/** The app brand a key's `app:<key>` icon names, or undefined (not an app key, or a brand the registry lacks). */
export function keyBrand(button: RemoteLayoutButton): AppBrand | undefined {
  return resolveAppBrand(button.icon)
}

/**
 * The catalog glyph a key draws, or undefined when it draws none: an app key
 * draws its brand mark, and a custom key that has a name but no icon of its own
 * prints that name alone rather than a generic circle.
 */
export function keyGlyph(button: RemoteLayoutButton): string | undefined {
  if (keyBrand(button) !== undefined) return undefined
  if (button.icon === undefined && button.label !== undefined && button.role.startsWith('custom:')) return undefined
  return keyIcon(button)
}

/** Glyphs that say too little alone: the key prints its name under them (the guide / e-Manual book). */
const NAMED_GLYPHS: ReadonlySet<string> = new Set(['book-open'])

/** Whether a key prints its name beside its glyph: it has a label of its own, or its glyph is an ambiguous one. */
export function keyPrintsName(button: RemoteLayoutButton): boolean {
  const legend = keyLegend(button)
  if (button.label !== undefined && button.label !== legend) return true
  const glyph = keyGlyph(button)
  return glyph !== undefined && NAMED_GLYPHS.has(glyph)
}

/** Text printed on a key instead of a glyph (a digit), or `undefined`. */
export function keyLegend(button: RemoteLayoutButton): string | undefined {
  return button.icon === undefined ? remoteRoleLegend(button.role) : undefined
}

/** The buttons that do something: a role the remote has a bound command for. */
export function isBound(button: RemoteLayoutButton, bound: ReadonlySet<string>): boolean {
  return bound.has(button.role)
}

const inside = (button: RemoteLayoutButton, group: RemoteLayoutGroup): boolean =>
  button.row >= group.row && button.row < group.row + group.rowSpan && button.col >= group.col && button.col < group.col + group.colSpan

/**
 * A saved layout as the pad draws it (planning#1696): every key stays where its owner put it, and a key the device
 * lacks, or one the caller draws itself (`hidden`), is left out, with the frame that held nothing else.
 */
export function drawnLayout(layout: RemoteLayout, bound: ReadonlySet<string>, hidden: (role: string) => boolean): RemoteLayout {
  const buttons = layout.buttons.filter((button) => isSourceSelect(button) || (isBound(button, bound) && !hidden(button.role)))
  const groups = layout.groups.filter(
    (group) => !layout.buttons.some((button) => inside(button, group)) || buttons.some((button) => inside(button, group)),
  )
  return { ...layout, buttons, groups }
}

/** A divider takes a thin row of its own; every other group frames its cells. */
export function isDividerFrame(frame: string): boolean {
  return frame === 'divider'
}

/** Rows that hold only dividers: drawn as a thin strip, as the admin remote does. */
export function slimRows(layout: RemoteLayout): ReadonlySet<number> {
  const slim = new Set<number>()
  for (const group of layout.groups) {
    if (!isDividerFrame(group.frame) || group.rowSpan !== 1) continue
    const row = group.row
    const shared =
      layout.buttons.some((b) => b.row <= row && row < b.row + b.rowSpan) ||
      layout.groups.some((g) => g !== group && g.row <= row && row < g.row + g.rowSpan)
    if (!shared) slim.add(row)
  }
  return slim
}

/** The vertical offset and height of a row span, in units of one full row (a slim row is `slimUnit`). */
export function rowSpanBox(
  layout: RemoteLayout,
  row: number,
  rowSpan: number,
  slimUnit: number,
): { readonly top: number; readonly height: number } {
  const slim = slimRows(layout)
  const unit = (r: number): number => (slim.has(r) ? slimUnit : 1)
  let top = 0
  for (let r = 0; r < row; r += 1) top += unit(r)
  let height = 0
  for (let r = row; r < row + rowSpan; r += 1) height += unit(r)
  return { top, height }
}

/** The height of the whole grid in full-row units. */
export function totalRows(layout: RemoteLayout, slimUnit: number): number {
  return rowSpanBox(layout, 0, layout.rows, slimUnit).height
}

export type ColourKey = 'red' | 'green' | 'yellow' | 'blue'

const COLOUR_BY_NAME: Readonly<Record<string, ColourKey>> = {
  a: 'red', b: 'green', c: 'yellow', d: 'blue',
  red: 'red', green: 'green', yellow: 'yellow', blue: 'blue',
}
const COLOUR_KEY_ID = /^colou?r[_-]?([abcd])$/i

/**
 * The standard colour a custom key stands for: its key is `color_a`..`color_d`,
 * or its name (the layout label, else the command's own name) is A-D or
 * Red / Green / Yellow / Blue, in any case. A = red, B = green, C = yellow,
 * D = blue. Only a custom key qualifies: a built-in role is never recoloured.
 */
export function colourKeyOf(button: RemoteLayoutButton, commandName?: string): ColourKey | null {
  if (!button.role.startsWith('custom:')) return null
  const id = COLOUR_KEY_ID.exec(button.role.slice('custom:'.length))
  if (id !== null) return COLOUR_BY_NAME[id[1]!.toLowerCase()] ?? null
  for (const name of [button.label, commandName]) {
    const hit = name === undefined ? undefined : COLOUR_BY_NAME[name.trim().toLowerCase()]
    if (hit !== undefined) return hit
  }
  return null
}
