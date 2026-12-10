import { describe, expect, it } from 'vitest'
import { createHubPushApi } from '../hub-push-calls.js'
import { createHubRelayProvider } from '../hub-relay-provider.js'

/**
 * The error shapes the hub really answers with (planning#1117): a provider's `userError('personal-device.<reason>')`
 * is not mapped to a 4xx, so it arrives as INTERNAL_SERVER_ERROR with the domain code in `data.i18n.code` and the
 * English text as message; the same code can ride a FORBIDDEN. A hub fault carries no domain code.
 */
function trpcError(code: string, message: string, i18nCode?: string): Error {
  const data = { code, httpStatus: code === 'FORBIDDEN' ? 403 : 500, ...(i18nCode === undefined ? {} : { i18n: { code: i18nCode } }) }
  return Object.assign(new Error(message), { data, shape: { data } })
}

function confirm(thrown: unknown) {
  const client = {
    personalDeviceApp: {
      updatePush: {
        mutate: async () => {
          throw thrown
        },
      },
    },
  }
  const provider = createHubRelayProvider({
    hub: createHubPushApi(client),
    attest: { keyId: async () => 'k', attest: async () => 'a', assert: async () => 'b' },
    fetch: async () => ({ status: 200, json: async () => ({}) }),
    identity: {
      installationId: async () => 'install-1',
      describe: () => ({ kind: 'phone', model: '', osName: '', osVersion: '', appVersion: '' }),
    },
    onError: () => undefined,
  })
  return provider.confirmOwnership({ deviceId: '7' }, 'apns-1')
}

describe('confirmOwnership classifies what the hub answered', () => {
  it.each([
    ['not-found', trpcError('INTERNAL_SERVER_ERROR', 'Personal device not found', 'personal-device.not-found')],
    ['not-owner', trpcError('INTERNAL_SERVER_ERROR', 'This device belongs to another user', 'personal-device.not-owner')],
    ['not-owner as FORBIDDEN', trpcError('FORBIDDEN', 'This device belongs to another user', 'personal-device.not-owner')],
    [
      'installation-mismatch',
      trpcError('INTERNAL_SERVER_ERROR', 'registered for another installation', 'personal-device.installation-mismatch'),
    ],
    ['push-not-registered', trpcError('INTERNAL_SERVER_ERROR', 'no push registration', 'personal-device.push-not-registered')],
  ])('%s is a refusal: not ours', async (_name, error) => {
    expect(await confirm(error)).toEqual({ ok: false, reason: 'rejected' })
  })

  it.each([
    ['a server fault', trpcError('INTERNAL_SERVER_ERROR', 'boom')],
    ['a timeout', trpcError('TIMEOUT', 'Request timed out')],
    ['too many requests', trpcError('TOO_MANY_REQUESTS', 'slow down')],
    ['a cap-route error (node offline)', Object.assign(trpcError('INTERNAL_SERVER_ERROR', 'no route'), { data: { code: 'INTERNAL_SERVER_ERROR', capRouteReason: 'node-offline' } })],
    ['a coded error that is not an ownership refusal', trpcError('INTERNAL_SERVER_ERROR', 'bad key', 'personal-device.push-key-invalid')],
    ['no network', new TypeError('Network request failed')],
  ])('%s decides nothing: unreachable', async (_name, error) => {
    expect(await confirm(error)).toEqual({ ok: false, reason: 'unreachable' })
  })

  it('an unauthorized session decides nothing either', async () => {
    expect(await confirm(trpcError('UNAUTHORIZED', 'Not signed in'))).toEqual({ ok: false, reason: 'unauthorized' })
  })

  it('an accepted update is ours', async () => {
    const provider = createHubRelayProvider({
      hub: createHubPushApi({ personalDeviceApp: { updatePush: { mutate: async () => ({ ok: true }) } } }),
      attest: { keyId: async () => 'k', attest: async () => 'a', assert: async () => 'b' },
      fetch: async () => ({ status: 200, json: async () => ({}) }),
      identity: { installationId: async () => 'i', describe: () => ({ kind: 'phone', model: '', osName: '', osVersion: '', appVersion: '' }) },
      onError: () => undefined,
    })
    expect(await provider.confirmOwnership({ deviceId: '7' }, 'apns-1')).toEqual({ ok: true })
  })
})
