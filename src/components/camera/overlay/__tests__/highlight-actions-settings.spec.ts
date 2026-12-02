import { describe, it, expect } from 'vitest'
import { GRID_HIGHLIGHT_DEFAULTS } from '../../../../store/grid-store.js'
import { parseCameraPrefs } from '../../../../store/camera-prefs-store.js'
import { buildHighlightEmbedConfig } from '../../../../grid-embed/embed-config.js'
import { triggerDrawsBorder } from '../highlight-border.js'

describe('triggerDrawsBorder', () => {
  const h = {
    ...GRID_HIGHLIGHT_DEFAULTS,
    motionActions: ['vibration' as const],
    audioActions: ['border' as const, 'sound' as const],
  }

  it('is true only for a trigger whose actions include the border', () => {
    expect(triggerDrawsBorder(h, 'motion')).toBe(false)
    expect(triggerDrawsBorder(h, 'audio')).toBe(true)
  })

  it('treats empty actions (junk or nothing stored) as the border', () => {
    expect(triggerDrawsBorder({ ...h, detectionActions: [] }, 'detection')).toBe(true)
  })
})

describe('parseCameraPrefs: the highlight actions survive storage', () => {
  const stored = (highlight: Record<string, unknown>): string =>
    JSON.stringify({ byId: { 5: { highlight } }, order: [] })

  it('keeps stored actions and feedback settings', () => {
    const prefs = parseCameraPrefs(
      stored({
        motion: true,
        motionActions: ['vibration', 'sound'],
        detectionActions: ['border'],
        vibrationIntensity: 'heavy',
        soundTone: 'chime',
        soundVolume: 'low',
      }),
    )
    const h = prefs.byId[5]?.highlight
    expect(h?.motionActions).toEqual(['vibration', 'sound'])
    expect(h?.detectionActions).toEqual(['border'])
    expect(h?.vibrationIntensity).toBe('heavy')
    expect(h?.soundTone).toBe('chime')
    expect(h?.soundVolume).toBe('low')
  })

  it('migrates a document without actions to the border, with default feedback', () => {
    const h = parseCameraPrefs(stored({ motion: true })).byId[5]?.highlight
    expect(h?.motionActions).toEqual(['border'])
    expect(h?.audioActions).toEqual(['border'])
    expect(h?.vibrationIntensity).toBe(GRID_HIGHLIGHT_DEFAULTS.vibrationIntensity)
  })

  it('refuses junk values', () => {
    const h = parseCameraPrefs(stored({ motionActions: ['nope'], vibrationIntensity: 'x' })).byId[5]?.highlight
    expect(h?.motionActions).toEqual(['border'])
    expect(h?.vibrationIntensity).toBe(GRID_HIGHLIGHT_DEFAULTS.vibrationIntensity)
  })
})

describe('buildHighlightEmbedConfig carries the actions to the page', () => {
  it('forwards actions and feedback settings', () => {
    const cfg = buildHighlightEmbedConfig(
      { ...GRID_HIGHLIGHT_DEFAULTS, motion: true, motionActions: ['sound'], soundTone: 'alert' },
      { motionColor: 'a', audioColor: 'b', detectionColor: 'c', thickness: 2 },
      { audioHoldSec: 5, detectionHoldSec: 3, motionHoldSec: 2 },
    )
    expect(cfg.motionActions).toEqual(['sound'])
    expect(cfg.soundTone).toBe('alert')
  })
})
