/**
 * page-compose — the hub's page parts put into the rows of the model (planning#1422), so that the page's one sender, its
 * held values and its failures serve them like any other control. It runs once, before the page reads the model.
 */
import type { HeroControl, HeroModel, HeroRow, HeroText } from '@dominevo/types'

import { partKind } from './native-page.js'
import { statedControl, statedLight, statedLock, statedSavedPresets } from './page-parts.js'

/** A word of the app's catalogue. */
export type Word = (key: string) => string

export const WHITE_ID = 'color.white'
const LATCH_ID = 'lock.open'

function lightRows(model: HeroModel, text: (key: string) => HeroText): readonly HeroRow[] {
  const white = statedLight(model)?.white ?? null
  const rows = model.rows
    // The three whites and six hues of the row are part of what the page draws in full.
    .filter((row) => row.id !== 'color')
    // Zero is the power button's.
    .map((row): HeroRow => (row.id === 'brightness' ? { ...row, controls: row.controls.map((c) => (c.kind === 'slider' ? { ...c, min: Math.max(1, c.min) } : c)) } : row))
  if (white === null || model.gated.includes('page.light')) return rows
  const { kelvin, min, max, step, call, valueArg } = white
  const control: HeroControl = { kind: 'slider', id: WHITE_ID, label: text('v2.devicePage.light.white'), value: kelvin, min, max, step, unit: 'K', call, valueArg }
  return [...rows, { id: 'color', icon: 'sun', status: null, controls: [control] }]
}

function lockRows(model: HeroModel): readonly HeroRow[] {
  const latch = model.gated.includes('page.lock') ? null : (statedLock(model)?.latch ?? null)
  return model.rows.map((row) => {
    if (row.id !== 'lock') return row
    // The row has the latch only in some states; the part has it in all it may be used in.
    const others = row.controls.filter((c) => c.kind !== 'action' || c.action.id !== LATCH_ID)
    return { ...row, controls: latch === null ? others : [...others, { kind: 'action', action: latch }] }
  })
}

function controlRows(model: HeroModel): readonly HeroRow[] {
  const unit = statedControl(model)?.unit ?? null
  if (unit === null) return model.rows
  return model.rows.map((row) => ({ ...row, controls: row.controls.map((c) => (c.kind === 'slider' || c.kind === 'number' ? { ...c, unit } : c)) }))
}

function fanRows(model: HeroModel, text: (key: string) => HeroText): readonly HeroRow[] {
  const directions = { forward: text('v2.devicePage.fan.forward'), reverse: text('v2.devicePage.fan.reverse') }
  const rows = model.rows.map((row) => ({ ...row, controls: row.controls.map((c) => (c.kind === 'picker' && c.id === 'fan.direction' ? { ...c, optionLabels: directions } : c)) }))
  const saved = model.gated.includes('page.fan') ? [] : (statedSavedPresets(model) ?? [])
  if (saved.length === 0) return rows
  const controls = saved.map(({ id, name, call }): HeroControl => ({ kind: 'action', action: { id: `fan-saved.${id}`, label: { en: name, it: name }, icon: 'fan', call, emphasis: 'normal', confirm: null } }))
  return [...rows, { id: 'fan', icon: 'fan', status: null, controls }]
}

export function withPageParts(model: HeroModel, word: Word): HeroModel {
  const text = (key: string): HeroText => ({ en: word(key), it: word(key) })
  switch (partKind(model)) {
    case 'light':
      return { ...model, rows: [...lightRows(model, text)] }
    case 'lock':
      return { ...model, rows: [...lockRows(model)] }
    case 'control':
      return { ...model, rows: [...controlRows(model)] }
    case 'fan': {
      // The oscillation has its own switch, or one per axis.
      const other = model.sideTiles.left.filter((tile) => tile.label.en !== 'Oscillation')
      return { ...model, rows: [...fanRows(model, text)], sideTiles: { ...model.sideTiles, left: other } }
    }
    default:
      return model
  }
}
