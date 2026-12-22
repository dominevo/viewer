/**
 * @vitest-environment jsdom
 *
 * The speech hooks (host API 23, planning#1466): web behaviour, the frame lifetime, and a binary without the
 * speech packages leaving every other kit export working.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { KitFrameContext } from '../kit-frame.js'
import { loadRecognitionPackage, loadSpeechPackage } from '../kit-speech-engine.js'
import { useSpeechInput, useSpeechOutput } from '../kit-speech.js'

function inFrame(visible: boolean) {
  const Wrapper = ({ children }: { readonly children: React.ReactNode }) =>
    React.createElement(KitFrameContext.Provider, { value: { appId: 'p', visible } }, children)
  Wrapper.displayName = 'InFrame'
  return Wrapper
}

afterEach(() => cleanup())

describe('speech hooks on the web', () => {
  it('input is not supported and its settings opener does nothing', async () => {
    const { result } = renderHook(() => useSpeechInput(), { wrapper: inFrame(true) })
    expect(await result.current.availability('de-DE')).toBe('not-supported')
    expect(await result.current.recognizeOnce({ language: 'de-DE' })).toEqual({ status: 'not-supported' })
    await expect(result.current.openPermissionSettings()).resolves.toBeUndefined()
  })

  it('output without a browser voice is not supported', async () => {
    const { result } = renderHook(() => useSpeechOutput(), { wrapper: inFrame(true) })
    expect(await result.current.availability('de-DE')).toBe('not-supported')
  })

  it('a hidden frame is stopped at once and cancelled', async () => {
    const out = renderHook(() => useSpeechOutput(), { wrapper: inFrame(false) })
    expect(await out.result.current.speak({ text: 'hi', language: 'de-DE' })).toBe('stopped')
    const input = renderHook(() => useSpeechInput(), { wrapper: inFrame(false) })
    expect(await input.result.current.recognizeOnce({ language: 'de-DE' })).toEqual({ status: 'cancelled' })
  })

  it('revision goes up when the frame comes back', () => {
    let visible = false
    const wrapper = ({ children }: { readonly children: React.ReactNode }) =>
      React.createElement(KitFrameContext.Provider, { value: { appId: 'p', visible } }, children)
    const { result, rerender } = renderHook(() => useSpeechOutput().revision, { wrapper })
    const before = result.current
    visible = true
    act(() => rerender())
    expect(result.current).toBe(before + 1)
  })
})

describe('a binary without the speech packages', () => {
  it('both loaders answer null instead of throwing', () => {
    vi.doMock('expo-speech', () => {
      throw new Error('native module missing')
    })
    vi.doMock('expo-speech-recognition', () => {
      throw new Error('native module missing')
    })
    expect(() => loadSpeechPackage()).not.toThrow()
    expect(loadSpeechPackage()).toBeNull()
    expect(loadRecognitionPackage()).toBeNull()
  })
})
