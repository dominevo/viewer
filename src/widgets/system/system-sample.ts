/**
 * What the preview of a system widget shows (planning#1667): the shape `SystemWidgetView` draws, filled with example
 * numbers. The words are the widget's own (`native.widget.system.*`). Pure, no React.
 */
import type { IconKey } from '@dominevo/types'
import { SYSTEM_ICONS, type SystemFamily, type SystemView } from './system-widget.js'

export type Translate = (key: string, options?: Readonly<Record<string, string | number>>) => string

export type SampleTone = 'text' | 'muted' | 'success' | 'warning' | 'danger'

export interface SampleRow {
  readonly name: string
  readonly value: string
  readonly tone: SampleTone
  /** How full the row's bar is, 0 to 1; a row without one has none. */
  readonly bar?: number
}

export interface SampleTile {
  readonly icon: IconKey
  readonly label: string
  readonly value: string
  readonly tone: SampleTone
}

export type SampleBlock =
  | { readonly kind: 'rows'; readonly columns: 1 | 2; readonly rows: readonly SampleRow[] }
  | { readonly kind: 'section'; readonly icon: IconKey; readonly title: string; readonly total: string; readonly tone: SampleTone }
  | { readonly kind: 'tiles'; readonly labelled: boolean; readonly tiles: readonly SampleTile[] }
  | { readonly kind: 'headline'; readonly value: string; readonly tone: SampleTone; readonly caption: string }
  | { readonly kind: 'bar'; readonly fraction: number; readonly tone: SampleTone; readonly caption: string }

export interface HomeSample {
  readonly icon: IconKey
  /** The colour of the icon in the title: a device list has its own, the others are grey. */
  readonly iconTone: SampleTone
  readonly title: string
  readonly total?: string
  /** Small grey text where the total would be: how many are on. */
  readonly note?: string
  readonly tone: SampleTone
  readonly blocks: readonly SampleBlock[]
}

export interface AccessorySample {
  readonly icon: IconKey
  /** The circle and the corner. */
  readonly short: string
  readonly tone: SampleTone
  /** The rectangle, the first line in bold; the inline line is the first two in one. */
  readonly lines: readonly string[]
}

const W = 'native.widget.system'
const NAMES = ['frontDoor', 'garden', 'garage', 'kitchen', 'bedroom', 'gate', 'hallway'] as const
const CHARGES = [4, 8, 9, 12, 15, 18, 19]
const DAYS = [9, 6, 5, 3, 2, 1, 1]
const KEPT = [14, 14, 13, 14, 12, 14, 14]
const STORAGE = 0.91

const nameOf = (t: Translate, index: number): string => t(`v2.widgets.system.sample.${NAMES[index] ?? NAMES[0]}`)
const daysOf = (t: Translate, count: number): string => t(`${W}.days`, { count })

/** Red is for the hub's word `critical` only; none of the examples is. */
function deviceRows(view: SystemView, t: Translate, count: number): readonly SampleRow[] {
  return NAMES.slice(0, count).map((_, index): SampleRow => {
    const name = nameOf(t, index)
    if (view === 'offline') return { name, value: daysOf(t, DAYS[index] ?? 1), tone: 'danger' }
    if (view === 'consumables') return { name, value: index < 2 ? t(`${W}.word.replace`) : `${String(CHARGES[index] ?? 0)}%`, tone: 'warning' }
    return { name, value: `${String(CHARGES[index] ?? 0)}%`, tone: 'warning' }
  })
}

function summaryTiles(t: Translate): readonly SampleTile[] {
  return [
    { icon: 'battery-low', label: t(`${W}.batteries`), value: '7', tone: 'warning' },
    { icon: 'droplet', label: t(`${W}.consumables`), value: '3', tone: 'warning' },
    { icon: 'wifi-off', label: t(`${W}.offline`), value: '2', tone: 'danger' },
    { icon: 'server-off', label: t(`${W}.nodesDown`), value: '1', tone: 'danger' },
    { icon: 'download', label: t(`${W}.updates`), value: '0', tone: 'success' },
    { icon: 'hard-drive', label: t(`${W}.storage`), value: '91%', tone: 'warning' },
  ]
}

function clusterRows(t: Translate): readonly SampleRow[] {
  return [
    { name: t('v2.widgets.system.sample.node', { index: 1 }), value: `${t(`${W}.cpu`)} 24%`, tone: 'success', bar: 0.24 },
    { name: t('v2.widgets.system.sample.node', { index: 2 }), value: `${t(`${W}.cpu`)} 61%`, tone: 'success', bar: 0.61 },
    { name: t('v2.widgets.system.sample.node', { index: 3 }), value: `${t(`${W}.cpu`)} 38%`, tone: 'success', bar: 0.38 },
    { name: nameOf(t, 2), value: t(`${W}.off`), tone: 'danger' },
  ]
}

function cameraRows(t: Translate): readonly SampleRow[] {
  return NAMES.map((_, index): SampleRow => (index === 2 ? { name: nameOf(t, index), value: t(`${W}.stopped`), tone: 'danger' } : { name: nameOf(t, index), value: daysOf(t, KEPT[index] ?? 14), tone: 'muted' }))
}

function homeBlocks(view: SystemView, family: SystemFamily, t: Translate): readonly SampleBlock[] {
  const room: SampleBlock = { kind: 'bar', fraction: STORAGE, tone: 'warning', caption: t(`${W}.leftLine`, { size: '180 GB' }) }
  switch (view) {
    case 'attention':
      return (['batteries', 'consumables', 'offline'] as const).flatMap((kind): readonly SampleBlock[] => [
        { kind: 'section', icon: SYSTEM_ICONS[kind], title: t(`${W}.${kind}`), total: '4', tone: kind === 'offline' ? 'danger' : 'warning' },
        { kind: 'rows', columns: 2, rows: deviceRows(kind, t, 4) },
      ])
    case 'summary':
      return [{ kind: 'tiles', labelled: family !== 'small', tiles: summaryTiles(t) }]
    case 'cluster':
      return family === 'small'
        ? [{ kind: 'headline', value: '3/4', tone: 'danger', caption: t(`${W}.nodesOn`) }]
        : [{ kind: 'rows', columns: 1, rows: clusterRows(t) }]
    case 'recordings':
      return family === 'small'
        ? [{ kind: 'headline', value: '6/7', tone: 'warning', caption: t(`${W}.camerasRecord`) }, room]
        : [{ kind: 'rows', columns: family === 'medium' ? 2 : 1, rows: cameraRows(t) }, room]
    default:
      return [{ kind: 'rows', columns: 1, rows: deviceRows(view, t, NAMES.length) }]
  }
}

const TOTALS: Readonly<Partial<Record<SystemView, { readonly total: string; readonly tone: SampleTone }>>> = {
  batteries: { total: '7', tone: 'warning' },
  consumables: { total: '7', tone: 'warning' },
  offline: { total: '7', tone: 'danger' },
  cluster: { total: '3/4', tone: 'danger' },
  recordings: { total: '6/7', tone: 'warning' },
  storage: { total: '91%', tone: 'warning' },
}

/** A Home Screen format. */
export function homeSample(view: SystemView, family: SystemFamily, t: Translate): HomeSample {
  const total = TOTALS[view]
  const devices = view === 'batteries' || view === 'consumables' || view === 'offline'
  return {
    icon: SYSTEM_ICONS[view],
    iconTone: devices ? (total?.tone ?? 'muted') : 'muted',
    title: t(`${W}.${view}`),
    tone: total?.tone ?? 'text',
    ...(devices && total !== undefined ? { total: total.total } : {}),
    ...(family !== 'small' && view === 'cluster' ? { note: t(`${W}.nodesOnOf`, { count: 3, total: 4 }) } : {}),
    ...(family !== 'small' && view === 'recordings' ? { note: t(`${W}.camerasRecordOf`, { count: 6, total: 7 }) } : {}),
    blocks: homeBlocks(view, family, t),
  }
}

/** A Lock Screen or watch format. */
export function accessorySample(view: SystemView, t: Translate): AccessorySample {
  const icon = SYSTEM_ICONS[view]
  const title = t(`${W}.${view}`)
  const tone = TOTALS[view]?.tone ?? 'text'
  switch (view) {
    case 'cluster':
      return { icon: 'server', short: '3/4', tone, lines: [`${title} 3/4`, `${nameOf(t, 2)} ${t(`${W}.off`)}`] }
    case 'recordings':
      return { icon, short: '6/7', tone, lines: [t(`${W}.camerasRecordOf`, { count: 6, total: 7 }), `${nameOf(t, 2)} ${t(`${W}.stopped`)}`] }
    case 'summary':
      return { icon, short: '', tone, lines: [title, t(`${W}.line.nodesDownOne`), t(`${W}.line.batteriesMany`, { count: 7 })] }
    case 'storage':
      return { icon, short: '91%', tone, lines: [title] }
    default:
      return { icon, short: '7', tone, lines: [`${title} 7`, ...deviceRows(view, t, 2).map((row) => `${row.name} ${row.value}`)] }
  }
}
