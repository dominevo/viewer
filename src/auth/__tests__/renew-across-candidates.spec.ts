import { describe, expect, it } from 'vitest'

import { renewAcrossCandidates } from '../renew-across-candidates.js'
import type { RenewOutcome } from '../refresh-session.js'
import { verifyServerCandidates, type IdentityProbeDeps } from '../../connection/server-reachability.js'

const renewed: RenewOutcome = { status: 'renewed', token: 't2', refreshToken: 'r2', supersededToken: null }
const failed: RenewOutcome = { status: 'failed', message: 'down' }

describe('renewAcrossCandidates (planning#1223)', () => {
  it('a hub only reachable at a cached address renews there, not only at the saved one', async () => {
    const asked: string[] = []
    const out = await renewAcrossCandidates(['https://saved', 'http://lan'], async (url) => {
      asked.push(url)
      return url === 'http://lan' ? renewed : failed
    })
    expect(out).toBe(renewed)
    expect(asked).toEqual(['https://saved', 'http://lan'])
  })

  it('stops at the first answer that is not transient: a refusal is the hub speaking, and a rotation is never raced', async () => {
    const asked: string[] = []
    const refused: RenewOutcome = { status: 'refused' }
    const out = await renewAcrossCandidates(['a', 'b'], async (url) => {
      asked.push(url)
      return refused
    })
    expect(out).toBe(refused)
    expect(asked).toEqual(['a'])
  })

  it('every address failing is a failure', async () => {
    expect((await renewAcrossCandidates(['a', 'b'], async () => failed)).status).toBe('failed')
    expect((await renewAcrossCandidates([], async () => renewed)).status).toBe('failed')
  })

  it('a foreign host answering 401 never receives the token and cannot sign the server out', async () => {
    // The stale address answers 200 with an unrelated body, so it is not verified; the real hub is down.
    const probe: IdentityProbeDeps = {
      fetchImpl: async (url) => {
        if (url.startsWith('http://stale')) return { status: 200, json: async () => ({ ok: true }) }
        throw new Error('Network request failed')
      },
    }
    const verified = (await verifyServerCandidates(['http://stale', 'https://hub'], probe)).map((c) => c.url)
    const asked: string[] = []
    const out = await renewAcrossCandidates(verified, async (url) => {
      asked.push(url)
      return { status: 'refused' }
    })
    expect(asked).toEqual([])
    expect(out.status).toBe('failed')
  })
})
