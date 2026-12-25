/** A session renewed while the app is closed (planning#1317): one refresh at a time, and an answer that ends nothing. */
import { describe, expect, it, vi } from 'vitest'
import { createBackgroundRenewer, onRenewedInBackground, type BackgroundRenewed } from '../background-renewal.js'
import type { RenewInput, RenewOutcome } from '../refresh-session.js'
import { createSessionRenewer } from '../session-renewer.js'

const jwt = (session: string): string => `h.${Buffer.from(JSON.stringify({ userId: 'u', session, exp: 4_000_000_000 })).toString('base64')}.s`
const T1 = jwt('one')
const T2 = jwt('two')
const REQUEST = { serverUrl: 'https://hub.test', currentToken: T1 }
const RENEWED: RenewOutcome = { status: 'renewed', token: T2, refreshToken: 'csr_2', supersededToken: null }

function phone(answer: (input: RenewInput) => Promise<RenewOutcome>, slots: Record<string, string> = { a: 'csr_1', b: 'csr_b' }) {
  const refresh = new Map(Object.entries(slots))
  const setSession = vi.fn(async (id: string, write: { refresh: { kind: string; token?: string } }) => {
    if (write.refresh.token !== undefined) refresh.set(id, write.refresh.token)
  })
  const vault = { getRefreshToken: async (id: string) => refresh.get(id) ?? null, setSession }
  const renew = vi.fn(answer)
  const onDeviceAnswer = vi.fn()
  const renewer = createSessionRenewer({ vault, renew, onDeviceAnswer })
  return { refresh, setSession, renew, renewer, onDeviceAnswer, background: createBackgroundRenewer({ renewer, vault }) }
}

function held(): { answer: () => Promise<RenewOutcome>; give: (outcome: RenewOutcome) => void } {
  let give: (outcome: RenewOutcome) => void = () => undefined
  const promise = new Promise<RenewOutcome>((resolve) => (give = resolve))
  return { answer: () => promise, give: (outcome) => give(outcome) }
}
const turns = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

describe('one refresh in flight for the whole app', () => {
  it.each(['app first', 'background first'])('the app and a report ask at once, %s: the token is rotated once and both get it', async (order) => {
    const hub = held()
    const { renewer, background, renew } = phone(hub.answer)
    const app = () => renewer.renew('a', { ...REQUEST, client: null })
    const report = () => background('a', REQUEST)
    const asked: Promise<{ status: string }>[] = []
    for (const ask of order === 'app first' ? [app, report] : [report, app]) {
      asked.push(ask())
      await turns()
    }
    hub.give(RENEWED)
    expect((await Promise.all(asked)).map((outcome) => outcome.status)).toEqual(['renewed', 'renewed'])
    expect(renew).toHaveBeenCalledTimes(1)
  })

  it('the next renewal presents the rotated token, never the old one', async () => {
    const { background, renew } = phone(async () => RENEWED)
    await background('a', REQUEST)
    await background('a', { ...REQUEST, currentToken: T2 })
    expect(renew.mock.calls.map(([input]) => input.refreshToken)).toEqual(['csr_1', 'csr_2'])
  })

  it('two hubs signed in at once: each has its own refresh, its own token and its own refusal', async () => {
    const { background, renew, refresh } = phone(async ({ refreshToken }) => (refreshToken === 'csr_b' ? { status: 'refused' } : RENEWED))
    const [a, b] = await Promise.all([background('a', REQUEST), background('b', REQUEST)])
    expect([a.status, b.status]).toEqual(['renewed', 'refused'])
    expect(renew).toHaveBeenCalledTimes(2)
    expect([refresh.get('a'), refresh.get('b')]).toEqual(['csr_2', 'csr_b'])
  })
})

describe('what an answer in the background may not do', () => {
  it('a refusal clears nothing, does not count against the certificate, and is not asked for again', async () => {
    const { background, renew, setSession, refresh, onDeviceAnswer } = phone(async () => ({ status: 'refused', deviceRefusal: 'revoked' }))
    expect(await background('a', REQUEST)).toEqual({ status: 'refused' })
    expect(await background('a', REQUEST)).toEqual({ status: 'refused' })
    expect(renew).toHaveBeenCalledTimes(1)
    expect(setSession).not.toHaveBeenCalled()
    expect(refresh.get('a')).toBe('csr_1')
    expect(onDeviceAnswer).not.toHaveBeenCalled()
  })

  it('a new sign-in is asked for again after the old session was refused', async () => {
    const { background, renew } = phone(async () => ({ status: 'refused' }))
    await background('a', REQUEST)
    await background('a', { ...REQUEST, currentToken: T2 })
    expect(renew).toHaveBeenCalledTimes(2)
  })

  it('a keychain that cannot be read is "not now": the hub is not asked and nothing is held', async () => {
    const { background, renew, renewer } = phone(async () => RENEWED, {})
    expect(await background('a', REQUEST)).toEqual({ status: 'not-now' })
    expect(renew).not.toHaveBeenCalled()
    // The app asks next, with its live connection: it gets its own answer.
    expect((await renewer.renew('a', { ...REQUEST, client: null })).status).toBe('renewed')
  })

  it('an app that joins a background renewal never hears "unavailable", which it takes for a sign-out', async () => {
    const hub = held()
    const { background, renewer } = phone(hub.answer)
    const report = background('a', REQUEST)
    await turns()
    const app = renewer.renew('a', { ...REQUEST, client: null })
    hub.give({ status: 'unavailable' })
    expect((await app).status).toBe('failed')
    expect((await report).status).toBe('failed')
  })
})

describe('a refusal for a token that is not the stored one any more', () => {
  it('ends nothing: the next renewal presents the one that is', async () => {
    const slots: { refresh?: Map<string, string> } = {}
    const { renewer, renew, refresh } = phone(async ({ refreshToken }) => {
      if (refreshToken !== 'csr_1') return RENEWED
      slots.refresh?.set('a', 'csr_9')
      return { status: 'refused' }
    })
    slots.refresh = refresh
    expect((await renewer.renew('a', { ...REQUEST, client: null })).status).toBe('failed')
    expect((await renewer.renew('a', { ...REQUEST, client: null })).status).toBe('renewed')
    expect(renew.mock.calls.map(([input]) => input.refreshToken)).toEqual(['csr_1', 'csr_9'])
  })

  it('for the stored one it is still a refusal', async () => {
    const { renewer } = phone(async () => ({ status: 'refused' }))
    expect((await renewer.renew('a', { ...REQUEST, client: null })).status).toBe('refused')
  })
})

describe('a certificate refusal and an app that joins the background renewal', () => {
  const REFUSED: RenewOutcome = { status: 'refused', deviceRefusal: 'revoked' }

  it('counts once for the app, whoever began it', async () => {
    const hub = held()
    const { background, renewer, onDeviceAnswer } = phone(hub.answer)
    const report = background('a', REQUEST)
    await turns()
    const app = [renewer.renew('a', { ...REQUEST, client: null }), renewer.renew('a', { ...REQUEST, client: null })]
    hub.give(REFUSED)
    expect((await Promise.all(app)).map((outcome) => outcome.status)).toEqual(['refused', 'refused'])
    await report
    expect(onDeviceAnswer.mock.calls).toEqual([['a', REQUEST.serverUrl, { kind: 'refusal', reason: 'revoked' }]])
  })

  it('counts once when the count itself makes the app ask again', async () => {
    const { background, renewer, onDeviceAnswer } = phone(async () => REFUSED)
    onDeviceAnswer.mockImplementation(() => {
      if (onDeviceAnswer.mock.calls.length < 5) void renewer.renew('a', { ...REQUEST, client: null })
    })
    await Promise.all([renewer.renew('a', { ...REQUEST, client: null }), background('a', REQUEST)])
    expect(onDeviceAnswer).toHaveBeenCalledTimes(1)
  })

  it('counts once when a report joins the app', async () => {
    const hub = held()
    const { background, renewer, onDeviceAnswer } = phone(hub.answer)
    const app = renewer.renew('a', { ...REQUEST, client: null })
    const report = background('a', REQUEST)
    await turns()
    hub.give(REFUSED)
    await Promise.all([app, report])
    expect(onDeviceAnswer).toHaveBeenCalledTimes(1)
  })
})

describe('the app hears of a token renewed behind it', () => {
  it('once, with the server it belongs to', async () => {
    const heard: BackgroundRenewed[] = []
    const stop = onRenewedInBackground((renewed) => heard.push(renewed))
    const { background } = phone(async () => RENEWED)
    await background('a', REQUEST)
    stop()
    await background('a', { ...REQUEST, currentToken: T2 })
    expect(heard).toEqual([{ serverId: 'a', token: T2 }])
  })

  it('not when the person signed out meanwhile: nothing is stored and nothing is told', async () => {
    const hub = held()
    const told = vi.fn()
    const stop = onRenewedInBackground(told)
    const { background, renewer, setSession } = phone(hub.answer)
    const report = background('a', REQUEST)
    await turns()
    await renewer.forget('a')
    hub.give(RENEWED)
    expect(await report).toEqual({ status: 'not-now' })
    stop()
    expect(setSession).not.toHaveBeenCalled()
    expect(told).not.toHaveBeenCalled()
  })
})
