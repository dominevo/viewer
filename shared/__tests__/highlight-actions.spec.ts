import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HIGHLIGHT_ACTIONS,
  HIGHLIGHT_FEEDBACK_COOLDOWN_MS,
  createFeedbackCooldown,
  normalizeActions,
  toggleAction,
  type HighlightAction,
} from '../highlight-actions.js'
import { planFeedback, type ActiveTriggers, type TriggerActions } from '../highlight-feedback.js'
import { withHighlightDefaults } from '../../src/store/grid-store.js'

describe('migrating a trigger stored before actions existed (planning#861)', () => {
  it('reads an absent / empty / junk list as the border only', () => {
    expect(normalizeActions(undefined)).toEqual(['border'])
    expect(normalizeActions([])).toEqual(['border'])
    expect(normalizeActions(['nope', 3])).toEqual(['border'])
  })

  it('an old enabled trigger comes back as [border] and keeps every other stored field', () => {
    const old = { motion: true, audio: 'level' as const, audioDb: -20, detection: true, detectionClasses: ['person'] }
    const migrated = withHighlightDefaults(old)
    expect(migrated.motionActions).toEqual(['border'])
    expect(migrated.audioActions).toEqual(['border'])
    expect(migrated.detectionActions).toEqual(['border'])
    // the marker fields survived the migration
    expect(migrated.audioDb).toBe(-20)
    expect(migrated.detectionClasses).toEqual(['person'])
    expect(migrated.motion).toBe(true)
  })

  it('keeps what a new document stored, in canonical order, without duplicates', () => {
    const doc = withHighlightDefaults({ motionActions: ['sound', 'border', 'sound'] })
    expect(doc.motionActions).toEqual(['border', 'sound'])
  })
})

describe('the last action cannot be removed', () => {
  it('refuses to untick the only action', () => {
    expect(toggleAction(['border'], 'border')).toEqual(['border'])
    expect(toggleAction(['vibration'], 'vibration')).toEqual(['vibration'])
  })

  it('ticks and unticks while more than one is on', () => {
    let a: readonly HighlightAction[] = DEFAULT_HIGHLIGHT_ACTIONS
    a = toggleAction(a, 'sound')
    expect(a).toEqual(['border', 'sound'])
    a = toggleAction(a, 'border')
    expect(a).toEqual(['sound'])
    expect(toggleAction(a, 'sound')).toEqual(['sound'])
  })
})

describe('the vibration / sound cooldown is per camera and per action', () => {
  it('suppresses a second vibration inside 30 s, not for another camera', () => {
    const cd = createFeedbackCooldown()
    expect(cd.tryFire(1, 'vibration', 0)).toBe(true)
    expect(cd.tryFire(1, 'vibration', HIGHLIGHT_FEEDBACK_COOLDOWN_MS - 1)).toBe(false)
    expect(cd.tryFire(2, 'vibration', 1_000)).toBe(true)
    expect(cd.tryFire(1, 'vibration', HIGHLIGHT_FEEDBACK_COOLDOWN_MS)).toBe(true)
  })

  it('keeps vibration and sound on separate windows', () => {
    const cd = createFeedbackCooldown()
    expect(cd.tryFire(1, 'vibration', 0)).toBe(true)
    expect(cd.tryFire(1, 'sound', 10)).toBe(true)
    expect(cd.tryFire(1, 'sound', 20)).toBe(false)
  })
})

describe('planFeedback — fire on the rising edge, through the cooldown', () => {
  const idle: ActiveTriggers = { motion: false, audio: false, detection: false }
  const motionOn: ActiveTriggers = { ...idle, motion: true }
  const actions: TriggerActions = {
    motion: ['border', 'vibration', 'sound'],
    audio: ['border'],
    detection: ['border'],
  }

  it('fires vibration and sound on the edge, not while the trigger stays lit', () => {
    const cd = createFeedbackCooldown()
    expect(planFeedback(idle, motionOn, actions, 1, cd, 0)).toEqual({ vibrate: true, sound: true })
    expect(planFeedback(motionOn, motionOn, actions, 1, cd, 500)).toEqual({ vibrate: false, sound: false })
  })

  it('a second edge inside 30 s is silent for that camera but not for another', () => {
    const cd = createFeedbackCooldown()
    planFeedback(idle, motionOn, actions, 1, cd, 0)
    expect(planFeedback(idle, motionOn, actions, 1, cd, 5_000)).toEqual({ vibrate: false, sound: false })
    expect(planFeedback(idle, motionOn, actions, 2, cd, 5_000)).toEqual({ vibrate: true, sound: true })
    expect(planFeedback(idle, motionOn, actions, 1, cd, 31_000)).toEqual({ vibrate: true, sound: true })
  })

  it('a border-only trigger never spends the cooldown', () => {
    const cd = createFeedbackCooldown()
    const audioOn: ActiveTriggers = { ...idle, audio: true }
    expect(planFeedback(idle, audioOn, actions, 1, cd, 0)).toEqual({ vibrate: false, sound: false })
    expect(planFeedback(idle, motionOn, actions, 1, cd, 1)).toEqual({ vibrate: true, sound: true })
  })
})
