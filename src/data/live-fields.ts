/**
 * live-fields — the pure half of the device live values: what a device
 * publishes (the aggregate's sections and the sensor caps' status slices),
 * narrowed into rows, and how a row is written on a chip.
 *
 * Shared by the viewer's picker hook (`use-device-live-fields`) and the embed's
 * readout chips, so a pinned value reads the same in both. The READ is
 * injected (`LiveQuery`): each side brings its own client.
 */
import {
  CAP_STATUS_CATALOG,
  capStatusDeviceFieldKey,
  isOsdSourceCap,
} from '../../shared/osd-source-fields.js'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

/** One device-scoped query: `deviceManager.getBindings({ deviceId })` is
 *  `query('deviceManager', 'getBindings', { deviceId })`. Resolves null when the
 *  procedure is absent or fails. */
export type LiveQuery = (router: string, method: string, input: { readonly deviceId: number }) => Promise<unknown>

/** One pickable/drawable live value. */
export interface DeviceLiveField {
  readonly sectionId: string
  readonly sectionTitle: string
  readonly key: string
  readonly label: string
  readonly value: string | number | boolean | null
  readonly unit?: string
  readonly precision?: number
}

function scalarOrNull(v: unknown): string | number | boolean | null {
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v
  return null
}

function parseField(section: Record<string, unknown>, raw: unknown): DeviceLiveField | null {
  if (!isRecord(raw)) return null
  const key = raw.key
  if (typeof key !== 'string' || key.length === 0) return null
  // A field with no scalar value is a widget, not a reading.
  const value = scalarOrNull(raw.value)
  if (value === null) return null
  const sectionId = typeof section.id === 'string' ? section.id : ''
  if (sectionId.length === 0) return null
  const field: {
    sectionId: string
    sectionTitle: string
    key: string
    label: string
    value: string | number | boolean | null
    unit?: string
    precision?: number
  } = {
    sectionId,
    sectionTitle: typeof section.title === 'string' ? section.title : sectionId,
    key,
    label: typeof raw.label === 'string' && raw.label.length > 0 ? raw.label : key,
    value,
  }
  if (typeof raw.unit === 'string' && raw.unit.length > 0) field.unit = raw.unit
  if (typeof raw.precision === 'number' && Number.isFinite(raw.precision)) {
    field.precision = raw.precision
  }
  return field
}

/** Flatten an aggregate payload into rows. Exported for the unit test — the
 *  narrowing is the part that can silently start returning nothing. */
export function parseLiveFields(raw: unknown): readonly DeviceLiveField[] {
  if (!isRecord(raw)) return []
  const sections = raw.sections
  if (!Array.isArray(sections)) return []
  const out: DeviceLiveField[] = []
  for (const s of sections) {
    if (!isRecord(s)) continue
    const fields = s.fields
    if (!Array.isArray(fields)) continue
    for (const f of fields) {
      const parsed = parseField(s, f)
      if (parsed !== null) out.push(parsed)
    }
  }
  return out
}

// ── Sensor cap statuses ──────────────────────────────────────────────────────

/** Section id for cap-status-derived rows. A stored readout addresses its field
 *  as `(sectionId: CAP_STATUS_SECTION_ID, fieldKey: <kebab cap name>)`, so the
 *  existing `OverlayReadoutSource` shape carries these without change. */
export const CAP_STATUS_SECTION_ID = 'cap-status'

/**
 * Legacy export — single-leaf caps only (`valueKey` = the one path). Full
 * catalogue (multi-path climate, weather, …) lives in `shared/osd-source-fields.ts`.
 */
export const CAP_STATUS_FIELDS: Readonly<
  Record<string, { readonly router: string; readonly valueKey: string; readonly label: string; readonly fallbackUnit?: string }>
> = Object.fromEntries(
  Object.entries(CAP_STATUS_CATALOG)
    .filter(([, entry]) => entry.leaves.length === 1)
    .map(([capName, entry]) => {
      const leaf = entry.leaves[0]
      const row: {
        router: string
        valueKey: string
        label: string
        fallbackUnit?: string
      } = { router: entry.router, valueKey: leaf.path, label: leaf.label }
      if (leaf.fallbackUnit !== undefined) row.fallbackUnit = leaf.fallbackUnit
      return [capName, row]
    }),
)

/** The cap names a `deviceManager.getBindings` payload declares. */
export function parseBindingCapNames(raw: unknown): readonly string[] {
  if (!isRecord(raw)) return []
  const entries = raw.entries
  if (!Array.isArray(entries)) return []
  const out: string[] = []
  for (const e of entries) {
    if (isRecord(e) && typeof e.capName === 'string' && e.capName.length > 0) out.push(e.capName)
  }
  return out
}

function capLeafToField(
  capName: string,
  path: string,
  legacyPath: string | undefined,
  label: string,
  fallbackUnit: string | undefined,
  raw: Record<string, unknown>,
): DeviceLiveField | null {
  // The new name first, the old one for a hub that has not been migrated.
  const value = scalarOrNull(raw[path] !== undefined || legacyPath === undefined ? raw[path] : raw[legacyPath])
  if (value === null) return null
  const field: {
    sectionId: string
    sectionTitle: string
    key: string
    label: string
    value: string | number | boolean | null
    unit?: string
    precision?: number
  } = {
    sectionId: CAP_STATUS_SECTION_ID,
    sectionTitle: 'Live',
    key: capStatusDeviceFieldKey(capName, path),
    label,
    value,
  }
  const unit = typeof raw.unit === 'string' && raw.unit.length > 0 ? raw.unit : fallbackUnit
  if (unit !== undefined) field.unit = unit
  if (typeof raw.precision === 'number' && Number.isFinite(raw.precision)) {
    field.precision = raw.precision
  }
  return field
}

/** Map one cap's `getStatus` payload onto zero or more pickable rows. */
export function capStatusToFields(capName: string, raw: unknown): readonly DeviceLiveField[] {
  const entry = CAP_STATUS_CATALOG[capName]
  if (entry === undefined || !isRecord(raw)) return []
  const out: DeviceLiveField[] = []
  for (const leaf of entry.leaves) {
    const row = capLeafToField(capName, leaf.path, leaf.legacyPath, leaf.label, leaf.fallbackUnit, raw)
    if (row !== null) out.push(row)
  }
  return out
}

/** First pickable row for a cap — backward-compatible helper for single-leaf caps. */
export function capStatusToField(capName: string, raw: unknown): DeviceLiveField | null {
  const rows = capStatusToFields(capName, raw)
  return rows.length > 0 ? rows[0] : null
}

/** Read the sensor-cap rows for one device: bindings first, then one
 *  `getStatus` per bound sensor cap. Errors degrade to fewer rows;
 *  `onEmpty` names a device that declared sensor caps and answered nothing. */
async function fetchCapStatusFields(
  query: LiveQuery,
  deviceId: number,
  onEmpty: ((caps: string) => void) | undefined,
): Promise<readonly DeviceLiveField[]> {
  const bindings = await query('deviceManager', 'getBindings', { deviceId })
  const sensorCaps = parseBindingCapNames(bindings).filter((c) => isOsdSourceCap(c))
  if (sensorCaps.length === 0) return []
  const rows = await Promise.all(
    sensorCaps.map(async (capName) => {
      const entry = CAP_STATUS_CATALOG[capName]
      if (entry === undefined) return [] as readonly DeviceLiveField[]
      const status = await query(entry.router, 'getStatus', { deviceId })
      return capStatusToFields(capName, status)
    }),
  )
  const out = rows.flat()
  if (out.length === 0) onEmpty?.(sensorCaps.join(','))
  return out
}

/** Both sources in parallel: the aggregate's config-UI live sections, and the
 *  sensor caps' status slices (absent for cameras, the whole catalogue for a
 *  thermometer). */
export async function fetchDeviceLiveFields(
  query: LiveQuery,
  deviceId: number,
  onEmpty?: (caps: string) => void,
): Promise<readonly DeviceLiveField[]> {
  const [aggregate, capFields] = await Promise.all([
    query('deviceManager', 'getDeviceLiveInfoAggregate', { deviceId }),
    fetchCapStatusFields(query, deviceId, onEmpty),
  ])
  return [...capFields, ...parseLiveFields(aggregate)]
}


/**
 * Format a live value for a chip.
 *
 * Booleans become the caller's on/off words rather than "true"/"false" — a
 * chip reading `Tamper true` over a camera picture is worse than no chip.
 */
export function formatLiveValue(
  value: string | number | boolean | null,
  opts: {
    readonly precision?: number
    readonly unit?: string
    readonly onLabel: string
    readonly offLabel: string
    /** Translates a state word (`open`, `locked`); absent = shown as stored. */
    readonly stateText?: (word: string) => string
  },
): string {
  if (value === null) return '—'
  if (typeof value === 'boolean') return value ? opts.onLabel : opts.offLabel
  const base =
    typeof value === 'number' && opts.precision !== undefined
      ? value.toFixed(opts.precision)
      : typeof value === 'string' && opts.stateText !== undefined
        ? opts.stateText(value)
        : String(value)
  return opts.unit ? `${base} ${opts.unit}` : base
}
