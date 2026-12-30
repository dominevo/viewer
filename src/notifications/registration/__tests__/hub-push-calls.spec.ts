import { describe, expect, it } from 'vitest'
import { createHubPushApi, hubFailureReason } from '../hub-push-calls.js'

function client(methods: Record<string, (input: unknown) => Promise<unknown>>, verb: 'query' | 'mutate' = 'mutate') {
  const router: Record<string, unknown> = {}
  for (const [name, fn] of Object.entries(methods)) router[name] = { [verb]: fn }
  return { personalDeviceApp: router }
}

function trpcError(code: string, message: string): Error {
  return Object.assign(new Error(message), { data: { code } })
}

describe('hub push api', () => {
  it('reads the relay info and refuses an answer without both fields', async () => {
    const good = createHubPushApi(
      client({ getPushRelayInfo: async () => ({ relayBaseUrl: 'https://r.example', hubId: 'h' }) }, 'query'),
    )
    expect(await good.getPushRelayInfo()).toEqual({ ok: true, value: { relayBaseUrl: 'https://r.example', hubId: 'h' } })
    const odd = createHubPushApi(client({ getPushRelayInfo: async () => ({ relayBaseUrl: 'https://r.example' }) }, 'query'))
    expect(await odd.getPushRelayInfo()).toEqual({ ok: false, reason: 'rejected' })
  })

  it('a hub without the method is unsupported, however the client answers for it', async () => {
    expect(await createHubPushApi({}).getPushRelayInfo()).toEqual({ ok: false, reason: 'unsupported' })
    const missing = createHubPushApi(
      client(
        {
          getPushRelayInfo: async () => {
            throw trpcError('NOT_FOUND', 'No procedure found on path "personalDeviceApp.getPushRelayInfo"')
          },
        },
        'query',
      ),
    )
    expect(await missing.getPushRelayInfo()).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('a hub without the mutation is unsupported too', async () => {
    const api = createHubPushApi({})
    const device = { installationId: 'i', name: 'n', kind: 'phone', model: '', osName: '', osVersion: '', appVersion: '' } as const
    expect(await api.ensureDevice(device)).toEqual({ ok: false, reason: 'unsupported' })
    expect(await api.unregisterPush(3)).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('registers a device and keeps only a positive integer id', async () => {
    const api = createHubPushApi(client({ register: async () => ({ deviceId: 7 }) }))
    expect(await api.ensureDevice({ installationId: 'i', name: 'n', kind: 'phone', model: '', osName: '', osVersion: '', appVersion: '' })).toEqual({
      ok: true,
      value: 7,
    })
    const bad = createHubPushApi(client({ register: async () => ({ deviceId: '7' }) }))
    expect((await bad.ensureDevice({ installationId: 'i', name: 'n', kind: 'phone', model: '', osName: '', osVersion: '', appVersion: '' })).ok).toBe(false)
  })

  it('unregistering a phone the hub no longer knows is already done', async () => {
    const gone = createHubPushApi(
      client({
        unregisterPush: async () => {
          throw trpcError('NOT_FOUND', 'personal-device.push-not-registered')
        },
      }),
    )
    expect(await gone.unregisterPush(3)).toEqual({ ok: true, value: true })
    const down = createHubPushApi(
      client({
        unregisterPush: async () => {
          throw new TypeError('Network request failed')
        },
      }),
    )
    expect(await down.unregisterPush(3)).toEqual({ ok: false, reason: 'unreachable' })
  })

  it('classifies failures: no answer is unreachable, a refusal rejected, a session problem unauthorized', () => {
    expect(hubFailureReason(new TypeError('Network request failed'))).toBe('unreachable')
    expect(hubFailureReason(trpcError('BAD_REQUEST', 'invalid'))).toBe('rejected')
    expect(hubFailureReason(trpcError('UNAUTHORIZED', 'x'))).toBe('unauthorized')
    expect(hubFailureReason(trpcError('FORBIDDEN', 'x'))).toBe('unauthorized')
  })

  describe('registerPush extension credential', () => {
    const answer = (extra: Record<string, unknown>) => createHubPushApi(client({ registerPush: async () => ({ ok: true, ...extra }) }))
    const input = {} as never

    it('parses a freshly minted credential', async () => {
      const api = answer({ extensionCredential: { token: 'tok', expiresAt: 1_900_000_000_000 } })
      expect(await api.registerPush(input)).toEqual({
        ok: true,
        value: { extensionCredential: { token: 'tok', expiresAt: 1_900_000_000_000 }, mediaBase: null },
      })
    })

    it('an answer without one carries null: keep the stored credential', async () => {
      expect(await answer({}).registerPush(input)).toEqual({ ok: true, value: { extensionCredential: null, mediaBase: null } })
    })

    it('a malformed or over-wide credential is dropped, never half-used', async () => {
      for (const bad of [
        { token: '', expiresAt: 1 },
        { token: 'tok' },
        { token: 'tok', expiresAt: 'soon' },
        { token: 'tok', expiresAt: 1_900_000_000_000, session: 'viewer-session' },
      ]) {
        expect(await answer({ extensionCredential: bad }).registerPush(input)).toEqual({ ok: true, value: { extensionCredential: null, mediaBase: null } })
      }
    })

    it('carries the hub mediaBase when it is an https origin, null otherwise', async () => {
      expect(await answer({ mediaBase: 'https://hub.example.com' }).registerPush(input)).toEqual({
        ok: true,
        value: { extensionCredential: null, mediaBase: 'https://hub.example.com' },
      })
      for (const bad of [null, '', 'http://hub.example.com', 'https://', 7]) {
        expect(await answer({ mediaBase: bad }).registerPush(input)).toEqual({ ok: true, value: { extensionCredential: null, mediaBase: null } })
      }
    })

    it('ok:false is still a rejection', async () => {
      const api = createHubPushApi(client({ registerPush: async () => ({ ok: false }) }))
      expect(await api.registerPush(input)).toEqual({ ok: false, reason: 'rejected' })
    })
  })
})

describe('hub push api: the widget flag (planning#1443)', () => {
  const input = { deviceId: 42, installationId: 'install-1', widgetPush: true }

  it('sends the flag alone through updatePush', async () => {
    const sent: unknown[] = []
    const api = createHubPushApi(
      client({
        updatePush: async (value: unknown) => {
          sent.push(value)
          return { ok: true }
        },
      }),
    )
    expect(await api.setWidgetPush(input)).toEqual({ ok: true, value: true })
    expect(await api.setWidgetPush({ ...input, widgetPush: false })).toEqual({ ok: true, value: true })
    expect(sent).toEqual([input, { ...input, widgetPush: false }])
  })

  it('reports a refusal and a hub that gave no answer, so the flag is sent again later', async () => {
    const refused = createHubPushApi(client({ updatePush: async () => ({ ok: false }) }))
    expect(await refused.setWidgetPush(input)).toEqual({ ok: false, reason: 'rejected' })
    const down = createHubPushApi(
      client({
        updatePush: async () => {
          throw new TypeError('Network request failed')
        },
      }),
    )
    expect(await down.setWidgetPush(input)).toEqual({ ok: false, reason: 'unreachable' })
  })
})

describe('hub push api: the live protocol (planning#1368)', () => {
  const answering = (answer: unknown) => createHubPushApi(client({ updatePush: async () => answer }))

  it('keeps what the hub says it holds, from the answer to any update, and hands it over once', async () => {
    const api = answering({ ok: true, liveProtocol: 'hub' })
    expect(api.heardLiveProtocol()).toBeNull()
    await api.updatePush({ deviceId: 42, installationId: 'install-1' })
    expect(api.heardLiveProtocol()).toBe('hub')
    expect(api.heardLiveProtocol()).toBeNull()
  })

  it.each([{ ok: true }, { ok: true, liveProtocol: 'other' }, { ok: true, liveProtocol: null }])('hears nothing in %j, and the update counts all the same', async (answer) => {
    const api = answering(answer)
    expect(await api.setLiveProtocol({ deviceId: 42, installationId: 'install-1', liveProtocol: 'hub' })).toEqual({ ok: true, value: true })
    expect(api.heardLiveProtocol()).toBeNull()
  })

  it('sends it alone through updatePush, so nothing else of the registration is touched', async () => {
    const sent: unknown[] = []
    const updatePush = async (value: unknown): Promise<unknown> => {
      sent.push(value)
      return { ok: true }
    }
    const input = { deviceId: 42, installationId: 'install-1', liveProtocol: 'hub' } as const
    expect(await createHubPushApi(client({ updatePush })).setLiveProtocol(input)).toEqual({ ok: true, value: true })
    expect(sent).toEqual([input])
    expect(await createHubPushApi(client({ updatePush: async () => ({ ok: false }) })).setLiveProtocol(input)).toEqual({ ok: false, reason: 'rejected' })
  })
})
