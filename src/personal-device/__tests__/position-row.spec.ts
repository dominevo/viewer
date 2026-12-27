/** The one position row: what it says for each answer of the phone, and what a tap does (planning#1317). */
import { describe, expect, it } from 'vitest'
import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { positionRow, type PositionRowView } from '../position-row.js'

const always: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const whileUsing = { ...always, background: false }
const never = { ...whileUsing, granted: false, canAskAgain: false }
const on = { location: true }
const off = { location: false }

function text(catalog: unknown, key: string): string {
  const found = key.split('.').reduce<unknown>((node, part) => (typeof node === 'object' && node !== null ? Reflect.get(node, part) : undefined), catalog)
  return typeof found === 'string' ? found : ''
}
const said = (view: PositionRowView | null): readonly [string, string | undefined] => [text(en, view?.valueKey ?? ''), view?.action]

describe('positionRow', () => {
  it('says what the phone allows and opens its settings', () => {
    expect(said(positionRow(on, always))).toEqual(['Always', 'open-settings'])
    expect(said(positionRow(on, whileUsing))).toEqual(['Only with the app open', 'open-settings'])
    expect(said(positionRow(on, never))).toEqual(['Never', 'open-settings'])
    expect(said(positionRow(on, { ...always, servicesEnabled: false }))).toEqual(['Location off', 'open-settings'])
  })
  it('asks when the phone was never asked', () => {
    expect(said(positionRow(on, { ...never, asked: false, canAskAgain: true }))).toEqual(['Not asked yet', 'request'])
  })
  it('an approximate position keeps what the phone allows and explains the rest', () => {
    const view = positionRow(on, { ...always, approximate: true })
    expect(said(view)[0]).toBe('Always')
    expect(view?.noteKey).toBe('v2.personalDevice.perm.approximateBody')
  })
  it('a stored off that the phone allows says so and offers to turn it on', () => {
    for (const snapshot of [always, whileUsing, { ...always, approximate: true }]) expect(said(positionRow(off, snapshot))).toEqual(['Not sent', 'turn-on'])
  })
  it('a stored off the phone does not allow either says what the phone says', () => {
    expect(said(positionRow(off, never))).toEqual(['Never', 'open-settings'])
  })
  it('is not drawn where the phone has no position', () => {
    expect(positionRow(on, null)).toBeNull()
  })
  it('every text exists in both languages', () => {
    for (const settings of [on, off]) {
      for (const snapshot of [always, whileUsing, never, { ...never, asked: false, canAskAgain: true }, { ...always, servicesEnabled: false }, { ...always, approximate: true }]) {
        const view = positionRow(settings, snapshot)
        for (const catalog of [en, it_]) {
          expect(text(catalog, view?.valueKey ?? '')).not.toBe('')
          expect(text(catalog, view?.noteKey ?? '')).not.toBe('')
        }
      }
    }
  })
})
