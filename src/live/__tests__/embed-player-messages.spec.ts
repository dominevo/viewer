import { describe, it, expect } from 'vitest'
import { coercePlayerHostMessage, parsePlayerVibrate } from '../embed-player-messages.js'

describe('highlightVibrate (planning#861): the single-camera host handles it', () => {
  it('coerces a known intensity', () => {
    expect(coercePlayerHostMessage({ type: 'highlightVibrate', intensity: 'heavy' })).toEqual({
      type: 'highlightVibrate',
      intensity: 'heavy',
    })
  })
  it('refuses an unknown intensity', () => {
    expect(coercePlayerHostMessage({ type: 'highlightVibrate', intensity: 'x' })).toBeNull()
  })
  it('parses the native string form', () => {
    expect(parsePlayerVibrate(JSON.stringify({ type: 'highlightVibrate', intensity: 'light' }))).toBe('light')
  })
  it('ignores other and broken strings', () => {
    expect(parsePlayerVibrate(JSON.stringify({ type: 'state', state: 'playing' }))).toBeNull()
    expect(parsePlayerVibrate('{"type":"highlightVibrate",')).toBeNull()
    expect(parsePlayerVibrate(JSON.stringify({ type: 'highlightVibrate', intensity: 'x' }))).toBeNull()
  })
})

describe('coercePlayerHostMessage', () => {
  it('parses a player state message object', () => {
    expect(coercePlayerHostMessage({ type: 'state', state: 'playing' })).toEqual({ type: 'state', state: 'playing' })
    expect(coercePlayerHostMessage({ type: 'state', state: 'connecting' })).toEqual({ type: 'state', state: 'connecting' })
  })
  it('keeps the word for why a talk failed, and only one that it knows', () => {
    const said = (reason: unknown): unknown => coercePlayerHostMessage({ type: 'micState', state: 'error', reason })
    expect(said('talk-busy')).toEqual({ type: 'micState', state: 'error', reason: 'talk-busy' })
    for (const reason of ['words of the hub', 7]) expect(said(reason)).toEqual({ type: 'micState', state: 'error' })
  })

  it('parses a micState message object', () => {
    expect(coercePlayerHostMessage({ type: 'micState', state: 'talking' })).toEqual({ type: 'micState', state: 'talking' })
  })
  it('returns null for junk / unknown', () => {
    expect(coercePlayerHostMessage({ type: 'state', state: 'bogus' })).toBeNull()
    expect(coercePlayerHostMessage({ type: 'nope' })).toBeNull()
    expect(coercePlayerHostMessage(null)).toBeNull()
  })
})
