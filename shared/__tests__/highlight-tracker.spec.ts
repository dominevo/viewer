import { describe, it, expect } from 'vitest'
import { createFeedbackCooldown } from '../highlight-actions'
import {
  createFeedbackTracker,
  pickBorderTrigger,
  type ActiveTriggers,
  type TriggerActions,
} from '../highlight-feedback'

const off: ActiveTriggers = { motion: false, audio: false, detection: false }
const motionOn: ActiveTriggers = { ...off, motion: true }
const all: TriggerActions = {
  motion: ['border', 'vibration', 'sound'],
  audio: ['border', 'vibration', 'sound'],
  detection: ['border', 'vibration', 'sound'],
}

describe('createFeedbackTracker: a state at mount is not an edge', () => {
  it('does not fire for a trigger already lit at the first observation', () => {
    const t = createFeedbackTracker(createFeedbackCooldown())
    expect(t.observe(1, motionOn, all, 0)).toEqual({ vibrate: false, sound: false })
    // staying lit is still no edge
    expect(t.observe(1, motionOn, all, 1_000)).toEqual({ vibrate: false, sound: false })
  })

  it('fires on a later rising edge', () => {
    const t = createFeedbackTracker(createFeedbackCooldown())
    t.observe(1, off, all, 0)
    expect(t.observe(1, motionOn, all, 1_000)).toEqual({ vibrate: true, sound: true })
  })

  it('reseeds without firing when the tile swaps to another camera in place', () => {
    const t = createFeedbackTracker(createFeedbackCooldown())
    t.observe(1, off, all, 0)
    expect(t.observe(2, motionOn, all, 1_000)).toEqual({ vibrate: false, sound: false })
    // and the new camera then has its own working edge
    t.observe(2, off, all, 2_000)
    expect(t.observe(2, motionOn, all, 3_000).vibrate).toBe(true)
  })

  it('respects the per-camera cooldown on the next edge', () => {
    const t = createFeedbackTracker(createFeedbackCooldown())
    t.observe(1, off, all, 0)
    expect(t.observe(1, motionOn, all, 1_000).vibrate).toBe(true)
    t.observe(1, off, all, 2_000)
    expect(t.observe(1, motionOn, all, 3_000).vibrate).toBe(false)
  })
})

describe('pickBorderTrigger: only a trigger that reacts with the border paints it', () => {
  const lit: ActiveTriggers = { motion: true, audio: true, detection: true }

  it('prefers detection > audio > motion', () => {
    expect(pickBorderTrigger(lit, all)).toBe('detection')
    expect(pickBorderTrigger({ ...lit, detection: false }, all)).toBe('audio')
    expect(pickBorderTrigger({ ...lit, detection: false, audio: false }, all)).toBe('motion')
  })

  it('skips a lit trigger without the border and falls to a lower one that has it', () => {
    const actions: TriggerActions = { ...all, detection: ['vibration'] }
    expect(pickBorderTrigger(lit, actions)).toBe('audio')
  })

  it('is null when nothing lit reacts with the border', () => {
    const actions: TriggerActions = { motion: ['sound'], audio: ['sound'], detection: ['vibration'] }
    expect(pickBorderTrigger(lit, actions)).toBeNull()
    expect(pickBorderTrigger(off, all)).toBeNull()
  })
})
