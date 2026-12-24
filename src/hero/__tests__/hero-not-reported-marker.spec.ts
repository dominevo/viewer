/**
 * planning#1383 — a hero caption that is the hub's "not reported" marker is not
 * drawn, and the marker is the one `@dominevo/types` exports: the viewer keeps
 * no text of its own to compare against.
 */
import { describe, expect, it, vi } from 'vitest'
import type { HeroAction, HeroControl, HeroRowModel, HeroText } from '@dominevo/types'
import { NOT_REPORTED } from '@dominevo/types/client'
import { controlView, rowView, statusLineText } from '../hero-view.js'

/** A text only this spec's stand-in predicate calls "not reported": no copy of the marker can recognise it. */
const HUB_MARKER: HeroText = { en: 'hub-marker', it: 'hub-marker' }

vi.mock('@dominevo/types/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dominevo/types/client')>()
  return {
    ...actual,
    isNotReported: (text: HeroText): boolean => text.en === 'hub-marker' || actual.isNotReported(text),
  }
})

const action = (id: string, label: string): HeroAction => ({
  id,
  label: { en: label, it: label },
  icon: 'power',
  call: { cap: 'switch', method: id, args: {} },
  emphasis: 'normal',
  confirm: null,
})

const toggle = (on: boolean | null): HeroControl => ({
  kind: 'toggle',
  id: 'own-power',
  label: { en: 'Power', it: 'Accensione' },
  on,
  turnOn: action('turnOn', 'Turn on'),
  turnOff: action('turnOff', 'Turn off'),
})

const rowModel = (over: Partial<HeroRowModel>): HeroRowModel => ({
  deviceId: 7,
  name: 'Kitchen',
  type: 'switch',
  state: 'unknown',
  look: { icon: 'power', tone: 'muted' },
  scene: { id: 'generic' },
  statusLine: [],
  primary: null,
  trailing: null,
  ...over,
} as HeroRowModel)

describe('the hero caption and the not-reported marker', () => {
  it('the marker as the types export it draws no caption and no fact', () => {
    const view = rowView(rowModel({ statusLine: [NOT_REPORTED], trailing: { id: 'battery', text: NOT_REPORTED, icon: null, tone: 'muted' } }), 'it')
    expect(view.status).toBe('')
    expect(view.trailing).toBeNull()
  })

  it('what counts as the marker is decided by the types predicate, not by a text held here', () => {
    const view = rowView(rowModel({ statusLine: [HUB_MARKER, { en: 'Open', it: 'Aperto' }], trailing: { id: 'battery', text: HUB_MARKER, icon: null, tone: 'muted' } }), 'en')
    expect(view.status).toBe('Open')
    expect(view.trailing).toBeNull()
  })

  it('a caption that says something real stays', () => {
    expect(statusLineText([{ en: 'Open', it: 'Aperto' }, NOT_REPORTED, { en: '21 °C', it: '21 °C' }], 'it')).toBe('Aperto · 21 °C')
    const view = rowView(rowModel({ statusLine: [{ en: '0 %', it: '0 %' }], trailing: { id: 'battery', text: { en: '-', it: '-' }, icon: null, tone: 'muted' } }), 'en')
    expect(view.status).toBe('0 %')
    expect(view.trailing?.text).toBe('-')
  })

  it('an unknown state is neither off nor zero: no caption, a control that is not "off"', () => {
    const view = rowView(rowModel({ statusLine: [NOT_REPORTED], primary: toggle(null) }), 'en')
    expect(view.status).toBe('')
    expect(view.control).toMatchObject({ kind: 'power', look: 'unknown' })
    expect(controlView(toggle(false))).toMatchObject({ kind: 'power', look: 'off' })
  })
})
