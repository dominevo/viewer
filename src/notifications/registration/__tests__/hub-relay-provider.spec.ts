import { describe, expect, it, vi } from 'vitest'
import type { HubExtensionCredential, HubPushApi, HubPushResult, HubRegisterPushAnswer } from '../hub-push-calls.js'
import { createHubRelayProvider } from '../hub-relay-provider.js'
import type { RelayAttestPort, RelayFetch, RelayFetchInit } from '../relay-client.js'

const CHALLENGE = 'B'.repeat(43)
const RELAY_ID = '22222222-2222-4222-8222-222222222222'
const CREDENTIAL = 'rdc_thisisthesecretcredential01'
const REQUEST = {
  apnsToken: 'ab12',
  appId: 'app.test',
  deviceName: 'Test phone',
  publicKeyJwk: '{"kty":"RSA"}',
  keyFingerprint: 'fp-one',
}

function ok<T>(value: T): HubPushResult<T> {
  return { ok: true, value }
}

function setup(options: { hubRegisterPush?: HubPushResult<HubRegisterPushAnswer>; extensionCredential?: HubExtensionCredential; mediaBase?: string | null; relayStatus?: number; challengeStatus?: number; deleteStatus?: number; relayBaseUrl?: string } = {}) {
  const hubCalls: Array<[string, unknown]> = []
  const hub: HubPushApi = {
    getPushRelayInfo: async () => ok({ relayBaseUrl: options.relayBaseUrl ?? 'https://relay.example.test', hubId: 'hub-0001-aaaa' }),
    ensureDevice: async (input) => {
      hubCalls.push(['ensureDevice', input])
      return ok(42)
    },
    registerPush: async (input) => {
      hubCalls.push(['registerPush', input])
      return options.hubRegisterPush ?? ok({ extensionCredential: options.extensionCredential ?? null, mediaBase: options.mediaBase === undefined ? 'https://hub.example.test' : options.mediaBase })
    },
    updatePush: async (input) => {
      hubCalls.push(['updatePush', input])
      return ok(true)
    },
    confirmDevice: async (input) => {
      hubCalls.push(['confirmDevice', input])
      return ok(true)
    },
    heardLiveProtocol: () => 'webrtc',
    unregisterPush: async (id) => {
      hubCalls.push(['unregisterPush', id])
      return ok(true)
    },
    setLiveProtocol: async (input) => {
      hubCalls.push(['setLiveProtocol', input])
      return { ok: true, value: true }
    },
    setWidgetPush: async (input) => {
      hubCalls.push(['setWidgetPush', input])
      return ok(true)
    },
  }
  const relayCalls: Array<{ url: string; init: RelayFetchInit }> = []
  const fetch: RelayFetch = async (url, init) => {
    relayCalls.push({ url, init })
    if (url.endsWith('/challenge')) return { status: options.challengeStatus ?? 200, json: async () => ({ challenge: CHALLENGE }) }
    if (init.method === 'POST') {
      return { status: options.relayStatus ?? 201, json: async () => ({ relayDeviceId: RELAY_ID, sendCredential: CREDENTIAL }) }
    }
    if (init.method === 'DELETE' && init.headers.authorization !== undefined && options.deleteStatus !== undefined) return { status: options.deleteStatus, json: async () => ({}) }
    return { status: 200, json: async () => ({ status: 'ok' }) }
  }
  const attest: RelayAttestPort = { keyId: async () => 'attest-key', attest: async () => 'att', assert: async () => 'asr' }
  const onError = vi.fn()
  const onInfo = vi.fn()
  const provider = createHubRelayProvider({
    hub,
    attest,
    fetch,
    identity: {
      installationId: async () => 'install-1',
      describe: () => ({ kind: 'phone', model: 'iPhone', osName: 'iOS', osVersion: '19', appVersion: '1.0' }),
    },
    onError,
    onInfo,
  })
  return { provider, hubCalls, relayCalls, onError, onInfo }
}

describe('hub relay provider', () => {
  it('registers at the relay, then at the hub with the credential, and returns no secret', async () => {
    const t = setup()
    const result = await t.provider.register(REQUEST)

    expect(t.hubCalls.map(([name]) => name)).toEqual(['ensureDevice', 'registerPush'])
    expect(t.hubCalls[1]?.[1]).toEqual({
      deviceId: 42,
      installationId: 'install-1',
      platform: 'ios',
      appId: 'app.test',
      environment: 'production',
      apnsToken: 'ab12',
      publicKeyJwk: '{"kty":"RSA"}',
      keyFingerprint: 'fp-one',
      relay: { relayDeviceId: RELAY_ID, sendCredential: CREDENTIAL },
    })
    // the relay saw the hub's anonymous id in the attested registration
    expect(JSON.parse(t.relayCalls[1]?.init.body ?? '')).toMatchObject({ hubId: 'hub-0001-aaaa', appId: 'app.test', appVersion: '1.0' })
    expect(result).toEqual({
      ok: true,
      registration: { deviceId: '42', keyFingerprint: 'fp-one', relayBaseUrl: 'https://relay.example.test', relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' },
    })
    expect(JSON.stringify(result)).not.toContain(CREDENTIAL)
    expect(t.onError).not.toHaveBeenCalled()
  })

  it('hands the minted extension credential back with the hub address, and never the relay credential', async () => {
    const minted = { token: 'ext-token-secret', expiresAt: 1_900_000_000_000 }
    const t = setup({ extensionCredential: minted })
    const result = await t.provider.register(REQUEST)
    expect(result).toMatchObject({
      ok: true,
      registration: { extensionCredential: { apiBaseUrl: 'https://hub.example.test', token: 'ext-token-secret', expiresAt: 1_900_000_000_000 } },
    })
    expect(JSON.stringify(result)).not.toContain(CREDENTIAL)
    expect(JSON.stringify(t.onInfo.mock.calls)).not.toContain('ext-token-secret')
  })

  it('an answer without a credential leaves the registration without one (keep what is stored)', async () => {
    const result = await setup().provider.register(REQUEST)
    expect(result).toMatchObject({ ok: true })
    expect(result.ok && 'extensionCredential' in result.registration).toBe(false)
  })

  it('the credential is written with the base the hub answered, not one the app derives', async () => {
    const t = setup({ extensionCredential: { token: 'x', expiresAt: 1_900_000_000_000 }, mediaBase: 'https://public.example.test' })
    const result = await t.provider.register(REQUEST)
    expect(result).toMatchObject({ ok: true, registration: { extensionCredential: { apiBaseUrl: 'https://public.example.test' } } })
  })

  it('a minted credential with a null mediaBase is not kept, and says so', async () => {
    const t = setup({ extensionCredential: { token: 'x', expiresAt: 1_900_000_000_000 }, mediaBase: null })
    const result = await t.provider.register(REQUEST)
    expect(result.ok && 'extensionCredential' in result.registration).toBe(false)
    expect(t.onInfo).toHaveBeenCalledWith('extension credential not kept', 'no https hub base for the extensions')
  })

  it('tells the hub to mint only when asked', async () => {
    const t = setup()
    await t.provider.register({ ...REQUEST, extensionCredential: 'missing' })
    await t.provider.register(REQUEST)
    const sent = t.hubCalls.filter(([n]) => n === 'registerPush').map(([, i]) => (i as { extensionCredential?: string }).extensionCredential)
    expect(sent).toEqual(['missing', undefined])
  })

  it('when the hub refuses, the relay device just created is revoked with its own credential', async () => {
    const t = setup({ hubRegisterPush: { ok: false, reason: 'unreachable' } })
    const result = await t.provider.register(REQUEST)
    expect(result).toEqual({ ok: false, reason: 'unreachable' })
    const revoke = t.relayCalls.find((c) => c.init.method === 'DELETE')
    expect(revoke?.url).toBe(`https://relay.example.test/api/v1/relay/devices/${RELAY_ID}`)
    expect(revoke?.init.headers.authorization).toBe(`Bearer ${CREDENTIAL}`)
  })

  it('names the step that failed and that the undo ran, with no secret', async () => {
    const t = setup({ hubRegisterPush: { ok: false, reason: 'unreachable' } })
    await t.provider.register(REQUEST)
    expect(t.onInfo).toHaveBeenCalledWith('register step failed: registerPush', 'unreachable')
    expect(t.onInfo).toHaveBeenCalledWith('register undo ran', 'relay device revoked')
    expect(JSON.stringify(t.onInfo.mock.calls)).not.toContain(CREDENTIAL)
  })

  it('names relay.register when the relay refuses', async () => {
    const t = setup({ relayStatus: 500 })
    await t.provider.register(REQUEST)
    expect(t.onInfo.mock.calls.some(([m]) => m === 'register step failed: relay.register')).toBe(true)
  })

  it('a revoke that fails is handed to the coordinator by assertion, with no secret in it', async () => {
    const t = setup({ hubRegisterPush: { ok: false, reason: 'unreachable' }, deleteStatus: 503 })
    const result = await t.provider.register(REQUEST)
    expect(result).toEqual({
      ok: false,
      reason: 'unreachable',
      revokeLater: { deviceId: `relay-only:${RELAY_ID}`, relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' },
    })
    expect(JSON.stringify(result)).not.toContain(CREDENTIAL)
    // later: the queued entry is revoked at the relay with an assertion, without touching the hub
    const calls = t.relayCalls.length
    expect(await t.provider.unregister({ deviceId: `relay-only:${RELAY_ID}`, relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' })).toEqual({ ok: true })
    const del = t.relayCalls.slice(calls).find((c) => c.init.method === 'DELETE')
    expect(del?.init.headers['x-relay-assertion']).toBe('asr')
    expect(del?.init.headers.authorization).toBeUndefined()
  })

  it('a relay that refuses never reaches the hub registration', async () => {
    const t = setup({ relayStatus: 409 })
    expect(await t.provider.register(REQUEST)).toEqual({ ok: false, reason: 'rejected' })
    expect(t.hubCalls).toEqual([])
  })

  it('a relay that is switched off (404) makes no hub call at all', async () => {
    const t = setup({ relayStatus: 404, challengeStatus: 404 })
    expect(await t.provider.register(REQUEST)).toEqual({ ok: false, reason: 'unsupported' })
    expect(t.hubCalls).toEqual([])
  })

  it('a token change asserts at the relay and then tells the hub', async () => {
    const t = setup()
    const ref = { deviceId: '42', relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' }
    expect(await t.provider.updateToken(ref, 'cd34')).toEqual({ ok: true })
    expect(t.relayCalls.at(-1)?.init.method).toBe('PATCH')
    expect(t.relayCalls.at(-1)?.url).toBe(`https://relay.example.test/api/v1/relay/devices/${RELAY_ID}`)
    expect(t.hubCalls).toEqual([['updatePush', { deviceId: 42, installationId: 'install-1', apnsToken: 'cd34' }]])
  })

  it('a registration without relay ids cannot be updated and is rejected, so the phone registers again', async () => {
    const t = setup()
    expect(await t.provider.updateToken({ deviceId: '42' }, 'cd34')).toEqual({ ok: false, reason: 'rejected' })
    expect(t.hubCalls).toEqual([])
  })

  it('a new key goes to the hub only', async () => {
    const t = setup()
    await t.provider.rotateKey({ deviceId: '42' }, 'jwk-2', 'fp-two')
    expect(t.relayCalls).toEqual([])
    expect(t.hubCalls).toEqual([
      ['updatePush', { deviceId: 42, installationId: 'install-1', publicKeyJwk: 'jwk-2', keyFingerprint: 'fp-two' }],
    ])
  })

  it('unregister asks the hub, which revokes the relay device with the credential it holds', async () => {
    const t = setup()
    expect(await t.provider.unregister({ deviceId: '42' })).toEqual({ ok: true })
    expect(t.hubCalls).toEqual([['unregisterPush', 42]])
    expect(t.relayCalls).toEqual([])
    expect(await t.provider.unregister({ deviceId: 'not-a-number' })).toEqual({ ok: true })
  })
})

describe('hub relay provider: the walkie tokens (planning#1305)', () => {
  const REF = { deviceId: '42', relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' }
  const WATCH = { voipToken: 'wv-1', publicKeyJwk: '{"kty":"EC"}', keyFingerprint: 'fp-w' }

  it('hands the watch registration to the relay, then to the hub as watch, always clearing the channel token', async () => {
    const t = setup()
    expect(await t.provider.setWalkieTokens(REF, { watch: WATCH })).toEqual({ ok: true, hubId: 'hub-0001-aaaa' })
    expect(t.relayCalls.find((c) => c.init.method === 'PATCH')?.init.body).toBe('{"pushToTalkToken":null,"watchVoipToken":"wv-1"}')
    expect(t.hubCalls).toContainEqual(['updatePush', { deviceId: 42, installationId: 'install-1', watch: WATCH }])
  })

  it('no watch sends null at both', async () => {
    const t = setup()
    await t.provider.setWalkieTokens(REF, { watch: null })
    expect(t.relayCalls.find((c) => c.init.method === 'PATCH')?.init.body).toBe('{"pushToTalkToken":null,"watchVoipToken":null}')
    expect(t.hubCalls).toContainEqual(['updatePush', { deviceId: 42, installationId: 'install-1', watch: null }])
  })

  it('does not tell the hub about tokens the relay refused', async () => {
    const t = setup({ challengeStatus: 503 })
    expect(await t.provider.setWalkieTokens(REF, { watch: WATCH })).toEqual({ ok: false, reason: 'unreachable' })
    expect(t.hubCalls.some(([name]) => name === 'updatePush')).toBe(false)
  })
})

describe('hub relay provider: the call token (planning#972)', () => {
  const REF = { deviceId: '42', relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' }

  it('reaches BOTH the relay (a PATCH) and the hub (updatePush), and names the hub the relay knows', async () => {
    const t = setup()
    expect(await t.provider.setCallToken(REF, 'ab12cd')).toEqual({
      ok: true,
      hubId: 'hub-0001-aaaa',
      relayBaseUrl: 'https://relay.example.test',
    })
    const patch = t.relayCalls.find((c) => c.init.method === 'PATCH')
    expect(patch?.url).toBe(`https://relay.example.test/api/v1/relay/devices/${RELAY_ID}`)
    expect(patch?.init.body).toBe('{"voipToken":"ab12cd"}')
    expect(t.hubCalls).toContainEqual(['updatePush', { deviceId: 42, installationId: 'install-1', voipToken: 'ab12cd' }])
  })

  it('withdraws at both with null', async () => {
    const t = setup()
    await t.provider.setCallToken(REF, null)
    expect(t.relayCalls.find((c) => c.init.method === 'PATCH')?.init.body).toBe('{"voipToken":null}')
    expect(t.hubCalls).toContainEqual(['updatePush', { deviceId: 42, installationId: 'install-1', voipToken: null }])
  })

  it('does not tell the hub about a token the relay refused', async () => {
    const t = setup({ challengeStatus: 503 })
    expect(await t.provider.setCallToken(REF, 'ab12cd')).toEqual({ ok: false, reason: 'unreachable' })
    expect(t.hubCalls.filter(([name]) => name === 'updatePush')).toHaveLength(0)
  })

  it('a registration with no relay ids has nothing to patch', async () => {
    const t = setup()
    expect(await t.provider.setCallToken({ deviceId: '42' }, 'ab12cd')).toEqual({ ok: false, reason: 'rejected' })
    expect(t.relayCalls).toHaveLength(0)
  })
})

describe('hub relay provider: the widget token (planning#1443)', () => {
  const REF = { deviceId: '42', relayDeviceId: RELAY_ID, appAttestKeyId: 'attest-key' }

  it('the token goes to the relay as a PATCH and the hub is not told by the same call', async () => {
    const t = setup()
    expect(await t.provider.setWidgetToken(REF, 'cd34')).toEqual({ ok: true })
    const patch = t.relayCalls.find((c) => c.init.method === 'PATCH')
    expect(patch?.url).toBe(`https://relay.example.test/api/v1/relay/devices/${RELAY_ID}`)
    expect(patch?.init.body).toBe('{"widgetToken":"cd34"}')
    expect(t.hubCalls.filter(([name]) => name === 'setWidgetPush')).toHaveLength(0)
  })

  it('a token the relay refused is a failure, with nothing said to the hub', async () => {
    const t = setup({ challengeStatus: 503 })
    expect(await t.provider.setWidgetToken(REF, 'cd34')).toEqual({ ok: false, reason: 'unreachable' })
    expect(t.hubCalls).toEqual([])
  })

  it('the hub is told the flag only through its own call, with the device and installation', async () => {
    const t = setup()
    expect(await t.provider.setWidgetPush(REF, true)).toEqual({ ok: true })
    expect(await t.provider.setWidgetPush(REF, false)).toEqual({ ok: true })
    expect(t.hubCalls).toEqual([
      ['setWidgetPush', { deviceId: 42, installationId: 'install-1', widgetPush: true }],
      ['setWidgetPush', { deviceId: 42, installationId: 'install-1', widgetPush: false }],
    ])
    expect(t.relayCalls).toHaveLength(0)
  })

  it('the hub alone is told the live protocol (planning#1368)', async () => {
    const t = setup()
    expect(await t.provider.setLiveProtocol(REF, 'hub')).toEqual({ ok: true })
    expect(t.provider.heardLiveProtocol()).toBe('webrtc')
    expect(await t.provider.setLiveProtocol({ deviceId: 'x' }, 'hub')).toEqual({ ok: false, reason: 'rejected' })
    expect(t.hubCalls).toEqual([['setLiveProtocol', { deviceId: 42, installationId: 'install-1', liveProtocol: 'hub' }]])
    expect(t.relayCalls).toHaveLength(0)
  })

  it('a registration with no relay ids has nothing to patch', async () => {
    const t = setup()
    expect(await t.provider.setWidgetToken({ deviceId: '42' }, 'cd34')).toEqual({ ok: false, reason: 'rejected' })
    expect(t.relayCalls).toHaveLength(0)
  })
})

describe('hub relay provider: the relay address kept for a sign-out (planning#1756)', () => {
  it('a registration names the https relay it was made at', async () => {
    const t = setup()
    const result = await t.provider.register(REQUEST)
    expect(result.ok && result.registration.relayBaseUrl).toBe('https://relay.example.test')
  })

  it('a relay that is not https is never kept', async () => {
    const t = setup({ relayBaseUrl: 'http://relay.example.test' })
    const result = await t.provider.register(REQUEST)
    expect(result.ok && result.registration.relayBaseUrl).toBeUndefined()
  })
})
