/**
 * @vitest-environment jsdom
 *
 * `useKitAi()` in the tree (host API 27, planning#1520): the contract's shape, the one owner behind every mounted
 * hook, and the frame's life (hidden, unmounted, another person) ending the runs of that frame.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../app/i18n.js'
import { shouldShip } from '../../lib/logger.js'
import type { AiShellEngines } from '../kit-ai-engines.js'
import type { KitAiSchema } from '../kit-ai-hub.js'
import { AI_LOG_SCOPE, assistantPageOffered, kitAiEngines, kitAiShell, useKitAi } from '../kit-ai.js'
import type { AiGenerateInput, AiRequirement } from '../kit-ai-types.js'
import { KitFrameContext } from '../kit-frame.js'
import { deviceReady, fakeDeviceEngine, flush, pretend, type FakeDeviceEngine, type FakeServes } from './kit-ai-fakes.js'

interface Signed {
  readonly id: string
}
interface Control {
  server: Signed | null
  me: Signed | undefined
  loads: number
  /** What the shipped constant `ASSISTANT_PAGE_LISTED` reads as. */
  listed: boolean
  made: AiShellEngines<KitAiSchema> | null
  readonly data: Map<string, string>
  readonly pushed: unknown[]
}

const ctl = vi.hoisted((): Control => ({ server: null, me: undefined, loads: 0, listed: true, made: null, data: new Map(), pushed: [] }))

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: ctl.server }) }))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ data: ctl.me }) }))
vi.mock('../../app/kv-async-storage.js', () => ({
  asyncKvStore: {
    getItem: async (k: string) => ctl.data.get(k) ?? null,
    setItem: async (k: string, v: string) => void ctl.data.set(k, v),
    removeItem: async (k: string) => void ctl.data.delete(k),
  },
}))
vi.mock('expo-router', () => ({ router: { push: (href: unknown) => void ctl.pushed.push(href) } }))
// The page is listed in this file unless a test says otherwise: the frame's life needs an assistant that runs.
vi.mock('../../screens/settings/settings-pages.js', async (original) => ({
  ...(await original<typeof import('../../screens/settings/settings-pages.js')>()),
  get ASSISTANT_PAGE_LISTED() {
    return ctl.listed
  },
}))
vi.mock('../kit-ai-engines.js', () => ({
  assembleAiEngines: (): AiShellEngines<KitAiSchema> => {
    ctl.loads += 1
    return ctl.made ?? { engines: [], subscribe: () => () => undefined, use: () => undefined, dispose: () => undefined }
  },
}))

const WANT: AiRequirement = { task: 'generate', languages: ['de'] }
const ASK: AiGenerateInput = { prompt: 'Wo ist das Paket', languages: ['de'] }
const MEMBERS = ['availability', 'chat', 'chatChoices', 'generate', 'openSettings', 'requestConsent', 'revision', 'stream', 'structured', 'translate']

let devices: readonly FakeDeviceEngine[] = []

/**
 * The owner is one for the whole file, and it keeps a one-at-a-time engine taken until the ENGINE's run settled:
 * a cancelled fake run is settled here, or the next test would be told `busy`.
 */
function settleEngines(): void {
  for (const device of devices) for (const run of device.runs.generate) run.finish({ status: 'cancelled' })
  devices = []
}

function useDevice(serves: FakeServes = {}): FakeDeviceEngine {
  const device = fakeDeviceEngine('device-model', deviceReady(), serves)
  devices = [...devices, device]
  // The fake's schema type is its own; the engine never reads a schema here.
  ctl.made = { engines: [pretend(device.engine)], subscribe: () => () => undefined, use: () => undefined, dispose: () => undefined }
  return device
}

function signIn(server = 'hub-a', user = 'alice'): void {
  ctl.server = { id: server }
  ctl.me = { id: user }
}

interface FrameProps {
  readonly children: React.ReactNode
}

function frame(visible: () => boolean) {
  const Wrapper = ({ children }: FrameProps) => React.createElement(KitFrameContext.Provider, { value: { appId: 'p', visible: visible() } }, children)
  Wrapper.displayName = 'InFrame'
  return Wrapper
}
const shown = frame(() => true)

async function settle(): Promise<void> {
  await act(async () => {
    await flush()
  })
}

afterEach(async () => {
  cleanup()
  settleEngines()
  await flush()
  kitAiShell().stop()
  kitAiShell().setPerson(null)
  ctl.server = null
  ctl.me = undefined
  ctl.loads = 0
  ctl.listed = true
  ctl.made = null
  ctl.data.clear()
  ctl.pushed.length = 0
})

describe('useKitAi', () => {
  it('returns exactly the contract, and loads nothing until a hook is mounted', async () => {
    expect(ctl.loads).toBe(0)
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    expect(Object.keys(view.result.current).sort()).toEqual(MEMBERS)
    expect(typeof view.result.current.revision).toBe('number')
    expect(ctl.loads).toBe(1)
  })

  it('never throws and offers nothing where no engine exists', async () => {
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    const ai = view.result.current
    expect(ai.availability(WANT)).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(await ai.generate(ASK).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    expect(await ai.translate({ texts: ['Hallo'], from: 'de', to: 'it' }).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    expect(await ai.requestConsent(WANT)).toBe('declined')
  })

  it('names this device in the person’s language in the list of who may answer a chat', async () => {
    signIn()
    useDevice({ chat: true })
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    expect(view.result.current.chatChoices({ task: 'chat', languages: ['de'] })).toEqual([])
    await settle()
    const labels = () => view.result.current.chatChoices({ task: 'chat', languages: ['de'] }).flatMap((group) => group.choices.map((choice) => choice.label))
    await act(async () => void (await i18n.changeLanguage('en')))
    expect(labels()).toEqual(['This phone'])
    await act(async () => void (await i18n.changeLanguage('it')))
    expect(labels()).toEqual(['Questo telefono'])
  })

  it('is unknown until the hub and the person are both known, then follows the revision', async () => {
    useDevice()
    ctl.server = { id: 'hub-a' }
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    expect(view.result.current.availability(WANT)).toEqual({ state: 'unknown' })
    const before = view.result.current.revision
    ctl.me = { id: 'alice' }
    view.rerender()
    await settle()
    expect(view.result.current.revision).toBeGreaterThan(before)
    expect(view.result.current.availability(WANT)).toMatchObject({ state: 'available', reach: 'device' })
  })

  it('starts the assistant again for a hook still mounted after the shell stopped it', async () => {
    useDevice()
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    expect(view.result.current.availability(WANT)).toMatchObject({ state: 'available', reach: 'device' })
    const before = view.result.current.revision
    act(() => kitAiShell().stop())
    await settle()
    expect(ctl.loads).toBe(2)
    expect(view.result.current.revision).toBeGreaterThan(before)
    expect(view.result.current.availability(WANT)).toMatchObject({ state: 'available', reach: 'device' })
  })

  it('has one owner for two apps: the engines load once and the second app is told busy', async () => {
    const device = useDevice()
    signIn()
    const first = renderHook(() => useKitAi(), { wrapper: shown })
    const second = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    expect(ctl.loads).toBe(1)
    const held = first.result.current.generate(ASK)
    expect(await second.result.current.generate(ASK).result).toEqual({ status: 'busy' })
    device.runs.generate[0]?.finish({ status: 'done', value: { text: 'Im Flur', truncated: false } })
    expect(await held.result).toMatchObject({ status: 'done', reach: 'device' })
  })

  it('hands a chat to the engine’s chat, its words to the listener and its answer to the app', async () => {
    const device = useDevice({ chat: true })
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    const heard: string[] = []
    const turns = [{ role: 'person' as const, text: 'Wo ist das Paket' }]
    const run = view.result.current.chat({ turns, languages: ['de'], onProgress: (progress) => void heard.push(`${progress.phase}:${progress.text}`) })
    expect(device.runs.chat).toHaveLength(1)
    expect(device.runs.total()).toBe(1)
    device.runs.chat[0]?.request.onText('Im')
    device.runs.chat[0]?.finish({ status: 'done', value: { text: 'Im Flur', truncated: false } })
    expect(await run.result).toEqual({ status: 'done', reach: 'device', text: 'Im Flur', truncated: false, droppedTurns: 0 })
    expect(heard).toEqual(['thinking:', 'writing:Im', 'writing:Im Flur'])
  })

  it('cancels the runs of a frame that is hidden, and a hidden frame starts none', async () => {
    const device = useDevice()
    signIn()
    let visible = true
    const view = renderHook(() => useKitAi(), { wrapper: frame(() => visible) })
    await settle()
    const run = view.result.current.generate(ASK)
    visible = false
    act(() => view.rerender())
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(device.runs.generate[0]?.cancels()).toBe(1)
    expect(await view.result.current.generate(ASK).result).toEqual({ status: 'cancelled' })
    expect(await view.result.current.requestConsent(WANT)).toBe('declined')
    expect(device.runs.total()).toBe(1)
  })

  it('cancels the runs of a frame that unmounts, and what it left behind answers without throwing', async () => {
    const device = useDevice()
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    const ai = view.result.current
    const run = ai.generate(ASK)
    view.unmount()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(device.runs.generate[0]?.cancels()).toBe(1)
    expect(await ai.generate(ASK).result).toEqual({ status: 'cancelled' })
    expect(ai.availability(WANT)).toEqual({ state: 'unknown' })
    expect(await ai.requestConsent(WANT)).toBe('declined')
  })

  it('cancels every run when another person signs in or the hub changes', async () => {
    for (const change of [() => signIn('hub-a', 'bob'), () => signIn('hub-b', 'alice')]) {
      const device = useDevice()
      signIn()
      const view = renderHook(() => useKitAi(), { wrapper: shown })
      await settle()
      const run = view.result.current.generate(ASK)
      change()
      act(() => view.rerender())
      expect(await run.result).toEqual({ status: 'cancelled' })
      expect(device.runs.generate[0]?.cancels()).toBe(1)
      view.unmount()
      settleEngines()
      await flush()
      kitAiShell().stop()
    }
  })
})

describe('while the Assistant page is not offered', () => {
  it('assembles no engine and tells an app nothing is supported, even on a device that has a ready model', async () => {
    ctl.listed = false
    useDevice()
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    const ai = view.result.current
    expect(ctl.loads).toBe(0)
    expect(kitAiShell().snapshots()).toEqual([])
    expect(ai.availability(WANT)).toEqual({ state: 'unavailable', reason: 'not-supported' })
    expect(await ai.generate(ASK).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    expect(await ai.requestConsent(WANT)).toBe('declined')
    expect(devices[0]?.runs.generate).toEqual([])
  })

  it('the same device answers once the page is listed', async () => {
    useDevice()
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    await settle()
    expect(ctl.loads).toBe(1)
    expect(kitAiShell().snapshots()).toHaveLength(1)
    expect(view.result.current.availability(WANT).state).not.toBe('unavailable')
  })

  it('the gate is the answer the page gives', () => {
    expect(kitAiEngines(false).engines).toEqual([])
    expect(ctl.loads).toBe(0)
    kitAiEngines(true)
    expect(ctl.loads).toBe(1)
  })
})

describe('openSettings', () => {
  it('opens nothing while the Assistant page is not offered', async () => {
    ctl.listed = false
    signIn()
    const view = renderHook(() => useKitAi(), { wrapper: shown })
    expect(() => view.result.current.openSettings()).not.toThrow()
    expect(ctl.pushed).toEqual([])
  })

  it('opens the page for the app on screen, and nothing for one that is hidden', async () => {
    signIn()
    let visible = true
    const view = renderHook(() => useKitAi(), { wrapper: frame(() => visible) })
    const kept = view.result.current.openSettings
    kept()
    expect(ctl.pushed).toHaveLength(1)
    visible = false
    view.rerender()
    // A hidden app may still hold the function of an earlier render.
    kept()
    view.result.current.openSettings()
    expect(ctl.pushed).toHaveLength(1)
  })

  it('is offered only once the page is listed', () => {
    expect(assistantPageOffered('ios', false)).toBe(false)
    expect(assistantPageOffered('web', false)).toBe(false)
    expect(assistantPageOffered('ios', true)).toBe(true)
  })
})

it('the assistant scope ships at info with debug mode off', () => {
  expect(AI_LOG_SCOPE).toBe('ai')
  expect(shouldShip('info', AI_LOG_SCOPE, false)).toBe(true)
})
