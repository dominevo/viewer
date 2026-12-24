/**
 * What the edit row says of a device the hub has no drawable design for: the hero row model view mode draws for it
 * (`AccessoryRow`), read as a tile and a line of words. View mode says on and off through the power control; the edit
 * row has no control, so it says them in words.
 */
import type { HeroRowModel } from '@dominevo/types'
import { isNotReported } from '@dominevo/types/client'

import type { RowView, StatePart } from '../../../device-levels/row-types.js'
import { rowLit } from '../../../hero/device-tone.js'
import { heroText, rowView, type HeroLocale } from '../../../hero/hero-view.js'

export interface FallbackWords {
  readonly on: string
  readonly off: string
  readonly offline: string
  readonly unknown: string
}

export type FallbackView = Pick<RowView, 'iconKey' | 'tone' | 'lit' | 'value' | 'state'>

/** What the device is doing: the hub's own words first, then its power control. `null` = the hub does not know. */
function headOf(model: HeroRowModel, locale: HeroLocale, words: FallbackWords): string | null {
  if (model.state === 'offline') return words.offline
  const head = model.statusLine[0]
  if (head !== undefined && !isNotReported(head) && heroText(head, locale).trim() !== '') return heroText(head, locale).trim()
  if (model.primary?.kind === 'toggle' && model.primary.on !== null) return model.primary.on ? words.on : words.off
  return null
}

export function fallbackView(model: HeroRowModel, locale: HeroLocale, words: FallbackWords): FallbackView {
  const { icon, tone, muted } = rowView(model, locale)
  const facts = model.state === 'offline' ? [] : model.statusLine.slice(1).filter((fact) => !isNotReported(fact))
  const said = [headOf(model, locale, words) ?? words.unknown, ...facts.map((fact) => heroText(fact, locale).trim())]
  return {
    iconKey: icon,
    tone: muted ? 'muted' : tone,
    lit: rowLit(model.state),
    value: null,
    // The state is never dropped; a fact goes first, the last one before the others.
    state: said.filter((text) => text !== '').map((text, index): StatePart => ({ text, priority: index, kind: 'text' })),
  }
}
