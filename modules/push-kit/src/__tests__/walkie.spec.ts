import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  WALKIE_ATTACH_MS,
  WALKIE_END_REASONS,
  WALKIE_FRAME_BYTES,
  WALKIE_FRAME_MS,
  WALKIE_IDLE_MS,
  WALKIE_MAX_MS,
  WALKIE_PLANE_PREFIX,
  WALKIE_REFUSALS,
  WALKIE_REPLAY_MAX_FRAMES,
  WALKIE_SKIP_REASONS,
  WALKIE_UNAVAILABLE_REASONS,
  WalkieControlSchema,
  WalkieStartResultSchema,
  WalkieTargetsResultSchema,
} from '@dominevo/types/client'

// No native module in a unit test: `requireOptionalNativeModule` answers null, as on web.
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => null,
  requireNativeModule: () => {
    throw new Error('no native module')
  },
}))

import {
  isWalkieAvailable,
  isWalkieEnabled,
  onWalkieEvent,
  parseWalkieWatchRegistration,
  startWalkieTalk,
  walkieTargets,
} from '../index'

describe('the walkie JS API without the native module', () => {
  it('does nothing and answers "not available" rather than throwing', async () => {
    expect(isWalkieAvailable).toBe(false)
    expect(await isWalkieEnabled()).toBe(false)
    // Null, not []: an unanswered list must never read as "nobody to talk to".
    expect(await walkieTargets()).toBeNull()
    expect(await startWalkieTalk({ kind: 'device', id: 101 })).toBe(false)
    expect(onWalkieEvent('onWalkieEnded', () => undefined)()).toBeUndefined()
  })
})

// The Swift twins of the published contract (planning#1305): a number or a word that drifts fails here, the same way
// the widgets spec pins `batchMax` to WIDGET_VALUE_BATCH_MAX.
const IOS = join(__dirname, '../../ios')
const wire = readFileSync(join(IOS, 'Core/WalkieWire.swift'), 'utf8')
const audio = readFileSync(join(IOS, 'Core/WalkieAudio.swift'), 'utf8')
const swiftNumber = (source: string, name: string): number => Number(new RegExp(`static let ${name} = ([\\d_]+)`).exec(source)?.[1]?.replaceAll('_', ''))

describe('the Swift walkie constants', () => {
  it('are the published ones, not local copies', () => {
    expect(swiftNumber(wire, 'idleMs')).toBe(WALKIE_IDLE_MS)
    expect(swiftNumber(wire, 'maxMs')).toBe(WALKIE_MAX_MS)
    expect(swiftNumber(wire, 'attachMs')).toBe(WALKIE_ATTACH_MS)
    expect(swiftNumber(wire, 'replayMaxFrames')).toBe(WALKIE_REPLAY_MAX_FRAMES)
    expect(swiftNumber(audio, 'frameBytes')).toBe(WALKIE_FRAME_BYTES)
    expect(swiftNumber(audio, 'frameMs')).toBe(WALKIE_FRAME_MS)
    expect(/static let planePrefix = "([^"]+)"/.exec(wire)?.[1]).toBe(WALKIE_PLANE_PREFIX)
  })

  it('name every refusal, skip, unavailable and end word the contract publishes', () => {
    // Each vocabulary is looked up in ITS OWN block: a word spelled elsewhere in the file does not count.
    const block = (start: string, end: string): string => {
      const from = wire.indexOf(start)
      expect(from, `${start} not found in WalkieWire.swift`).toBeGreaterThanOrEqual(0)
      const to = wire.indexOf(end, from)
      expect(to, `end of ${start} not found`).toBeGreaterThan(from)
      return wire.slice(from, to)
    }
    const vocabularies: ReadonlyArray<readonly [string, string, string, readonly string[]]> = [
      ['refusals', 'public static func refusal(', '\n  }\n', WALKIE_REFUSALS],
      ['skip reasons', 'public enum WalkieSkipReason', '\n}\n', WALKIE_SKIP_REASONS],
      ['unavailable reasons', 'public enum WalkieUnavailableReason', '\n}\n', WALKIE_UNAVAILABLE_REASONS],
      ['end reasons', 'public enum WalkieEndReason', '\n}\n', WALKIE_END_REASONS],
    ]
    for (const [label, start, end, words] of vocabularies) {
      const text = block(start, end)
      for (const word of words) expect(text, `${label}: "${word}" missing from its Swift block`).toContain(`"${word}"`)
    }
  })
})

describe('the answers the Swift decoders are written against', () => {
  it('accepts a walkieTargets answer carrying dnd and a string group id', () => {
    const parsed = WalkieTargetsResultSchema.parse({
      devices: [{ deviceId: 101, name: 'Kitchen', form: 'phone', ownerName: 'Anna', available: false, reason: 'dnd' }],
      groups: [{ groupId: 'g-102', name: 'Family', memberCount: 3 }],
      talk: [{ deviceId: 103, name: 'Porch', kind: 'camera', available: true }],
      dnd: true,
    })
    expect(parsed.dnd).toBe(true)
  })

  it('accepts the busy and no-transport refusals and a rate-limited skip', () => {
    expect(WalkieStartResultSchema.parse({ ok: false, refused: 'busy' })).toEqual({ ok: false, refused: 'busy' })
    expect(WalkieStartResultSchema.parse({ ok: false, refused: 'no-transport' }).ok).toBe(false)
    const granted = WalkieStartResultSchema.parse({
      ok: true,
      sessionId: 's-1',
      sendUrl: 'wss://hub.example.test/addon/provider-personal-devices/walkie/s-1/send',
      codec: 'g711-ulaw-8k',
      frameMs: 20,
      woken: 0,
      skipped: [{ deviceId: 7, reason: 'rate-limited' }],
    })
    expect(granted.ok && granted.skipped[0]?.reason).toBe('rate-limited')
  })

  it('accepts an ended message with the revoked reason', () => {
    expect(WalkieControlSchema.parse({ t: 'ended', reason: 'revoked' })).toEqual({ t: 'ended', reason: 'revoked' })
  })
})

describe('parseWalkieWatchRegistration', () => {
  const message = { kind: 'walkie-watch', voipToken: 'ab12', publicKeyJwk: '{"kty":"RSA"}', keyFingerprint: 'fp-1' }

  it('reads a complete registration', () => {
    expect(parseWalkieWatchRegistration(message)).toEqual({
      voipToken: 'ab12',
      publicKeyJwk: '{"kty":"RSA"}',
      keyFingerprint: 'fp-1',
    })
  })

  it('refuses another message kind, a missing field and a non-object', () => {
    expect(parseWalkieWatchRegistration({ ...message, kind: 'watch-favourites' })).toBeNull()
    expect(parseWalkieWatchRegistration({ ...message, voipToken: '' })).toBeNull()
    expect(parseWalkieWatchRegistration({ ...message, keyFingerprint: undefined })).toBeNull()
    expect(parseWalkieWatchRegistration({ ...message, publicKeyJwk: 7 })).toBeNull()
    expect(parseWalkieWatchRegistration('walkie-watch')).toBeNull()
    expect(parseWalkieWatchRegistration(null)).toBeNull()
  })
})
