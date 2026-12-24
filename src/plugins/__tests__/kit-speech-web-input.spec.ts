/**
 * @vitest-environment jsdom
 *
 * Speech input in a browser (planning#1532): it never recognises, and it says so in the log like a phone does —
 * one availability line per app and language, one `recognize` line per refused start. The platform is set to the web
 * here; the suite default is a phone, where these branches are never taken.
 */
import { cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { log } from '../../lib/logger.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { KitFrameContext } from '../kit-frame.js'
import { useSpeechInput } from '../kit-speech.js'

/** How often the phone engine was built. In a browser the answer is the same with it, so only this tells them apart. */
const engineBuilt = vi.hoisted(() => ({ count: 0 }))

vi.mock('../kit-speech-engine.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../kit-speech-engine.js')>()
  return {
    ...real,
    createSpeechEngine: (deps: Parameters<typeof real.createSpeechEngine>[0]) => {
      engineBuilt.count++
      return real.createSpeechEngine(deps)
    },
  }
})

function inFrame(appId: string, visible: boolean) {
  const Wrapper = ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(KitFrameContext.Provider, { value: { appId, visible } }, children)
  Wrapper.displayName = 'InFrame'
  return Wrapper
}

let info: MockInstance<typeof log.info>

/** The `speech` lines that start with `head`, as written. */
function speechLines(head: string): string[] {
  return info.mock.calls.filter(([scope, message]) => scope === 'speech' && String(message).startsWith(head)).map(([, message]) => String(message))
}

beforeAll(() => setTestPlatform('web'))
afterAll(() => setTestPlatform('ios'))
beforeEach(() => {
  info = vi.spyOn(log, 'info').mockImplementation(() => undefined)
})
afterEach(() => {
  info.mockRestore()
  cleanup()
})

describe('speech input in a browser', () => {
  it('is not supported, with no reason, and one line says so however often it is asked', async () => {
    const { result } = renderHook(() => useSpeechInput(), { wrapper: inFrame('lessons', true) })
    expect(await result.current.availability('de-DE')).toBe('not-supported')
    expect(await result.current.availabilityDetail?.('de-DE')).toEqual({ status: 'not-supported' })
    expect(speechLines('input-availability ')).toEqual(['input-availability status=not-supported language=de-DE app=lessons platform=web'])
    expect(engineBuilt.count).toBe(0)
  })

  it('another app asking gets its own line', async () => {
    const { result } = renderHook(() => useSpeechInput(), { wrapper: inFrame('stories', true) })
    await result.current.availability('de-DE')
    expect(speechLines('input-availability ')).toEqual(['input-availability status=not-supported language=de-DE app=stories platform=web'])
    expect(engineBuilt.count).toBe(0)
  })

  it('a recognition is refused as not supported and leaves its line', async () => {
    const { result } = renderHook(() => useSpeechInput(), { wrapper: inFrame('lessons', true) })
    expect(await result.current.recognizeOnce({ language: 'de-DE' })).toEqual({ status: 'not-supported' })
    expect(speechLines('recognize ')).toEqual(['recognize status=not-supported end=no-engine language=de-DE ms=0 app=lessons platform=web'])
  })

  it('a hidden frame is told the same: there is no engine, whatever the frame does', async () => {
    const { result } = renderHook(() => useSpeechInput(), { wrapper: inFrame('lessons', false) })
    expect(await result.current.recognizeOnce({ language: 'de-DE' })).toEqual({ status: 'not-supported' })
    expect(speechLines('recognize ')).toEqual(['recognize status=not-supported end=no-engine language=de-DE ms=0 app=lessons platform=web'])
  })
})
