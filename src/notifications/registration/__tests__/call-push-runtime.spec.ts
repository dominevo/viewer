/** What the runtime asks of an Android phone's call pushes: at start, and when a hub is removed (planning#1756). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  steps: [] as string[],
  status: null as null | { hubUpdateNeeded: boolean; needsRegistration: boolean },
}))
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('expo-constants', () => ({ default: { expoConfig: { android: { package: 'app.test' } } } }))
vi.mock('../../push-token.js', () => ({ fetchAndStorePushToken: vi.fn(), getNotificationsEnabled: vi.fn(), getPushToken: vi.fn() }))
vi.mock('../../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('../../../../modules/push-kit/src/android-call-push.js', () => ({
  isAndroidCallPushAvailable: true,
  refreshAndroidCallPush: async () => void h.steps.push('refresh'),
  readAndroidCallPushStatus: async (hubKey: string) => {
    h.steps.push(`status ${hubKey}`)
    return h.status
  },
  revokeAndroidCallPush: async (hubKey: string) => void h.steps.push(`revoke ${hubKey}`),
}))

const { bindPushHubClient, refreshDoorbellCalls, revokeAllDoorbellCalls, revokePushForRemovedHub } = await import('../runtime.js')

describe('refreshDoorbellCalls', () => {
  beforeEach(() => {
    h.steps.length = 0
    h.status = null
    bindPushHubClient(null)
  })

  it('drains what native owes with no hub bound', async () => {
    await refreshDoorbellCalls()
    expect(h.steps).toEqual(['refresh'])
  })

  it('then asks the bound hub slot what it is owed', async () => {
    bindPushHubClient(() => null, 'hub-a')
    h.status = { hubUpdateNeeded: false, needsRegistration: false }
    await refreshDoorbellCalls()
    expect(h.steps).toEqual(['refresh', 'status hub-a'])
  })

  it('the switch going off revokes every hub', async () => {
    await revokeAllDoorbellCalls()
    expect(h.steps).toEqual(['revoke all'])
  })

  it('a removed hub loses its own registration and no other', async () => {
    await revokePushForRemovedHub('hub-b')
    expect(h.steps.filter((step) => step.startsWith('revoke'))).toEqual(['revoke hub-b'])
  })
})
