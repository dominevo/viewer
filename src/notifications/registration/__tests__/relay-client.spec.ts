import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRelayClient, type RelayAttestPort, type RelayFetch, type RelayFetchInit } from '../relay-client.js'

/**
 * The relay's canonical strings, copied from its source (`relay-devices/relay-canonical.ts`): the phone hashes
 * them into the App Attest `clientDataHash`, the relay rebuilds them from the request. A drift here is a
 * registration the relay refuses, so the spec derives the expected hash independently of the client.
 */
function canonicalRegistration(f: { challenge: string; appId: string; hubId: string | null; apnsToken: string }): string {
  return ['v1', 'register', f.challenge, f.appId, f.hubId ?? '', f.apnsToken].join('|')
}
function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}
function canonicalAssertion(f: { method: string; path: string; challenge: string; body: Buffer | undefined }): string {
  return ['v1', 'assert', f.method.toUpperCase(), f.path, f.challenge, sha256Hex(f.body ?? Buffer.alloc(0))].join('|')
}
const b64Sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('base64')

const CHALLENGE = 'A'.repeat(43)
const BASE = 'https://relay.example.test'

interface Call {
  readonly url: string
  readonly init: RelayFetchInit
}

function setup(replies: Array<{ status: number; body?: unknown } | Error>) {
  const calls: Call[] = []
  const queue = [...replies]
  const fetch: RelayFetch = async (url, init) => {
    calls.push({ url, init })
    const next = queue.shift()
    if (next === undefined) throw new Error('no reply queued')
    if (next instanceof Error) throw next
    return { status: next.status, json: async () => next.body }
  }
  const hashes = { attest: [] as Array<[string, string]>, assert: [] as Array<[string, string]>, resets: [] as boolean[] }
  const attest: RelayAttestPort = {
    keyId: async (reset) => {
      hashes.resets.push(reset)
      return 'KEY-ID+/='
    },
    attest: async (keyId, hash) => {
      hashes.attest.push([keyId, hash])
      return 'ATTESTATION=='
    },
    assert: async (keyId, hash) => {
      hashes.assert.push([keyId, hash])
      return 'ASSERTION=='
    },
  }
  return { calls, hashes, client: createRelayClient({ fetch, baseUrl: `${BASE}/`, attest }) }
}

const REGISTERED = { relayDeviceId: '11111111-1111-4111-8111-111111111111', sendCredential: 'rdc_secretsecretsecretsecret' }

describe('relay client: register', () => {
  it('asks a challenge, attests the canonical registration hash and posts the relay body', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE, expiresAt: 'x' } },
      { status: 201, body: REGISTERED },
    ])
    const result = await t.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: 'hub-uuid-0001' })

    expect(t.calls[0]?.url).toBe(`${BASE}/api/v1/relay/challenge`)
    expect(t.calls[0]?.init.method).toBe('POST')
    expect(t.hashes.resets).toEqual([true])
    const canonical = canonicalRegistration({ challenge: CHALLENGE, appId: 'app.example', hubId: 'hub-uuid-0001', apnsToken: 'ab12' })
    expect(t.hashes.attest).toEqual([['KEY-ID+/=', b64Sha(canonical)]])
    expect(t.calls[1]?.url).toBe(`${BASE}/api/v1/relay/devices`)
    expect(t.calls[1]?.init.method).toBe('POST')
    expect(JSON.parse(t.calls[1]?.init.body ?? '')).toEqual({
      keyId: 'KEY-ID+/=',
      attestation: 'ATTESTATION==',
      challenge: CHALLENGE,
      appId: 'app.example',
      apnsToken: 'ab12',
      hubId: 'hub-uuid-0001',
    })
    expect(result).toEqual({ ok: true, value: { ...REGISTERED, appAttestKeyId: 'KEY-ID+/=' } })
  })

  it('binds the hub id into the attested string, and an absent hub id as empty', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await t.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: null })
    expect(t.hashes.attest[0]?.[1]).toBe(
      b64Sha(canonicalRegistration({ challenge: CHALLENGE, appId: 'app.example', hubId: null, apnsToken: 'ab12' })),
    )
    expect(JSON.parse(t.calls[1]?.init.body ?? '')).not.toHaveProperty('hubId')
  })

  it('carries the app version in the body when known, outside the attested string', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await t.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: 'hub-uuid-0001', appVersion: '1.4.2 (87)' })
    expect(JSON.parse(t.calls[1]?.init.body ?? '')).toHaveProperty('appVersion', '1.4.2 (87)')
    expect(t.hashes.attest[0]?.[1]).toBe(
      b64Sha(canonicalRegistration({ challenge: CHALLENGE, appId: 'app.example', hubId: 'hub-uuid-0001', apnsToken: 'ab12' })),
    )
  })

  it('omits an empty app version and truncates one past the relay limit', async () => {
    const empty = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await empty.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: null, appVersion: '' })
    expect(JSON.parse(empty.calls[1]?.init.body ?? '')).not.toHaveProperty('appVersion')
    const long = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await long.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: null, appVersion: 'v'.repeat(100) })
    expect(JSON.parse(long.calls[1]?.init.body ?? '').appVersion).toBe('v'.repeat(60))
  })

  it('carries the app version in the body when known, outside the attested string', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await t.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: 'hub-uuid-0001', appVersion: '1.4.2 (87)' })
    expect(JSON.parse(t.calls[1]?.init.body ?? '')).toHaveProperty('appVersion', '1.4.2 (87)')
    expect(t.hashes.attest[0]?.[1]).toBe(
      b64Sha(canonicalRegistration({ challenge: CHALLENGE, appId: 'app.example', hubId: 'hub-uuid-0001', apnsToken: 'ab12' })),
    )
  })

  it('omits an empty app version and truncates one past the relay limit', async () => {
    const empty = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await empty.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: null, appVersion: '' })
    expect(JSON.parse(empty.calls[1]?.init.body ?? '')).not.toHaveProperty('appVersion')
    const long = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 201, body: REGISTERED },
    ])
    await long.client.register({ appId: 'app.example', apnsToken: 'ab12', hubId: null, appVersion: 'v'.repeat(100) })
    expect(JSON.parse(long.calls[1]?.init.body ?? '').appVersion).toBe('v'.repeat(60))
  })

  it.each([
    [404, 'unsupported'],
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [409, 'rejected'],
    [400, 'rejected'],
    [429, 'unreachable'],
    [503, 'unreachable'],
  ] as const)('maps a %i answer to %s', async (status, reason) => {
    const t = setup([{ status: 200, body: { challenge: CHALLENGE } }, { status }])
    expect(await t.client.register({ appId: 'a.b.c', apnsToken: 'ab12', hubId: null })).toEqual({ ok: false, reason })
  })

  it('a network error is unreachable and an answer without a credential is rejected', async () => {
    expect(await setup([new Error('offline')]).client.register({ appId: 'a.b.c', apnsToken: 'ab', hubId: null })).toEqual({
      ok: false,
      reason: 'unreachable',
    })
    const odd = setup([{ status: 200, body: { challenge: CHALLENGE } }, { status: 201, body: { relayDeviceId: 'x' } }])
    expect(await odd.client.register({ appId: 'a.b.c', apnsToken: 'ab', hubId: null })).toEqual({ ok: false, reason: 'rejected' })
  })

  it('an App Attest failure surfaces without any request being made for the device', async () => {
    const t = setup([{ status: 200, body: { challenge: CHALLENGE } }])
    const failing = createRelayClient({
      fetch: async (url, init) => {
        t.calls.push({ url, init })
        return { status: 200, json: async () => ({ challenge: CHALLENGE }) }
      },
      baseUrl: BASE,
      attest: {
        keyId: async () => 'k',
        attest: async () => {
          throw new Error('native refused')
        },
        assert: async () => 'a',
      },
    })
    expect(await failing.register({ appId: 'a.b.c', apnsToken: 'ab', hubId: null })).toEqual({ ok: false, reason: 'rejected' })
    expect(t.calls).toHaveLength(1)
  })
})

describe('relay client: token update', () => {
  it('asserts the canonical PATCH over the exact body bytes it sends', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'active' } },
    ])
    const id = REGISTERED.relayDeviceId
    const result = await t.client.updateToken({ relayDeviceId: id, appAttestKeyId: 'KEY-ID+/=', apnsToken: 'cd34' })

    const sent = t.calls[1]
    expect(sent?.url).toBe(`${BASE}/api/v1/relay/devices/${id}`)
    expect(sent?.init.method).toBe('PATCH')
    expect(sent?.init.body).toBe('{"apnsToken":"cd34"}')
    expect(sent?.init.headers['x-relay-challenge']).toBe(CHALLENGE)
    expect(sent?.init.headers['x-relay-assertion']).toBe('ASSERTION==')
    expect(sent?.init.headers['content-type']).toBe('application/json')
    const canonical = canonicalAssertion({
      method: 'PATCH',
      path: `/api/v1/relay/devices/${id}`,
      challenge: CHALLENGE,
      body: Buffer.from(sent?.init.body ?? '', 'utf8'),
    })
    expect(t.hashes.assert).toEqual([['KEY-ID+/=', b64Sha(canonical)]])
    expect(result).toEqual({ ok: true, value: undefined })
  })

  it('a revoked device is a rejection (the device must be registered again)', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 403, body: { status: 'revoked' } },
    ])
    expect(
      await t.client.updateToken({ relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'k', apnsToken: 'ab' }),
    ).toEqual({ ok: false, reason: 'rejected' })
  })
})

describe('relay client: revoke by assertion', () => {
  it('asserts the canonical DELETE over an empty body, with no credential', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'revoked' } },
    ])
    const id = REGISTERED.relayDeviceId
    const result = await t.client.revokeByAssertion({ relayDeviceId: id, appAttestKeyId: 'KEY-ID+/=' })

    const sent = t.calls[1]
    expect(sent?.url).toBe(`${BASE}/api/v1/relay/devices/${id}`)
    expect(sent?.init.method).toBe('DELETE')
    expect(sent?.init.body).toBeUndefined()
    expect(sent?.init.headers['x-relay-challenge']).toBe(CHALLENGE)
    expect(sent?.init.headers['x-relay-assertion']).toBe('ASSERTION==')
    expect(sent?.init.headers).not.toHaveProperty('authorization')
    const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    const literal = `v1|assert|DELETE|/api/v1/relay/devices/${id}|${CHALLENGE}|${EMPTY_SHA}`
    expect(t.hashes.assert).toEqual([['KEY-ID+/=', b64Sha(literal)]])
    expect(result).toEqual({ ok: true, value: undefined })
  })
})

describe('relay client: revoke with the credential', () => {
  it('sends DELETE with the bearer credential and no assertion', async () => {
    const t = setup([{ status: 200, body: { status: 'revoked' } }])
    const result = await t.client.revoke({ relayDeviceId: REGISTERED.relayDeviceId, credential: REGISTERED.sendCredential })
    expect(t.calls).toHaveLength(1)
    expect(t.calls[0]?.url).toBe(`${BASE}/api/v1/relay/devices/${REGISTERED.relayDeviceId}`)
    expect(t.calls[0]?.init.method).toBe('DELETE')
    expect(t.calls[0]?.init.headers.authorization).toBe(`Bearer ${REGISTERED.sendCredential}`)
    expect(t.calls[0]?.init.headers).not.toHaveProperty('x-relay-assertion')
    expect(t.calls[0]?.init.body).toBeUndefined()
    expect(result).toEqual({ ok: true, value: undefined })
  })

  it('a device the relay no longer knows is already revoked', async () => {
    const t = setup([{ status: 404 }])
    expect(await t.client.revoke({ relayDeviceId: REGISTERED.relayDeviceId, credential: REGISTERED.sendCredential })).toEqual({
      ok: true,
      value: undefined,
    })
  })
})

describe('relay client: the walkie tokens (planning#1305)', () => {
  it('PATCHes the watch token under an assertion, null withdrawing', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'ok' } },
    ])
    const input = { relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'KEY-ID+/=' }
    expect(await t.client.setWalkieTokens({ ...input, watchVoipToken: 'wv' })).toEqual({ ok: true, value: undefined })
    expect(t.calls[1]?.init.method).toBe('PATCH')
    expect(t.calls[1]?.init.body).toBe('{"pushToTalkToken":null,"watchVoipToken":"wv"}')
  })
})

describe('relay client: a dead walkie token (410 gone)', () => {
  it('names the kind the relay dropped: the watch-voip token', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 410, body: { status: 'gone', tokenKind: 'watch-voip' } },
    ])
    const input = { relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'k', watchVoipToken: 'ab' }
    expect(await t.client.setWalkieTokens(input)).toEqual({ ok: false, reason: 'rejected', goneToken: 'watch-voip' })
  })

  it('a channel token kind is no longer known: an ordinary failure', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 410, body: { status: 'gone', tokenKind: 'pushtotalk' } },
    ])
    const result = await t.client.setWalkieTokens({ relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'k', watchVoipToken: 'ab' })
    expect(result.ok === false && result.goneToken).toBeFalsy()
  })

  it('a 410 that names no known kind is an ordinary failure', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 410, body: { status: 'gone', tokenKind: 'other' } },
    ])
    const result = await t.client.setWalkieTokens({ relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'k', watchVoipToken: 'ab' })
    expect(result.ok).toBe(false)
    expect(result.ok === false && result.goneToken).toBeFalsy()
  })
})

describe('relay client: the call token (planning#972)', () => {
  const PATH = `/api/v1/relay/devices/${REGISTERED.relayDeviceId}`

  it('PATCHes {voipToken} under an assertion over the raw body, and null withdraws it', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'ok' } },
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'ok' } },
    ])
    const input = { relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'KEY-ID+/=' }
    expect(await t.client.setVoipToken({ ...input, voipToken: 'ab12' })).toEqual({ ok: true, value: undefined })
    expect(await t.client.setVoipToken({ ...input, voipToken: null })).toEqual({ ok: true, value: undefined })
    const [, first, , second] = t.calls
    expect(first?.url).toBe(`${BASE}${PATH}`)
    expect(first?.init.method).toBe('PATCH')
    expect(first?.init.body).toBe('{"voipToken":"ab12"}')
    expect(second?.init.body).toBe('{"voipToken":null}')
    const canonical = canonicalAssertion({ method: 'PATCH', path: PATH, challenge: CHALLENGE, body: Buffer.from('{"voipToken":"ab12"}') })
    expect(t.hashes.assert[0]).toEqual(['KEY-ID+/=', b64Sha(canonical)])
    expect(first?.init.headers['x-relay-assertion']).toBe('ASSERTION==')
  })

  it('a device the relay gave up on is a rejection, not an authorization problem', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 403, body: { status: 'revoked' } },
    ])
    expect(await t.client.setVoipToken({ relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'k', voipToken: 'ab12' })).toEqual({
      ok: false,
      reason: 'rejected',
    })
  })
})

describe('relay client: the widget token (planning#1443)', () => {
  const PATH = `/api/v1/relay/devices/${REGISTERED.relayDeviceId}`

  it('PATCHes {widgetToken} under an assertion over the raw body, and null withdraws it', async () => {
    const t = setup([
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'ok' } },
      { status: 200, body: { challenge: CHALLENGE } },
      { status: 200, body: { status: 'ok' } },
    ])
    const input = { relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'KEY-ID+/=' }
    expect(await t.client.setWidgetToken({ ...input, widgetToken: 'cd34' })).toEqual({ ok: true, value: undefined })
    expect(await t.client.setWidgetToken({ ...input, widgetToken: null })).toEqual({ ok: true, value: undefined })
    const [, first, , second] = t.calls
    expect(first?.url).toBe(`${BASE}${PATH}`)
    expect(first?.init.method).toBe('PATCH')
    expect(first?.init.body).toBe('{"widgetToken":"cd34"}')
    expect(second?.init.body).toBe('{"widgetToken":null}')
    const canonical = canonicalAssertion({ method: 'PATCH', path: PATH, challenge: CHALLENGE, body: Buffer.from('{"widgetToken":"cd34"}') })
    expect(t.hashes.assert[0]).toEqual(['KEY-ID+/=', b64Sha(canonical)])
  })
})

/** Native code signs with the same App Attest key (Live Activity tokens): the relay refuses the assertion that comes second. */
describe('relay client: an assertion that lost the race', () => {
  const DEVICE = { relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'KEY-ID+/=' }
  const issued = (challenge: string) => ({ status: 200, body: { challenge } })
  const lost = { status: 401, body: { statusCode: 401, message: 'assertion refused', error: 'Unauthorized' } }

  it('signs a new challenge and sends the token again', async () => {
    const t = setup([issued(CHALLENGE), lost, issued('B'.repeat(43)), { status: 200, body: {} }])
    expect(await t.client.setVoipToken({ ...DEVICE, voipToken: 'cd34' })).toEqual({ ok: true, value: undefined })
    expect(t.calls.map((call) => call.init.headers['x-relay-challenge'])).toEqual([undefined, CHALLENGE, undefined, 'B'.repeat(43)])
    expect(t.calls[3]?.init.body).toBe(t.calls[1]?.init.body)
    expect(t.hashes.assert).toHaveLength(2)
  })

  it('does the same for a revoke', async () => {
    const t = setup([issued(CHALLENGE), lost, issued(CHALLENGE), { status: 200, body: {} }])
    expect(await t.client.revokeByAssertion(DEVICE)).toEqual({ ok: true, value: undefined })
  })

  it('tries once more, not forever', async () => {
    const t = setup([issued(CHALLENGE), lost, issued(CHALLENGE), lost, issued(CHALLENGE), { status: 200 }])
    expect(await t.client.updateToken({ ...DEVICE, apnsToken: 'ab12' })).toEqual({ ok: false, reason: 'unauthorized' })
    expect(t.calls).toHaveLength(4)
  })

  it('does not repeat any other refusal', async () => {
    for (const reply of [{ status: 401, body: { message: 'invalid or expired challenge' } }, { status: 401 }, { status: 403, body: { message: 'assertion refused' } }]) {
      const t = setup([issued(CHALLENGE), reply])
      expect(await t.client.updateToken({ ...DEVICE, apnsToken: 'ab12' })).toEqual({ ok: false, reason: 'unauthorized' })
      expect(t.calls).toHaveLength(2)
    }
  })
})

describe('relay client: the call token taken back (planning#1756)', () => {
  const DEVICE = { relayDeviceId: REGISTERED.relayDeviceId, appAttestKeyId: 'k' }

  it.each([204, 403, 410, 500])('sends the null and tells the status %i', async (status) => {
    const t = setup([{ status: 200, body: { challenge: CHALLENGE } }, { status }])
    expect(await t.client.withdrawVoipToken(DEVICE)).toBe(status)
    expect(t.calls[1]?.init.method).toBe('PATCH')
    expect(t.calls[1]?.init.body).toBe('{"voipToken":null}')
  })

  it('tells nothing when the relay cannot be asked', async () => {
    const t = setup([{ status: 404 }])
    expect(await t.client.withdrawVoipToken(DEVICE)).toBeNull()
  })
})
