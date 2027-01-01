/**
 * @vitest-environment jsdom
 *
 * A command of an app is sent now or not at all, and its failure says which (planning#1696): `not-sent`, `refused` or
 * `unknown`. Real connection, real SDK and socket client, faked socket.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCapClient, type KitCapClient, type KitCommandError } from '../kit-cap-client.js'
import { installFakeHub, mountOnHub, type FakeHub, type Rig } from './kit-wire-rig.js'

const PATH = 'lockControl.unlock'
const INPUT = { deviceId: 3 }

let hub: FakeHub
let rig: Rig
let client: KitCapClient

function App(): null {
  client = useCapClient()
  return null
}

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const sent = (): number => hub.received.filter((call) => call.path === PATH).length
const unlock = (opts?: { signal?: AbortSignal; deadlineMs?: number }): Promise<unknown> => client.mutate('lockControl', 'unlock', INPUT, opts)
/** The error a command ends with, never an unhandled one. */
const failureOf = (command: Promise<unknown>): Promise<KitCommandError> =>
  command.then(
    () => Promise.reject(new Error('the command succeeded')),
    (error: KitCommandError) => error,
  )

async function mounted(): Promise<void> {
  rig = mountOnHub(React.createElement(App))
  await vi.waitFor(() => expect(rig.connection().state).toBe('connected'))
}

beforeEach(async () => {
  hub = installFakeHub()
  await mounted()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useCapClient().mutate', () => {
  it.each(['callPass', 'answerCall', 'declineCall'])('never sends personalDeviceSelf.%s: a doorbell call belongs to the shell', async (method) => {
    const path = `personalDeviceSelf.${method}`
    hub.answer(path, () => ({ data: { status: 'ok' } }))
    const error = await failureOf(client.mutate('personalDeviceSelf', method, { deviceId: 1, installationId: 'i', callId: 'c' }))
    expect(error.failure).toBe('not-sent')
    await wait(50)
    expect(hub.received.map((call) => call.path)).not.toContain(path)
  })

  it.each(['registerPush', 'updatePush', 'unregisterPush'])('never sends personalDeviceApp.%s: the registration of the phone belongs to the shell', async (method) => {
    const path = `personalDeviceApp.${method}`
    hub.answer(path, () => ({ data: { ok: true } }))
    const error = await failureOf(client.mutate('personalDeviceApp', method, { deviceId: 1, installationId: 'i' }))
    expect(error.failure).toBe('not-sent')
    await wait(50)
    expect(hub.received.map((call) => call.path)).not.toContain(path)
  })

  it('never sends keychainAdmin.reveal: a stored secret is not read out to an app', async () => {
    const path = 'keychainAdmin.reveal'
    hub.answer(path, () => ({ data: { value: 'invented', version: 1 } }))
    const error = await failureOf(client.mutate('keychainAdmin', 'reveal', { ref: 'secret://demo/cluster/token' }))
    expect(error.failure).toBe('not-sent')
    await wait(50)
    expect(hub.received.map((call) => call.path)).not.toContain(path)
  })

  it('answers as before with no options', async () => {
    hub.answer(PATH, () => ({ data: { accepted: true } }))
    await expect(unlock()).resolves.toEqual({ accepted: true })
    await expect(client.mutate('lockControl', 'unlock', INPUT)).resolves.toEqual({ accepted: true })
    expect(sent()).toBe(2)
  })

  it('says `refused`, with the code, when the hub answers with an error', async () => {
    hub.answer(PATH, () => ({ error: 'FORBIDDEN' }))
    const error = await failureOf(unlock())
    expect(error.failure).toBe('refused')
    expect(error.code).toBe('FORBIDDEN')
    expect(error.message).toBe('hub says FORBIDDEN')
  })

  it('sends nothing for a signal already aborted', async () => {
    const stop = new AbortController()
    stop.abort()
    const error = await failureOf(unlock({ signal: stop.signal }))
    expect(error.failure).toBe('not-sent')
    await wait(50)
    expect(sent()).toBe(0)
  })

  it('says `unknown` for an abort after it left', async () => {
    hub.answer(PATH, () => 'silent')
    const stop = new AbortController()
    const command = failureOf(unlock({ signal: stop.signal }))
    await vi.waitFor(() => expect(sent()).toBe(1))
    stop.abort()
    expect((await command).failure).toBe('unknown')
  })

  it('says `unknown` at the deadline, and an answer after it changes nothing', async () => {
    hub.answer(PATH, () => 'silent')
    const settled = vi.fn()
    const command = unlock({ deadlineMs: 60 }).then(settled, (error: KitCommandError) => settled(error.failure))
    await act(async () => command)
    act(() => hub.answerLate(PATH, { accepted: true }))
    await wait(50)
    expect(settled.mock.calls).toEqual([['unknown']])
    expect(sent()).toBe(1)
  })

  it('says `unknown` when the link falls between the send and the answer, and never sends it again', async () => {
    hub.answer(PATH, () => 'silent')
    const command = failureOf(unlock())
    await vi.waitFor(() => expect(sent()).toBe(1))
    await act(async () => {
      hub.drop()
    })
    expect((await command).failure).toBe('unknown')
    await vi.waitFor(() => expect(rig.connection().state).toBe('connected'), { timeout: 8_000 })
    await wait(100)
    expect(sent()).toBe(1)
  }, 15_000)

  it('says `unknown` too after a call that does not go over the socket: the wire has other ids then', async () => {
    await act(async () => {
      await rig.connection().controller.getSystem()?.trpcClient.auth.getServerName.query().catch(() => undefined)
    })
    expect(hub.received.map((call) => call.path)).not.toContain('auth.getServerName')
    hub.answer(PATH, () => 'silent')
    const command = failureOf(unlock())
    await vi.waitFor(() => expect(sent()).toBe(1))
    await act(async () => {
      hub.drop()
    })
    expect((await command).failure).toBe('unknown')
  }, 15_000)

  it('says `not-sent` at the deadline with no link, and the command does not go when the link returns', async () => {
    await act(async () => {
      hub.reachable(false)
      hub.drop()
    })
    const error = await failureOf(unlock({ deadlineMs: 60 }))
    expect(error.failure).toBe('not-sent')
    hub.reachable(true)
    await vi.waitFor(() => expect(rig.connection().state).toBe('connected'), { timeout: 12_000 })
    await wait(100)
    expect(sent()).toBe(0)
  }, 20_000)

  it('says `not-sent` before there is a connection', async () => {
    cleanup()
    hub.reachable(false)
    rig = mountOnHub(React.createElement(App))
    vi.spyOn(rig.connection().controller, 'getSystem').mockReturnValue(null)
    const error = await failureOf(unlock())
    expect(error.failure).toBe('not-sent')
    expect(error.message).toBe('not connected')
  })
})
