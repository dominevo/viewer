/**
 * trusted-origins: the one rule for "may this address carry the hub sign-in" -
 * the connected hub's origin, or an origin the role election settled on for
 * THAT hub. Another hub's elections never count, and a hub reached over https
 * never elects a clear-text address.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))

import type { CandidateRaceOutcome } from '../candidate-probe.js'
import { resolveRoleOrigin, type RoleOriginDeps } from '../role-origin.js'
import { dropPreviousHubCache } from '../server-switch.js'
import { clearElectedOrigins, headersForOrigin, mayCarryHubCredential, recordElectedOrigin } from '../trusted-origins.js'

const HUB_A = 'https://hub-a.example:4443'
const HUB_B = 'https://hub-b.example:4443'
const ELECTED = 'https://media.example:8443'
const FOREIGN = 'https://elsewhere.example'
const AUTH = { Authorization: 'Bearer tok', Accept: 'video/mp4' }

const won = (winner: string | null): CandidateRaceOutcome => ({ winner, results: [] })

function deps(over: Partial<RoleOriginDeps>): RoleOriginDeps {
  return {
    fetchRole: async () => ({ follow: 'connection', baseUrls: [ELECTED] }),
    race: async () => won(ELECTED),
    pageProtocol: null,
    ...over,
  }
}

afterEach(() => clearElectedOrigins())

describe('mayCarryHubCredential', () => {
  it('the connected hub yes, any path on it', () => {
    expect(mayCarryHubCredential(HUB_A, `${HUB_A}/addon/x/file.mp4?a=1`)).toBe(true)
  })

  it('a foreign origin none, an unparseable address none, no hub none', () => {
    expect(mayCarryHubCredential(HUB_A, `${FOREIGN}/file.mp4`)).toBe(false)
    expect(mayCarryHubCredential(HUB_A, 'https://hub-a.example:9999/file.mp4')).toBe(false)
    expect(mayCarryHubCredential(HUB_A, 'not an address')).toBe(false)
    expect(mayCarryHubCredential(null, `${HUB_A}/file.mp4`)).toBe(false)
  })

  it('an address the election has not settled on gets none, and gets it once recorded', () => {
    expect(mayCarryHubCredential(HUB_A, `${ELECTED}/file.mp4`)).toBe(false)
    expect(recordElectedOrigin(HUB_A, ELECTED)).toBe(true)
    expect(mayCarryHubCredential(HUB_A, `${ELECTED}/file.mp4`)).toBe(true)
  })

  it('elected for hub A while connected to hub B: none', () => {
    recordElectedOrigin(HUB_A, ELECTED)
    expect(mayCarryHubCredential(HUB_B, `${ELECTED}/file.mp4`)).toBe(false)
    expect(mayCarryHubCredential(HUB_B, `${HUB_A}/file.mp4`)).toBe(false)
  })

  it('after a hub switch drops the previous hub answers: none', async () => {
    recordElectedOrigin(HUB_A, ELECTED)
    await dropPreviousHubCache({ cancelQueries: async () => undefined, clear: () => undefined })
    expect(mayCarryHubCredential(HUB_A, `${ELECTED}/file.mp4`)).toBe(false)
    expect(mayCarryHubCredential(HUB_A, `${HUB_A}/file.mp4`)).toBe(true)
  })

  it('a hub reached over https never trusts a clear-text elected address', () => {
    expect(recordElectedOrigin(HUB_A, 'http://media.example:8080')).toBe(false)
    expect(mayCarryHubCredential(HUB_A, 'http://media.example:8080/file.mp4')).toBe(false)
  })

  it('a hub reached over http may elect either scheme', () => {
    const plainHub = 'http://hub-a.example:8080'
    expect(recordElectedOrigin(plainHub, 'http://media.example:8080')).toBe(true)
    expect(recordElectedOrigin(plainHub, ELECTED)).toBe(true)
    expect(mayCarryHubCredential(plainHub, 'http://media.example:8080/file.mp4')).toBe(true)
  })

  it('a relative address has no origin off-browser: none', () => {
    expect(mayCarryHubCredential(HUB_A, '/addon/x/file.mp4')).toBe(false)
  })
})

describe('headersForOrigin', () => {
  it('keeps the sign-in on the connected hub and on an elected address, drops it elsewhere', () => {
    recordElectedOrigin(HUB_A, ELECTED)
    expect(headersForOrigin(HUB_A, `${HUB_A}/f.mp4`, AUTH)).toEqual(AUTH)
    expect(headersForOrigin(HUB_A, `${ELECTED}/f.mp4`, AUTH)).toEqual(AUTH)
    expect(headersForOrigin(HUB_A, `${FOREIGN}/f.mp4`, AUTH)).toEqual({ Accept: 'video/mp4' })
    expect(headersForOrigin(HUB_B, `${ELECTED}/f.mp4`, AUTH)).toEqual({ Accept: 'video/mp4' })
  })
})

describe('resolveRoleOrigin and the sign-in', () => {
  it('the race winner is trusted for the connected hub by the time the address is handed out', async () => {
    const out = await resolveRoleOrigin('some:role', HUB_A, deps({}))
    expect(out).toEqual({ url: ELECTED, reason: 'race-winner' })
    expect(mayCarryHubCredential(HUB_A, `${ELECTED}/file.mp4`)).toBe(true)
    expect(mayCarryHubCredential(HUB_B, `${ELECTED}/file.mp4`)).toBe(false)
  })

  it('a candidate that lost the race is not trusted', async () => {
    const other = 'https://other.example:8443'
    await resolveRoleOrigin('some:role', HUB_A, deps({ fetchRole: async () => ({ follow: 'connection', baseUrls: [other, ELECTED] }) }))
    expect(mayCarryHubCredential(HUB_A, `${other}/file.mp4`)).toBe(false)
  })

  it('a hub reached over https never races a clear-text address, on a phone too', async () => {
    const race = vi.fn(async (_urls: readonly string[], _t: number) => won(ELECTED))
    const clear = 'http://media.example:8080'
    await resolveRoleOrigin('some:role', HUB_A, deps({ fetchRole: async () => ({ follow: 'connection', baseUrls: [clear, ELECTED] }), race }))
    expect(race.mock.calls[0]?.[0]).toEqual([ELECTED, HUB_A])
  })

  it('only clear-text addresses declared for an https hub: the connected hub, nothing raced', async () => {
    const race = vi.fn(async () => won('http://media.example:8080'))
    const out = await resolveRoleOrigin('some:role', HUB_A, deps({ fetchRole: async () => ({ follow: 'connection', baseUrls: ['http://media.example:8080'] }), race }))
    expect(out).toEqual({ url: HUB_A, reason: 'none-usable' })
    expect(race).not.toHaveBeenCalled()
  })

  it('a winner the sign-in may not follow is not the origin, and says so', async () => {
    const out = await resolveRoleOrigin('some:role', HUB_A, deps({ race: async () => won('not an address') }))
    expect(out).toEqual({ url: HUB_A, reason: 'winner-untrusted' })
  })

  it('a race nobody won keeps its own reason', async () => {
    const out = await resolveRoleOrigin('some:role', HUB_A, deps({ race: async () => won(null) }))
    expect(out).toEqual({ url: HUB_A, reason: 'race-failed' })
  })

  it('a hub reached over http still races a clear-text address', async () => {
    const plainHub = 'http://hub-a.example:8080'
    const clear = 'http://media.example:8080'
    const out = await resolveRoleOrigin('some:role', plainHub, deps({ fetchRole: async () => ({ follow: 'connection', baseUrls: [clear] }), race: async () => won(clear) }))
    expect(out).toEqual({ url: clear, reason: 'race-winner' })
    expect(mayCarryHubCredential(plainHub, `${clear}/file.mp4`)).toBe(true)
  })
})
