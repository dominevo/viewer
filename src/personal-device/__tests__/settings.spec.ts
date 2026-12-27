/** What a stored document says about the position, whichever version of the app wrote it (planning#1317). */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, needsPositionAnswer, parseSettings } from '../settings.js'

const reporting = { enabled: true, deviceId: 7, setupDone: true }

describe('the position in a stored document', () => {
  it('an untouched default sends it; nobody is asked', () => {
    for (const raw of [reporting, { ...reporting, location: true }]) {
      expect(parseSettings(raw)).toMatchObject({ location: true })
      expect(needsPositionAnswer(parseSettings(raw))).toBe(false)
    }
  })

  it('a stored off stays off and is asked about once', () => {
    const off = parseSettings({ ...reporting, location: false })
    expect(off).toMatchObject({ location: false, locationAsked: false })
    expect(needsPositionAnswer(off)).toBe(true)
    const notNow = parseSettings({ ...reporting, location: false, locationAsked: true })
    expect(notNow.location).toBe(false)
    expect(needsPositionAnswer(notNow)).toBe(false)
  })

  it('a value that makes no sense is not consent', () => {
    for (const location of [null, 'false', 0]) expect(parseSettings({ ...reporting, location }).location).toBe(false)
  })

  it('the old "Position with the app closed" is not read any more', () => {
    for (const backgroundLocation of [true, false, null]) {
      expect(parseSettings({ ...reporting, backgroundLocation })).toEqual(parseSettings(reporting))
    }
  })

  it('only a registered device that is reporting is asked', () => {
    expect(needsPositionAnswer({ ...DEFAULT_SETTINGS, location: false, deviceId: 7 })).toBe(false)
    expect(needsPositionAnswer({ ...DEFAULT_SETTINGS, location: false, enabled: true })).toBe(false)
  })
})
