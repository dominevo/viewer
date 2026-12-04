import { describe, expect, it } from 'vitest'

import { Calendar, Gauge, Lightbulb, Move, Settings, Video } from '../../lib/icons.js'
import { fitBarActions, type BarFitInput } from '../bar-fit.js'
import type { ShellActionDecl } from '../shell-frame-types.js'

const act = (id: string, priority: number, caption?: string): ShellActionDecl => ({
  id,
  icon: Gauge,
  label: id,
  priority,
  onPress: () => undefined,
  ...(caption === undefined ? {} : { caption }),
})

const LEFT = [
  { ...act('date', 0, '12'), icon: Calendar },
  { ...act('camera', 0), icon: Video },
]
const RIGHT = [
  { ...act('linked', 1), icon: Lightbulb },
  { ...act('ptz', 3), icon: Move },
  { ...act('settings', 2), icon: Settings },
  act('quality', 4),
]
// 390 pt window, 12 pt side paddings; the battery and link badges (the stream badge only shows without them).
const PHONE: Omit<BarFitInput, 'actions'> = {
  available: 390 - 24,
  left: LEFT,
  rightWidth: 2 * 18 + 8,
}

describe('fitBarActions', () => {
  it('keeps everything inline when it fits', () => {
    const fit = fitBarActions({ ...PHONE, actions: RIGHT, rightWidth: 0 })
    expect(fit.overflow).toEqual([])
    expect(fit.used).toBeLessThanOrEqual(PHONE.available)
  })

  it('the worst case at 390 pt fits on one line', () => {
    const fit = fitBarActions({ ...PHONE, actions: RIGHT })
    expect(fit.overflow).toEqual([])
    expect(fit.used).toBeLessThanOrEqual(PHONE.available)
  })

  it('a tier caption that does not fit is the caller\'s to drop: with it the line overflows', () => {
    const captioned = RIGHT.map((a) => (a.id === 'quality' ? { ...a, caption: 'Medium' } : a))
    const fit = fitBarActions({ ...PHONE, actions: captioned })
    expect(fit.overflow.length).toBeGreaterThan(0)
    expect(fit.used).toBeLessThanOrEqual(PHONE.available)
  })

  it('on a 340 pt line the lowest priorities go behind the menu, in declared order', () => {
    const fit = fitBarActions({ ...PHONE, available: 340 - 24, actions: RIGHT })
    expect(fit.overflow.map((a) => a.id)).toEqual(['linked', 'ptz', 'settings'])
    expect(fit.inline.map((a) => a.id)).toEqual(['quality'])
    expect(fit.used).toBeLessThanOrEqual(340 - 24)
  })

  it('a narrower line moves more, never fewer', () => {
    const wide = fitBarActions({ ...PHONE, actions: RIGHT })
    const narrow = fitBarActions({ ...PHONE, available: 320, actions: RIGHT })
    expect(narrow.overflow.length).toBeGreaterThanOrEqual(wide.overflow.length)
    expect(narrow.used).toBeLessThanOrEqual(320)
  })
})
