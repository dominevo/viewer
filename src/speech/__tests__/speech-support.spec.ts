import { describe, expect, it } from 'vitest'

import { createSpeechSupport, loadSpeechSupport } from '../speech-support.js'

describe('speech support on a binary without the module', () => {
  it('answers "not supported" and never throws (an OTA on an older binary)', async () => {
    const support = loadSpeechSupport()
    expect(await support.onDeviceRecognitionSupported('en-US')).toBe(false)
    expect(await support.textToSpeechLanguageStatus('en-US')).toBe('not-supported')
  })

  it('treats a module that lacks this platform\'s function the same way', async () => {
    const support = createSpeechSupport({})
    expect(await support.onDeviceRecognitionSupported('it-IT')).toBe(false)
    expect(await support.textToSpeechLanguageStatus('it-IT')).toBe('not-supported')
  })
})

describe('speech support with the module', () => {
  it('passes the tag through and returns the native answer', async () => {
    const asked: string[] = []
    const support = createSpeechSupport({
      onDeviceRecognitionSupported: (tag) => {
        asked.push(tag)
        return Promise.resolve(tag === 'en-US')
      },
      textToSpeechLanguageStatus: (tag) => Promise.resolve(tag === 'it-IT' ? 'missing-data' : 'available'),
    })
    expect(await support.onDeviceRecognitionSupported('en-US')).toBe(true)
    expect(await support.onDeviceRecognitionSupported('xx')).toBe(false)
    expect(asked).toEqual(['en-US', 'xx'])
    expect(await support.textToSpeechLanguageStatus('it-IT')).toBe('missing-data')
    expect(await support.textToSpeechLanguageStatus('en-US')).toBe('available')
  })

  it('a failed probe is "not supported" for recognition and "engine not ready" for speech output', async () => {
    const support = createSpeechSupport({
      onDeviceRecognitionSupported: () => Promise.reject(new Error('boom')),
      textToSpeechLanguageStatus: () => Promise.reject(new Error('boom')),
    })
    expect(await support.onDeviceRecognitionSupported('en-US')).toBe(false)
    expect(await support.textToSpeechLanguageStatus('en-US')).toBe('engine-not-ready')
  })
})
