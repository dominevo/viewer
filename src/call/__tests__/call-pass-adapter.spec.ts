import { describe, expect, it, vi } from 'vitest'

import { askCallPass, type CallPassAsking } from '../call-pass-ask.js'

const OK = { status: 'ok', deviceId: 7, talk: true, token: 'pass-token', expiresAt: 1_000, hubBase: 'https://hub.example' }

function asking(mutate: (input: unknown) => Promise<unknown>, over: Partial<CallPassAsking> = {}): CallPassAsking {
  return {
    client: () => ({ personalDeviceSelf: { callPass: { mutate } } }),
    deviceIdFor: async () => 42,
    installationId: async () => 'install-1',
    ...over,
  }
}

const input = { callId: 'c1', serverId: 'hub-a' }

describe('askCallPass', () => {
  it('asks with the phone ids of that hub and takes the pass', async () => {
    const mutate = vi.fn(async () => OK)
    await expect(askCallPass(input, asking(mutate))).resolves.toEqual(OK)
    expect(mutate.mock.calls[0]).toContainEqual({ deviceId: 42, installationId: 'install-1', callId: 'c1' })
  })

  it.each(['unknown', 'no-access', 'camera-gone', 'camera-disabled', 'unavailable'])('keeps the refusal %s', async (reason) => {
    await expect(askCallPass(input, asking(async () => ({ status: 'refused', reason })))).resolves.toEqual({ status: 'refused', reason })
  })

  it('reads a hub without the method as not supported', async () => {
    const missing = Object.assign(new Error('No procedure found on path "personalDeviceSelf.callPass"'), { data: { code: 'NOT_FOUND' } })
    await expect(askCallPass(input, asking(() => Promise.reject(missing)))).resolves.toEqual({ status: 'not-supported' })
  })

  it.each([
    null,
    'ok',
    { status: 'ok', deviceId: 7, talk: true, token: '', expiresAt: 1 },
    { status: 'ok', deviceId: 7, talk: true, expiresAt: 1 },
    { status: 'refused', reason: 'because' },
  ])('takes no pass from a malformed answer (%j)', async (answer) => {
    await expect(askCallPass(input, asking(async () => answer))).resolves.toEqual({ status: 'unreachable' })
  })

  it('asks nothing while the app is not connected to that hub or has no registration there', async () => {
    const mutate = vi.fn(async () => OK)
    await expect(askCallPass(input, asking(mutate, { client: () => null }))).resolves.toEqual({ status: 'unreachable' })
    await expect(askCallPass(input, asking(mutate, { deviceIdFor: async () => null }))).resolves.toEqual({ status: 'unreachable' })
    expect(mutate).not.toHaveBeenCalled()
  })

  it('never throws, so nothing of an answer reaches a log', async () => {
    await expect(askCallPass(input, asking(() => Promise.reject(new Error('socket'))))).resolves.toEqual({ status: 'unreachable' })
  })
})
