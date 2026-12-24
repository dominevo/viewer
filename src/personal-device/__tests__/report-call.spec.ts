/** How the answers of `personalDeviceApp.report` are told apart: only `invalid` may ever cost a position. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPersonalDeviceHubApi, type ReportInput } from '../hub-calls.js'

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const input: ReportInput = { deviceId: 7, installationId: 'inst', at: 1 }
const hubAnswering = (mutate: () => Promise<unknown>) => createPersonalDeviceHubApi({ personalDeviceApp: { report: { mutate } } })
const refusal = (data: object): Error => Object.assign(new Error('refused'), { data })

afterEach(() => {
  vi.useRealTimers()
})

describe('report', () => {
  it.each([
    ['a malformed call', refusal({ code: 'BAD_REQUEST' }), 'invalid'],
    ['another person', refusal({ code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } }), 'not-mine'],
    ['another installation', refusal({ code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.installation-mismatch' } }), 'not-mine'],
    ['a restarting hub', refusal({ code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-found' } }), 'rejected'],
    ['a server error', refusal({ code: 'INTERNAL_SERVER_ERROR' }), 'rejected'],
    ['no answer', new Error('socket closed'), 'unreachable'],
  ])('%s', async (_name, error, reason) => {
    expect(await hubAnswering(() => Promise.reject(error)).report(input)).toMatchObject({ ok: false, reason })
  })

  it('a reason this app does not know is still an answer', async () => {
    const api = hubAnswering(async () => ({ accepted: false, reason: 'trail-not-recorded' }))
    expect(await api.report(input)).toEqual({ ok: true, value: { accepted: false, reason: 'trail-not-recorded' } })
  })

  it('a call that never settles ends as unreachable, so it cannot hold the later ones', async () => {
    vi.useFakeTimers()
    const answer = hubAnswering(() => new Promise(() => undefined)).report(input)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await answer).toMatchObject({ ok: false, reason: 'unreachable' })
  })
})
