/** A certificate sign-in that was not asked, or not answered, refuses nothing (planning#1756). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { asyncKvStore } from '../../app/kv-async-storage.js'
import { secureKvStore } from '../../app/kv-secure-storage.js'
import { ServerStore } from '../../connection/server-store.js'
import type { DeviceLoginOutcome } from '../device-session.js'

const h = vi.hoisted(() => ({ login: async (): Promise<unknown> => null }))
vi.mock('../device-session.js', () => ({ loginWithCertificate: () => h.login(), renewIfDue: async () => undefined }))
vi.mock('../deps.js', () => ({ deviceCertDeps: {} }))
vi.mock('../device-notice-store.js', () => ({ useDeviceNotice: { getState: () => ({ setDisconnected: () => undefined }) } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn() } }))

const { signInWithDeviceCertificate } = await import('../device-sign-in.js')

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
const server = { id: 'a', label: 'a', serverUrl: 'https://hub.test' }

async function unanswered(timeoutMs?: number): Promise<boolean> {
  let told = false
  await signInWithDeviceCertificate(store, server, async () => true, timeoutMs, () => {
    told = true
  })
  return told
}
const answers = (outcome: DeviceLoginOutcome): void => {
  h.login = async () => outcome
}

beforeEach(() => answers({ status: 'none' }))

describe('signInWithDeviceCertificate with no answer', () => {
  it('a hub that cannot be reached, a cooling-down sign-in, a hang and a failure are no answer', async () => {
    answers({ status: 'unreachable', message: 'x' })
    expect(await unanswered()).toBe(true)
    answers({ status: 'none', cooling: true })
    expect(await unanswered()).toBe(true)
    h.login = () => new Promise(() => undefined)
    expect(await unanswered(5)).toBe(true)
    h.login = async () => {
      throw new Error('boom')
    }
    expect(await unanswered()).toBe(true)
  })

  it('a refusal that is not for good is no answer', async () => {
    for (const reason of ['rate-limited', 'bad-nonce', 'superseded']) {
      answers({ status: 'refused', reason })
      expect(await unanswered(), reason).toBe(true)
    }
  })

  it('no certificate, a definitive refusal and a disconnected device are answers', async () => {
    expect(await unanswered()).toBe(false)
    answers({ status: 'refused', reason: 'revoked' })
    expect(await unanswered()).toBe(false)
    answers({ status: 'disconnected', reason: 'x' })
    expect(await unanswered()).toBe(false)
  })
})
