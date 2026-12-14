import { describe, expect, it } from 'vitest'

import { freshenStoredSession } from '../freshen-session.js'
import { guardRefusal } from '../guard-refusal.js'
import type { RenewInput, RenewOutcome } from '../refresh-session.js'
import { createSessionRenewer } from '../session-renewer.js'

const refused: RenewOutcome = { status: 'refused' }
const input: RenewInput = { serverUrl: 'http://stale', currentToken: 't', refreshToken: 'r', client: null }

describe('guardRefusal (planning#1223)', () => {
  it('a refusal from the hub stays a refusal', async () => {
    expect((await guardRefusal(async () => refused, async () => true)(input)).status).toBe('refused')
  })

  it('a refusal from a foreign host is a transient failure', async () => {
    expect((await guardRefusal(async () => refused, async () => false)(input)).status).toBe('failed')
  })

  it('asks the refusing address only on a refusal: a renewal costs no probe', async () => {
    const asked: string[] = []
    const ok: RenewOutcome = { status: 'renewed', token: 'n', refreshToken: null, supersededToken: null }
    await guardRefusal(async () => ok, async (u) => (asked.push(u), true))(input)
    expect(asked).toEqual([])
    await guardRefusal(async () => refused, async (u) => (asked.push(u), true))(input)
    expect(asked).toEqual(['http://stale'])
  })

  const run = (isHub: boolean) => {
    const renewer = createSessionRenewer({
      vault: { getRefreshToken: async () => 'r', setSession: async () => undefined },
      crossTab: false,
      renew: async () => refused,
      verifyHub: async () => isHub,
    })
    return freshenStoredSession({
      token: 'old',
      hasRefreshToken: true,
      isTokenUsable: () => false,
      renew: () => renewer.renew('s1', { serverUrl: 'http://stale', currentToken: 'old', client: null }),
    })
  }

  it('active path: a foreign 401 keeps the stored session', async () => {
    expect(await run(false)).toEqual({ status: 'ready', token: 'old' })
  })

  it('active path: a genuine hub refusal still signs out', async () => {
    expect((await run(true)).status).toBe('signed-out')
  })
})
