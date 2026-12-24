import { describe, expect, it } from 'vitest'
import {
  normalizeSpeechRate,
  outputAvailability,
  pickVoice,
  speakOptions,
  speakWatchdogMs,
  toSpeechVoice,
  type PackageVoice,
} from '../kit-speech-output-model.js'
import {
  heardFrom,
  inputReadiness,
  isReadinessError,
  localeAnswers,
  recognitionFailure,
  recognitionHints,
  type InputAvailabilityFacts,
} from '../kit-speech-input-model.js'

const voice = (identifier: string, language: string, quality = 'Default'): PackageVoice => ({
  identifier,
  name: identifier,
  quality,
  language,
})
const voices = [voice('it-a', 'it-IT'), voice('de-a', 'de-DE'), voice('de-b', 'de-DE', 'Enhanced'), voice('de-at', 'de-AT')]

describe('output model', () => {
  it('keeps 1 as normal and repairs broken rates', () => {
    expect(normalizeSpeechRate(1)).toBe(1)
    expect(normalizeSpeechRate(0.7)).toBe(0.7)
    expect(normalizeSpeechRate(undefined)).toBe(1)
    expect(normalizeSpeechRate(Number.NaN)).toBe(1)
    expect(normalizeSpeechRate(-3)).toBe(1)
    expect(normalizeSpeechRate(50)).toBe(2)
  })

  it('picks the exact region, then the language, preferring enhanced', () => {
    expect(pickVoice(voices, 'de-DE')?.identifier).toBe('de-b')
    expect(pickVoice(voices, 'de-CH')?.identifier).toBe('de-b')
    expect(pickVoice(voices, 'fr-FR')).toBeNull()
  })

  it('ranks a premium voice over an enhanced one, and both over an ordinary one', () => {
    const list = [
      voice('com.apple.voice.compact.en-US.Samantha', 'en-US'),
      voice('com.apple.voice.enhanced.en-US.Samantha', 'en-US', 'Enhanced'),
      // The package labels only the enhanced tier: a premium voice arrives as "Default".
      voice('com.apple.voice.premium.en-US.Ava', 'en-US'),
    ]
    expect(pickVoice(list, 'en-US')?.identifier).toBe('com.apple.voice.premium.en-US.Ava')
    expect(pickVoice(list.slice(0, 2), 'en-US')?.identifier).toBe('com.apple.voice.enhanced.en-US.Samantha')
    expect(pickVoice([...list].reverse(), 'en-US')?.identifier).toBe('com.apple.voice.premium.en-US.Ava')
  })

  it('takes a synthetic or novelty voice only when nothing else speaks the region', () => {
    const eddy = voice('com.apple.eloquence.en-US.Eddy', 'en-US')
    const zarvox = voice('com.apple.speech.synthesis.voice.Zarvox', 'en-US')
    const samantha = voice('com.apple.voice.super-compact.en-US.Samantha', 'en-US')
    expect(pickVoice([eddy, zarvox, samantha], 'en-US')?.identifier).toBe(samantha.identifier)
    expect(pickVoice([zarvox, eddy], 'en-US')?.identifier).toBe(zarvox.identifier)
  })

  it('keeps the region ahead of the quality, and the list order between equals', () => {
    const list = [
      voice('com.apple.eloquence.en-GB.Eddy', 'en-GB'),
      voice('com.apple.voice.premium.en-US.Ava', 'en-US'),
      voice('com.apple.voice.compact.en-AU.Karen', 'en-AU'),
      voice('com.apple.voice.compact.en-AU.Lee', 'en-AU'),
    ]
    expect(pickVoice(list, 'en-GB')?.identifier).toBe('com.apple.eloquence.en-GB.Eddy')
    expect(pickVoice(list, 'en-AU')?.identifier).toBe('com.apple.voice.compact.en-AU.Karen')
    expect(pickVoice(list, 'en-IE')?.identifier).toBe('com.apple.voice.premium.en-US.Ava')
  })

  it('Android voice names carry no family: the enhanced label, then the list order, as before', () => {
    const list = [
      voice('en-us-x-sfg#male_1-local', 'en-US'),
      voice('en-us-x-tpf-network', 'en-US', 'Enhanced'),
      voice('en-us-x-iom-network', 'en-US', 'Enhanced'),
    ]
    expect(pickVoice(list, 'en-US')?.identifier).toBe('en-us-x-tpf-network')
    expect(pickVoice(list.slice(0, 1), 'en-US')?.identifier).toBe('en-us-x-sfg#male_1-local')
  })

  it('reports a premium voice as enhanced', () => {
    expect(toSpeechVoice(voice('com.apple.voice.premium.en-US.Ava', 'en-US')).quality).toBe('enhanced')
    expect(toSpeechVoice(voice('com.apple.voice.enhanced.en-US.Samantha', 'en-US')).quality).toBe('enhanced')
    expect(toSpeechVoice(voice('com.apple.voice.compact.en-US.Samantha', 'en-US')).quality).toBe('default')
    expect(toSpeechVoice(voice('com.apple.eloquence.en-US.Eddy', 'en-US')).quality).toBe('default')
  })

  it('Android takes the bare language plus a voice id from the region tag', () => {
    expect(speakOptions('android', 'de-DE', 1, voices)).toEqual({ language: 'de', voice: 'de-b', rate: 1 })
  })

  it('iOS takes the full tag', () => {
    expect(speakOptions('ios', 'de-DE', 0.7, voices)).toEqual({ language: 'de-DE', voice: 'de-b', rate: 0.7 })
  })

  it('no tag leaves the system language', () => {
    expect(speakOptions('android', undefined, undefined, voices)).toEqual({ rate: 1 })
  })

  it('answers availability from the voice list', () => {
    expect(outputAvailability([], 'de-DE', false)).toBe('voices-unknown')
    expect(outputAvailability([], 'de-DE', true)).toBe('not-supported')
    expect(outputAvailability(voices, 'fr-FR', false)).toBe('language-missing')
    expect(outputAvailability(voices, 'de-DE', false)).toBe('available')
  })

  it('maps voice quality and scales the watchdog with rate', () => {
    expect(toSpeechVoice(voice('x', 'de-DE', 'Enhanced')).quality).toBe('enhanced')
    expect(toSpeechVoice(voice('x', 'de-DE', 'Default')).quality).toBe('default')
    expect(speakWatchdogMs('abcd', 0.5)).toBeGreaterThan(speakWatchdogMs('abcd', 1))
  })
})

const facts = (over: Partial<InputAvailabilityFacts> = {}): InputAvailabilityFacts => ({
  platform: 'android',
  apiLevel: 34,
  permission: 'granted',
  supported: { locales: ['de-DE'], installedLocales: ['de-DE'] },
  tag: 'de-DE',
  onDevice: true,
  ...over,
})

describe('input availability', () => {
  it('is available when granted, listed and installed', () => {
    expect(inputReadiness(facts())).toEqual({ status: 'available' })
  })
  it('Android below 33 is not-supported even with a permission question open', () => {
    expect(inputReadiness(facts({ apiLevel: 32, permission: 'undetermined' }))).toEqual({ status: 'not-supported' })
  })
  it('not asked yet is permission-needed; refused is permission-denied', () => {
    expect(inputReadiness(facts({ permission: 'undetermined' }))).toEqual({ status: 'permission-needed' })
    expect(inputReadiness(facts({ permission: 'denied' }))).toEqual({ status: 'permission-denied' })
  })
  it('Android separates a missing model, which is not-ready, from an unsupported language', () => {
    expect(inputReadiness(facts({ supported: { locales: ['de-DE'], installedLocales: [] } }))).toEqual({
      status: 'language-missing',
      reason: 'not-ready',
    })
    expect(inputReadiness(facts({ tag: 'fr-FR' }))).toEqual({ status: 'not-supported' })
  })

  const ios = (over: Partial<InputAvailabilityFacts> = {}): InputAvailabilityFacts =>
    facts({ platform: 'ios', apiLevel: 0, supported: { locales: ['de-DE', 'en-US'], installedLocales: ['de-DE', 'en-US'] }, ...over })

  it('iOS: a recognizer that works on the device is available, whatever the lists say', () => {
    expect(inputReadiness(ios())).toEqual({ status: 'available' })
    expect(inputReadiness(ios({ supported: { locales: [], installedLocales: [] } }))).toEqual({ status: 'available' })
  })
  it('iOS: a language the system recognises, with no on-device answer, is not-supported with the reason not-ready', () => {
    expect(inputReadiness(ios({ onDevice: false }))).toEqual({ status: 'not-supported', reason: 'not-ready' })
    expect(inputReadiness(ios({ onDevice: false, tag: 'de_DE' }))).toEqual({ status: 'not-supported', reason: 'not-ready' })
  })
  it('iOS: a language the system does not list is plain not-supported, another region of it included', () => {
    expect(inputReadiness(ios({ onDevice: false, tag: 'xx-XX' }))).toEqual({ status: 'not-supported' })
    expect(inputReadiness(ios({ onDevice: false, tag: 'de-AT' }))).toEqual({ status: 'not-supported' })
    expect(inputReadiness(ios({ onDevice: false, supported: { locales: [], installedLocales: [] } }))).toEqual({ status: 'not-supported' })
  })
  it('iOS never answers language-missing, and the permission still comes first', () => {
    expect(inputReadiness(ios({ supported: { locales: ['de-DE'], installedLocales: [] } }))).toEqual({ status: 'available' })
    expect(inputReadiness(ios({ onDevice: false, permission: 'undetermined' }))).toEqual({ status: 'permission-needed' })
  })
  it('the log is told what the lists say; iOS has no installed answer', () => {
    const lists = { locales: ['de-DE'], installedLocales: [] }
    expect(localeAnswers('android', lists, 'de-DE')).toEqual({ listed: true, installed: false })
    expect(localeAnswers('ios', lists, 'de-DE')).toEqual({ listed: true, installed: null })
    expect(localeAnswers('ios', lists, 'de-AT')).toEqual({ listed: false, installed: null })
  })
})

describe('recognition failures', () => {
  const base = { platform: 'android', microphone: 'granted' } as const
  const NOT_READY = { status: 'not-supported', reason: 'not-ready' }
  it('maps silence, abort and busy', () => {
    expect(recognitionFailure({ ...base, error: 'no-speech' })).toEqual({ status: 'nothing-heard' })
    expect(recognitionFailure({ ...base, error: 'speech-timeout' })).toEqual({ status: 'nothing-heard' })
    expect(recognitionFailure({ ...base, error: 'aborted' })).toEqual({ status: 'cancelled' })
    expect(recognitionFailure({ ...base, error: 'busy' })).toEqual({ status: 'busy' })
  })
  it('the Android numeric code separates unsupported from not downloaded, which is not-ready', () => {
    expect(recognitionFailure({ ...base, error: 'language-not-supported', code: 13 })).toEqual({ status: 'language-missing', reason: 'not-ready' })
    expect(recognitionFailure({ ...base, error: 'language-not-supported', code: 12 })).toEqual({ status: 'not-supported' })
    expect(recognitionFailure({ ...base, error: 'language-not-supported', code: -1 })).toEqual({ status: 'not-supported' })
    expect(recognitionFailure({ platform: 'ios', microphone: 'granted', error: 'language-not-supported', code: 13 })).toEqual({
      status: 'not-supported',
    })
  })
  it('not-allowed with the microphone granted is not permission-denied: iOS is not-ready, Android an error', () => {
    expect(recognitionFailure({ ...base, error: 'not-allowed' })).toEqual({ status: 'error' })
    expect(recognitionFailure({ ...base, platform: 'ios', error: 'not-allowed' })).toEqual(NOT_READY)
    expect(recognitionFailure({ ...base, microphone: 'denied', error: 'not-allowed' })).toEqual({ status: 'permission-denied' })
  })
  it('service-not-allowed differs per system: a permission on Android, the phone not ready on iOS', () => {
    expect(recognitionFailure({ ...base, error: 'service-not-allowed' })).toEqual({ status: 'permission-denied' })
    expect(recognitionFailure({ ...base, platform: 'ios', error: 'service-not-allowed' })).toEqual(NOT_READY)
  })
  it('every status an older app bundle switches on is still one it knows', () => {
    const known = ['available', 'language-missing', 'not-supported', 'permission-denied', 'permission-needed', 'nothing-heard', 'cancelled', 'busy', 'error']
    for (const platform of ['ios', 'android'] as const) {
      for (const error of ['service-not-allowed', 'not-allowed', 'language-not-supported', 'network', 'audio-capture', 'no-speech']) {
        expect(known).toContain(recognitionFailure({ platform, microphone: 'granted', error, code: 13 }).status)
      }
    }
  })
  it('names the errors after which the next iOS start rebuilds the recognizer', () => {
    expect(isReadinessError('service-not-allowed')).toBe(true)
    expect(isReadinessError('not-allowed')).toBe(true)
    expect(isReadinessError('no-speech')).toBe(false)
  })
  it('everything else is an error', () => {
    expect(recognitionFailure({ ...base, error: 'network' })).toEqual({ status: 'error' })
  })
})

describe('results and hints', () => {
  it('first is the transcript, the rest are distinct alternatives', () => {
    const r = [{ transcript: ' open door ' }, { transcript: 'open doors' }, { transcript: 'open door' }, { transcript: 'open doors' }, { transcript: ' ' }]
    expect(heardFrom(r)).toEqual({ status: 'heard', transcript: 'open door', alternatives: ['open doors'] })
  })
  it('empty is nothing-heard', () => {
    expect(heardFrom([])).toEqual({ status: 'nothing-heard' })
    expect(heardFrom([{ transcript: '  ' }])).toEqual({ status: 'nothing-heard' })
  })
  it('cleans hints', () => {
    expect(recognitionHints([' a ', 'a', '', 'b'])).toEqual(['a', 'b'])
    expect(recognitionHints(undefined)).toEqual([])
  })
})
