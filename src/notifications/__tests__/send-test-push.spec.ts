import { CommandOutcomeUnknownError } from '@dominevo/sdk'
import { describe, expect, it, vi } from 'vitest'

import { sendSelfTestPush, type SelfTestPushDeps } from '../send-test-push.js'
import type { TestPushInput, TestPushResult } from '../test-push.js'

function deps(over: Partial<SelfTestPushDeps> = {}): SelfTestPushDeps & { readonly call: ReturnType<typeof vi.fn<(input: TestPushInput) => Promise<TestPushResult>>> } {
  const call = vi.fn<(input: TestPushInput) => Promise<TestPushResult>>(async () => ({ status: 'sent' }) as TestPushResult)
  return { own: async () => ({ deviceId: 7, installationId: 'inst-secret' }), ...over, call } as SelfTestPushDeps & { readonly call: typeof call }
}

describe('sendSelfTestPush', () => {
  it('fills in this phone\'s deviceId and installationId, and the caller supplies only kinds and camera', async () => {
    const d = deps()
    const outcome = await sendSelfTestPush({ kinds: ['video', 'image'], cameraDeviceId: 12 }, d)
    expect(outcome.kind).toBe('done')
    expect(d.call).toHaveBeenCalledWith({ deviceId: 7, installationId: 'inst-secret', mediaKinds: ['image', 'video'], cameraDeviceId: 12 })
  })

  it('sends the plain push when no kind is picked', async () => {
    const d = deps()
    await sendSelfTestPush({ kinds: [], cameraDeviceId: null }, d)
    expect(d.call).toHaveBeenCalledWith({ deviceId: 7, installationId: 'inst-secret' })
  })

  it('says why it did not send, and never calls the hub', async () => {
    const noHub = deps({ own: async () => 'no-hub' })
    expect(await sendSelfTestPush({ kinds: [], cameraDeviceId: null }, noHub)).toEqual({ kind: 'error', key: 'v2.testPush.notConnected' })
    const unregistered = deps({ own: async () => 'not-registered' })
    expect(await sendSelfTestPush({ kinds: [], cameraDeviceId: null }, unregistered)).toEqual({ kind: 'error', key: 'v2.testPush.notRegistered' })
    expect(noHub.call).not.toHaveBeenCalled()
    expect(unregistered.call).not.toHaveBeenCalled()
  })

  it('a hub call that throws is an error outcome, not an exception', async () => {
    const d = deps()
    d.call.mockRejectedValueOnce(new Error('boom'))
    expect(await sendSelfTestPush({ kinds: [], cameraDeviceId: null }, d)).toEqual({ kind: 'error', key: 'v2.testPush.status.failed' })
  })

  it('a push with no answer may have been sent: it is not called a failure', async () => {
    const d = deps()
    d.call.mockRejectedValueOnce(new CommandOutcomeUnknownError())
    expect(await sendSelfTestPush({ kinds: [], cameraDeviceId: null }, d)).toEqual({ kind: 'error', key: 'v2.commandError.outcomeUnknown' })
  })
})
