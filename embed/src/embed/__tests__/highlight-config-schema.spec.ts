import { describe, it, expect } from 'vitest'
import { gridHighlightSchema } from '../embed-grid-config'

const base = {
  enabled: true,
  motion: true,
  audio: 'off',
  audioDb: -30,
  audioHoldSec: 5,
  detection: true,
  detectionHoldSec: 3,
}

describe('gridHighlightSchema carries the highlight actions (planning#861)', () => {
  it('keeps the per-trigger actions and the feedback settings (zod would strip unknown keys)', () => {
    const parsed = gridHighlightSchema.parse({
      ...base,
      motionActions: ['vibration'],
      audioActions: ['border', 'sound'],
      detectionActions: ['border', 'vibration', 'sound'],
      vibrationIntensity: 'heavy',
      soundTone: 'chime',
      soundVolume: 'high',
    })
    expect(parsed.motionActions).toEqual(['vibration'])
    expect(parsed.audioActions).toEqual(['border', 'sound'])
    expect(parsed.detectionActions).toEqual(['border', 'vibration', 'sound'])
    expect(parsed.vibrationIntensity).toBe('heavy')
    expect(parsed.soundTone).toBe('chime')
    expect(parsed.soundVolume).toBe('high')
  })

  it('still accepts a host that predates actions', () => {
    const parsed = gridHighlightSchema.parse(base)
    expect(parsed.motionActions).toBeUndefined()
  })
})
