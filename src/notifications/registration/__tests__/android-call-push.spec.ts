/** An Android phone's call registration, through the one coordinator (planning#1756). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AndroidCallHub, AndroidRegisterAnswer } from '../android-call-hub.js'
import { createAndroidCallHub } from '../android-call-hub.js'
import { createAndroidCallProvider, createAndroidCallSink, createCallPushUpkeep, type AndroidCallKit } from '../android-call-provider.js'
import { createRegistrationCoordinator, type RegistrationMeta, type RegistrationMetaStore, type RevokeEntry } from '../coordinator.js'

type Status = Awaited<ReturnType<AndroidCallKit['readAndroidCallPushStatus']>>

function world() {
  const state = {
    enabled: true,
    hubKey: 'hub-a',
    saved: ['hub-a', 'hub-b'],
    statuses: new Map<string, NonNullable<Status>>(),
    log: [] as string[],
    outcomes: [] as string[],
    answer: { ok: true, extensionCredential: { token: 'ext', expiresAt: 9e12 }, mediaBase: 'https://hub.example' } as AndroidRegisterAnswer,
    onHubRegister: async (): Promise<void> => undefined,
    update: 'ok' as 'ok' | 'refused' | 'unreachable',
    lines: [] as string[],
    now: 1_000,
  }
  const metas = new Map<string, RegistrationMeta>()
  let queue: readonly RevokeEntry[] = []
  const meta: RegistrationMetaStore = {
    load: async (k) => metas.get(k) ?? null,
    save: async (k, m) => void metas.set(k, m),
    remove: async (k) => void metas.delete(k),
    listHubKeys: async () => [...metas.keys()],
    loadToRevoke: async () => queue,
    saveToRevoke: async (next) => void (queue = next),
    loadLegacy: async () => null,
    saveLegacy: async () => undefined,
    removeLegacy: async () => undefined,
  }
  const kit: AndroidCallKit = {
    isAndroidCallPushAvailable: true,
    registerAndroidCallPush: async (input) => {
      state.log.push(`relay ${input.hubKey}`)
      return { reason: 'ok', relayDeviceId: 'r1', sendCredential: 'SEND-SECRET', publicKeyJwk: 'jwk', keyFingerprint: 'fp' }
    },
    confirmAndroidCallPush: async (hubKey, relayDeviceId, credential) => {
      state.log.push(`confirm ${hubKey} ${credential?.apiBaseUrl ?? 'none'}`)
      state.statuses.set(hubKey, {
        registered: true,
        relayDeviceId,
        keyFingerprint: 'fp',
        needsRegistration: false,
        hubUpdateNeeded: false,
        tokenPending: false,
        credentialExpiresAt: credential?.expiresAt ?? null,
      })
      return true
    },
    discardAndroidCallPush: async (hubKey) => void state.log.push(`discard ${hubKey}`),
    revokeAndroidCallPush: async (hubKey) => {
      state.log.push(`revoke ${hubKey}`)
      if (hubKey === 'all') state.statuses.clear()
      else state.statuses.delete(hubKey)
      return 'unreachable'
    },
    readAndroidCallPushStatus: async (hubKey) => state.statuses.get(hubKey) ?? null,
    setAndroidCallCredential: async () => true,
    acknowledgeAndroidCallHubUpdate: async (hubKey) => {
      state.log.push(`ack ${hubKey}`)
      const status = state.statuses.get(hubKey)
      if (status) state.statuses.set(hubKey, { ...status, hubUpdateNeeded: false })
    },
  }
  const load = async () => kit
  const calls: AndroidCallHub = {
    register: async (input) => {
      state.log.push(`hub ${input.platform} ${String(input.callPush)} ${input.extensionCredential ?? '-'}`)
      await state.onHubRegister()
      return state.answer
    },
    sayCallPush: async () => {
      state.log.push('updatePush')
      return state.update
    },
  }
  const identity = { installationId: async () => 'inst', describe: () => ({ platform: 'android' as const, kind: 'phone' as const, model: 'm', osName: 'Android', osVersion: '14', appVersion: '1.0' }) }
  const coordinator = createRegistrationCoordinator({
    resolveProvider: async () =>
      createAndroidCallProvider({
        kit: load,
        hub: {
          getPushRelayInfo: async () => ({ ok: true, value: { relayBaseUrl: 'https://relay.example', hubId: 'H' } }),
          ensureDevice: async () => ({ ok: true, value: 7 }),
          unregisterPush: async (id) => {
            state.log.push(`unregister ${id}`)
            return { ok: true, value: true }
          },
        },
        calls,
        identity,
        onOutcome: (_, outcome) => void state.outcomes.push(outcome),
      }),
    native: createAndroidCallSink(load),
    callPush: createCallPushUpkeep({ kit: load, calls: () => calls, installationId: identity.installationId }),
    meta,
    now: () => state.now,
    hubKey: () => state.hubKey,
    savedHubKeys: async () => state.saved,
    isEnabled: async () => state.enabled,
    readToken: async () => (state.enabled ? 'android-call-push' : null),
    appId: 'com.example.app',
    deviceName: () => 'Phone',
    onState: () => undefined,
    onError: (message, error) => void state.lines.push(`${message} ${String(error)}`),
    onInfo: (message, detail) => void state.lines.push(`${message} ${String(detail)}`),
  })
  return { state, coordinator, metas, queue: () => queue }
}

describe('an Android phone registers for calls', () => {
  let w: ReturnType<typeof world>
  beforeEach(() => {
    w = world()
  })
  const rings = (): boolean => w.state.statuses.has('hub-a')

  it('relay, then hub, then confirm with the hub credential; the send credential is kept nowhere', async () => {
    await expect(w.coordinator.sync()).resolves.toEqual({ kind: 'registered', deviceId: '7' })
    expect(w.state.log).toEqual(['relay hub-a', 'hub android true missing', 'confirm hub-a https://hub.example'])
    expect(w.metas.get('hub-a')?.hubId).toBe('H')
    expect(JSON.stringify([...w.metas.values(), w.queue(), w.state.lines])).not.toContain('SEND-SECRET')
    w.state.log.length = 0
    await w.coordinator.sync()
    expect(w.state.log).toEqual([])
  })

  it('a hub that refuses after the relay accepted: discarded, nothing rings', async () => {
    w.state.answer = { ok: false, reason: 'rejected', isTooOld: false }
    await expect(w.coordinator.sync()).resolves.toEqual({ kind: 'failed', reason: 'rejected' })
    expect(w.state.log.at(-1)).toBe('discard hub-a')
    expect(rings()).toBe(false)
    expect(w.state.outcomes).toEqual(['refused'])
  })

  it('interrupted between the relay and the hub: discarded, and the next pass registers', async () => {
    w.state.onHubRegister = async () => {
      throw new Error('cut')
    }
    await expect(w.coordinator.sync()).resolves.toMatchObject({ kind: 'failed' })
    expect(w.state.log.at(-1)).toBe('discard hub-a')
    w.state.onHubRegister = async () => undefined
    await expect(w.coordinator.sync()).resolves.toMatchObject({ kind: 'registered' })
  })

  it('an old hub: said as not supported, and the other hub still registers', async () => {
    const good = w.state.answer
    w.state.answer = { ok: false, reason: 'unsupported', isTooOld: true }
    await expect(w.coordinator.sync()).resolves.toEqual({ kind: 'not-registered' })
    expect(w.state.outcomes).toEqual(['hub-not-supported'])
    w.state.answer = good
    w.state.hubKey = 'hub-b'
    await expect(w.coordinator.sync()).resolves.toMatchObject({ kind: 'registered' })
  })

  it('another person signs in during the registration: nothing is confirmed', async () => {
    w.state.onHubRegister = () => w.coordinator.dropHub('hub-a')
    await w.coordinator.sync()
    expect(w.state.log.some((line) => line.startsWith('confirm'))).toBe(false)
    expect(rings()).toBe(false)
    expect(w.metas.size).toBe(0)
  })

  it('the switch goes off during the registration: nothing is confirmed', async () => {
    w.state.onHubRegister = async () => void (w.state.enabled = false)
    await w.coordinator.sync()
    expect(w.state.log.some((line) => line.startsWith('confirm'))).toBe(false)
    await w.coordinator.sync(true)
    expect(w.state.log).toContain('unregister 7')
  })

  it('sign-out offline: the phone stops ringing at once and the hub is owed the revoke', async () => {
    await w.coordinator.sync()
    await w.coordinator.dropHub('hub-a')
    expect(w.state.log.at(-1)).toBe('revoke hub-a')
    expect(w.metas.size).toBe(0)
    expect(w.queue()).toMatchObject([{ deviceId: '7', hubKey: 'hub-a' }])
  })

  it('the switch off revokes every hub', async () => {
    await w.coordinator.sync()
    w.state.enabled = false
    await w.coordinator.sync(true)
    expect(w.state.log).toContain('revoke all')
    expect(w.state.log).toContain('unregister 7')
  })

  it('an expired credential registers again and asks for a new one', async () => {
    await w.coordinator.sync()
    const status = w.state.statuses.get('hub-a')!
    w.state.statuses.set('hub-a', { ...status, credentialExpiresAt: 1 })
    w.state.now += 7 * 24 * 3600_000
    w.state.log.length = 0
    await w.coordinator.sync()
    expect(w.state.log).toContain('hub android true missing')
  })

  it('a registration the relay dropped is made again', async () => {
    await w.coordinator.sync()
    w.state.statuses.set('hub-a', { ...w.state.statuses.get('hub-a')!, needsRegistration: true })
    w.state.log.length = 0
    await w.coordinator.sync()
    expect(w.state.log[0]).toBe('relay hub-a')
  })

  it.each([
    ['ok', ['updatePush', 'ack hub-a']],
    ['unreachable', ['updatePush']],
    ['refused', ['updatePush', 'relay hub-a']],
  ] as const)('a new relay token, the hub answering %s', async (answer, expected) => {
    await w.coordinator.sync()
    w.state.statuses.set('hub-a', { ...w.state.statuses.get('hub-a')!, hubUpdateNeeded: true })
    w.state.update = answer
    w.state.log.length = 0
    await w.coordinator.sync()
    expect(w.state.log.slice(0, 2)).toEqual(expected)
  })
})

describe('what the hub answers an Android phone', () => {
  const failing = (data: Record<string, unknown>) =>
    createAndroidCallHub(() => ({
      personalDeviceApp: {
        registerPush: { mutate: vi.fn(() => Promise.reject(Object.assign(new Error('no'), { data }))) },
        updatePush: { mutate: vi.fn(() => Promise.reject(Object.assign(new Error('no'), { data }))) },
      },
    }))
  const input = { deviceId: 7, installationId: 'i', platform: 'android', appId: 'a', environment: 'production', publicKeyJwk: 'k', keyFingerprint: 'f', relay: { relayDeviceId: 'r', sendCredential: 's' } } as const

  it('a hub that refuses the platform as bad input is too old for it', async () => {
    await expect(failing({ code: 'BAD_REQUEST' }).register(input)).resolves.toEqual({ ok: false, reason: 'unsupported', isTooOld: true })
  })

  it('platform-mismatch is a refusal: the phone registers again', async () => {
    const hub = failing({ code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.push-platform-mismatch' } })
    await expect(hub.sayCallPush(7, 'i')).resolves.toBe('refused')
  })
})
