/**
 * @vitest-environment jsdom
 *
 * The speech hooks on a native platform, over a recording engine: what a hook stops when its frame is hidden or
 * unmounted, what a stale reference does, and that one hook never stops another's speech (planning#1466).
 */
import { act, cleanup, render, renderHook } from '@testing-library/react'
import React, { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { KitFrameContext } from '../kit-frame.js'
import type { RecognizeResult, SpeakInput } from '../kit-speech-engine.js'
import type { SpeakStatus } from '../kit-speech-output-model.js'
import { useSpeechInput, useSpeechOutput, type KitSpeechOutput } from '../kit-speech.js'

const engine = vi.hoisted(() => {
  interface Pending<T> {
    readonly owner: object | undefined
    readonly resolve: (value: T) => void
  }
  const speaks: Pending<SpeakStatus>[] = []
  const hears: Pending<RecognizeResult>[] = []
  const calls = { speak: 0, recognize: 0 }
  /** What the hook handed over beside the input: the app it runs in and why it cancelled. */
  const seen: { apps: (string | null | undefined)[]; cancels: (string | undefined)[] } = { apps: [], cancels: [] }
  const readiness: { answer: { status: string; reason?: string } } = { answer: { status: 'available' } }
  return {
    speaks,
    hears,
    calls,
    seen,
    readiness,
    reset() {
      speaks.length = 0
      hears.length = 0
      calls.speak = 0
      calls.recognize = 0
      seen.apps.length = 0
      seen.cancels.length = 0
      readiness.answer = { status: 'available' }
    },
    api: {
      outputAvailability: () => Promise.resolve('available'),
      voices: () => Promise.resolve([]),
      speak(_input: SpeakInput, owner?: object) {
        calls.speak++
        return new Promise<SpeakStatus>((resolve) => speaks.push({ owner, resolve }))
      },
      stop(owner?: object) {
        for (const run of speaks.filter((s) => owner === undefined || s.owner === owner)) run.resolve('stopped')
      },
      inputAvailability: (_language: string, appId?: string | null) => {
        seen.apps.push(appId)
        return Promise.resolve(readiness.answer)
      },
      recognizeOnce(_input: unknown, owner?: object, appId?: string | null) {
        calls.recognize++
        seen.apps.push(appId)
        return new Promise<RecognizeResult>((resolve) => hears.push({ owner, resolve }))
      },
      cancel(owner?: object, why?: string) {
        if (hears.some((h) => owner === undefined || h.owner === owner)) seen.cancels.push(why)
        for (const run of hears.filter((h) => owner === undefined || h.owner === owner)) run.resolve({ status: 'cancelled' })
      },
      stopAll() {},
    },
  }
})

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<typeof import('react-native')>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'ios', Version: 17 } }
})
vi.mock('../../speech/speech-support.js', () => ({ loadSpeechSupport: () => ({}) }))
vi.mock('../kit-speech-engine.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../kit-speech-engine.js')>()),
  createSpeechEngine: () => engine.api,
}))

const say: SpeakInput = { text: 'Guten Tag', language: 'de-DE' }
const hear = { language: 'de-DE' }

afterEach(() => {
  cleanup()
  engine.reset()
})

/** A frame whose visibility the spec flips, rendering one hook. */
function inFrame<T>(hook: () => T, initial = true) {
  const state = { visible: initial }
  const wrapper = ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(KitFrameContext.Provider, { value: { appId: 'p', visible: state.visible } }, children)
  const rendered = renderHook(hook, { wrapper })
  return {
    ...rendered,
    show(visible: boolean) {
      state.visible = visible
      act(() => rendered.rerender())
    },
  }
}

describe('output hook lifetime', () => {
  it('a speak in flight is stopped when the frame turns hidden', async () => {
    const frame = inFrame(() => useSpeechOutput())
    const pending = frame.result.current.speak(say)
    await act(() => Promise.resolve())
    frame.show(false)
    expect(await pending).toBe('stopped')
  })

  it('a speak in flight is stopped on unmount', async () => {
    const frame = inFrame(() => useSpeechOutput())
    const pending = frame.result.current.speak(say)
    await act(() => Promise.resolve())
    frame.unmount()
    expect(await pending).toBe('stopped')
  })

  it('a reference kept from a visible render makes no sound once the frame is hidden', async () => {
    const frame = inFrame(() => useSpeechOutput())
    const stale = frame.result.current.speak
    frame.show(false)
    expect(await stale(say)).toBe('stopped')
    expect(engine.calls.speak).toBe(0)
  })

  it('a reference kept from a hidden render speaks once the frame is back', async () => {
    const frame = inFrame(() => useSpeechOutput(), false)
    const stale = frame.result.current.speak
    expect(await stale(say)).toBe('stopped')
    frame.show(true)
    const pending = stale(say)
    await act(() => Promise.resolve())
    expect(engine.calls.speak).toBe(1)
    engine.api.stop()
    expect(await pending).toBe('stopped')
  })

  it('a call made by an effect of the very commit that hides the frame is refused', async () => {
    let result: Promise<SpeakStatus> | null = null
    // The hook lives in the parent; the child's effect runs before the parent's own effects of the same commit.
    function Child(props: { readonly output: KitSpeechOutput; readonly hidden: boolean }): null {
      const { output, hidden } = props
      useEffect(() => {
        if (hidden) result = output.speak(say)
      }, [hidden, output])
      return null
    }
    function Caller(props: { readonly hidden: boolean }): React.ReactElement {
      return React.createElement(Child, { output: useSpeechOutput(), hidden: props.hidden })
    }
    const frame = (hidden: boolean) =>
      React.createElement(
        KitFrameContext.Provider,
        { value: { appId: 'p', visible: !hidden } },
        React.createElement(Caller, { hidden }),
      )
    const view = render(frame(false))
    view.rerender(frame(true))
    expect(await result).toBe('stopped')
    expect(engine.calls.speak).toBe(0)
  })

  it("one hook's stop and hidden frame leave another hook's speech alone", async () => {
    const a = inFrame(() => useSpeechOutput())
    const b = inFrame(() => useSpeechOutput())
    const pendingB = b.result.current.speak(say)
    await act(() => Promise.resolve())
    a.result.current.stop()
    a.show(false)
    a.unmount()
    let settled = false
    void pendingB.then(() => {
      settled = true
    })
    await act(() => Promise.resolve())
    expect(settled).toBe(false)
    b.result.current.stop()
    expect(await pendingB).toBe('stopped')
  })
})

describe('input hook lifetime', () => {
  it('a recognition in flight is cancelled when the frame turns hidden', async () => {
    const frame = inFrame(() => useSpeechInput())
    const pending = frame.result.current.recognizeOnce(hear)
    await act(() => Promise.resolve())
    frame.show(false)
    expect(await pending).toEqual({ status: 'cancelled' })
  })

  it('a recognition in flight is cancelled on unmount', async () => {
    const frame = inFrame(() => useSpeechInput())
    const pending = frame.result.current.recognizeOnce(hear)
    await act(() => Promise.resolve())
    frame.unmount()
    expect(await pending).toEqual({ status: 'cancelled' })
  })

  it('a reference kept from a visible render is refused once hidden, and works again when back', async () => {
    const frame = inFrame(() => useSpeechInput())
    const stale = frame.result.current.recognizeOnce
    frame.show(false)
    expect(await stale(hear)).toEqual({ status: 'cancelled' })
    expect(engine.calls.recognize).toBe(0)
    frame.show(true)
    const pending = stale(hear)
    await act(() => Promise.resolve())
    expect(engine.calls.recognize).toBe(1)
    engine.api.cancel()
    await pending
  })

  it("one hook's cancel and hidden frame leave another hook's recognition alone", async () => {
    const a = inFrame(() => useSpeechInput())
    const b = inFrame(() => useSpeechInput())
    const pendingB = b.result.current.recognizeOnce(hear)
    await act(() => Promise.resolve())
    a.result.current.cancel()
    a.show(false)
    a.unmount()
    let settled = false
    void pendingB.then(() => {
      settled = true
    })
    await act(() => Promise.resolve())
    expect(settled).toBe(false)
    b.result.current.cancel()
    expect(await pendingB).toEqual({ status: 'cancelled' })
  })

  it('the engine is told which app asks and why a run was cancelled', async () => {
    const frame = inFrame(() => useSpeechInput())
    const hidden = frame.result.current.recognizeOnce(hear)
    await act(() => Promise.resolve())
    frame.show(false)
    await hidden
    frame.show(true)
    const called = frame.result.current.recognizeOnce(hear)
    await act(() => Promise.resolve())
    frame.result.current.cancel()
    await called
    const unmounted = frame.result.current.recognizeOnce(hear)
    await act(() => Promise.resolve())
    frame.unmount()
    await unmounted
    expect(engine.seen.apps).toEqual(['p', 'p', 'p'])
    expect(engine.seen.cancels).toEqual(['frame-left', 'cancel-called', 'unmounted'])
  })

  it('availability keeps answering the bare status; availabilityDetail adds the reason', async () => {
    engine.readiness.answer = { status: 'not-supported', reason: 'not-ready' }
    const frame = inFrame(() => useSpeechInput())
    expect(await frame.result.current.availability('de-DE')).toBe('not-supported')
    expect(await frame.result.current.availabilityDetail?.('de-DE')).toEqual({ status: 'not-supported', reason: 'not-ready' })
    expect(engine.seen.apps).toEqual(['p', 'p'])
  })

  it('a recognition asked for by a hidden frame leaves a line, and the engine is never asked', async () => {
    const info = vi.spyOn(log, 'info').mockImplementation(() => undefined)
    const frame = inFrame(() => useSpeechInput(), false)
    expect(await frame.result.current.recognizeOnce(hear)).toEqual({ status: 'cancelled' })
    expect(engine.calls.recognize).toBe(0)
    const lines = info.mock.calls.filter(([scope, message]) => scope === 'speech' && String(message).startsWith('recognize '))
    expect(lines).toHaveLength(1)
    expect(lines[0]?.[1]).toBe('recognize status=cancelled end=frame-hidden language=de-DE ms=0 app=p platform=ios')
    info.mockRestore()
  })
})
