import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ module: null as null | Record<string, ReturnType<typeof vi.fn>> }))
vi.mock('expo', () => ({ requireOptionalNativeModule: (name: string) => (name === 'PushKitCallPush' ? native.module : null) }))

const load = async () => {
  vi.resetModules()
  return await import('../android-call-push')
}

const INPUT = { hubKey: 'home', relayBaseUrl: 'https://relay.example.com', appId: 'com.example.app', hubId: null }

describe('the Android call pushes without their native module (iPhone, web, an older build)', () => {
  beforeEach(() => {
    native.module = null
  })

  it('answers "not supported" and holds nothing', async () => {
    const kit = await load()
    expect(kit.isAndroidCallPushAvailable).toBe(false)
    expect(await kit.readAndroidCallPushReadiness()).toEqual({
      reason: 'not-supported',
      notificationsAllowed: false,
      fullScreenAllowed: false,
    })
    expect(await kit.registerAndroidCallPush(INPUT)).toEqual({ reason: 'not-supported' })
    expect(await kit.confirmAndroidCallPush('home', 'row1', null)).toBe(false)
    expect(await kit.readAndroidCallPushStatus('home')).toBeNull()
    expect(await kit.revokeAndroidCallPush('all')).toBe('ok')
    expect(await kit.refreshAndroidCallPush()).toBe('not-supported')
  })
})

describe('the Android call pushes', () => {
  it('passes the registration to native in its order, and reads the answer as a closed set', async () => {
    const register = vi.fn().mockResolvedValue({
      reason: 'ok',
      relayDeviceId: 'row1',
      sendCredential: 'send1',
      publicKeyJwk: '{}',
      keyFingerprint: 'fp',
    })
    native.module = { register }
    const kit = await load()
    expect(await kit.registerAndroidCallPush({ ...INPUT, appVersion: '1.0' })).toEqual({
      reason: 'ok',
      relayDeviceId: 'row1',
      sendCredential: 'send1',
      publicKeyJwk: '{}',
      keyFingerprint: 'fp',
    })
    expect(register).toHaveBeenCalledWith('home', 'https://relay.example.com', 'com.example.app', null, '1.0')
  })

  it('reads a word it does not know, or an "ok" that lacks a value, as refused', async () => {
    native.module = { register: vi.fn().mockResolvedValueOnce({ reason: 'later' }).mockResolvedValueOnce({ reason: 'ok' }) }
    const kit = await load()
    expect(await kit.registerAndroidCallPush(INPUT)).toEqual({ reason: 'refused' })
    expect(await kit.registerAndroidCallPush(INPUT)).toEqual({ reason: 'refused' })
  })

  it('spreads the credential, and revokes every hub with a null key', async () => {
    const confirm = vi.fn().mockResolvedValue(true)
    const revoke = vi.fn().mockResolvedValue('unreachable')
    native.module = { confirm, revoke }
    const kit = await load()
    await kit.confirmAndroidCallPush('home', 'row1', { apiBaseUrl: 'https://h', token: 't', expiresAt: 5 })
    expect(confirm).toHaveBeenCalledWith('home', 'row1', 'https://h', 't', 5)
    expect(await kit.revokeAndroidCallPush('all')).toBe('unreachable')
    expect(revoke).toHaveBeenCalledWith(null)
  })
})
