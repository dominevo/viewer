import { describe, expect, it } from 'vitest'
import {
  APPLE_TRANSLATOR_LIMITS,
  parseAppleFailure,
  parseAppleModelStatus,
  parseAppleRunText,
  parseAppleText,
  parseAppleTranslations,
  parseAppleTranslatorStatus,
  parseAppleValue,
} from '../kit-ai-apple-wire.js'
import type { AiLimits } from '../kit-ai-types.js'
import { MODEL_AVAILABLE, TRANSLATOR_AVAILABLE } from './kit-ai-apple-native-fake.js'

const LIMITS: AiLimits = { contextTokens: 4096, maxInputChars: 6144, maxOutputChars: 6144, maxBatch: 1 }

describe('the model status of the Apple module', () => {
  it('reads an available model with the limits and the languages the system gave', () => {
    expect(parseAppleModelStatus(MODEL_AVAILABLE)).toEqual({
      state: 'ready',
      reach: 'device',
      limits: LIMITS,
      capabilities: { structured: 'constrained', incremental: true, offline: true, images: null },
      languages: [
        { tag: 'de-Latn-DE', state: 'ready' },
        { tag: 'it-Latn-IT', state: 'ready' },
        { tag: 'en-Latn-US', state: 'ready' },
      ],
      oneRunAtATime: true,
    })
  })

  it.each([
    ['not-eligible', { state: 'unavailable', reason: 'device-not-eligible' }],
    ['setting-off', { state: 'unavailable', reason: 'system-setting-off' }],
    ['unsupported-os', { state: 'unavailable', reason: 'not-supported' }],
    ['preparing', { state: 'preparing' }],
    ['unknown', { state: 'unknown' }],
  ])('maps the state %s', (state, expected) => {
    expect(parseAppleModelStatus({ state })).toEqual(expected)
    expect(parseAppleTranslatorStatus({ state })).toEqual(expected)
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'available'],
    ['an array', ['available']],
    ['a state of a newer module', { state: 'restricted' }],
    ['no limits', { state: 'available', languages: [] }],
    ['a zero context', { ...MODEL_AVAILABLE, contextTokens: 0 }],
    ['a fractional limit', { ...MODEL_AVAILABLE, maxInputChars: 12.5 }],
    ['a limit as text', { ...MODEL_AVAILABLE, maxOutputChars: '6144' }],
    ['languages that are not a list', { ...MODEL_AVAILABLE, languages: 'de' }],
    ['a language that is not a tag', { ...MODEL_AVAILABLE, languages: ['de', 7] }],
    ['an empty tag', { ...MODEL_AVAILABLE, languages: [''] }],
  ])('answers null for %s', (_name, wire) => {
    expect(parseAppleModelStatus(wire)).toBeNull()
  })
})

describe('the translator status of the Apple module', () => {
  it('reads the languages with their state and its own limits', () => {
    expect(parseAppleTranslatorStatus(TRANSLATOR_AVAILABLE)).toEqual({
      state: 'ready',
      reach: 'device',
      limits: APPLE_TRANSLATOR_LIMITS,
      capabilities: { structured: 'validated', incremental: false, offline: true, images: null },
      languages: [
        { tag: 'it', state: 'ready' },
        { tag: 'de', state: 'ready' },
        { tag: 'fr', state: 'missing' },
      ],
      oneRunAtATime: true,
    })
  })

  it('answers null when ONE language cannot be read, never a shorter list', () => {
    expect(parseAppleTranslatorStatus({ state: 'available', languages: [{ tag: 'it', state: 'ready' }, { tag: 'de', state: 'downloading' }] })).toBeNull()
    expect(parseAppleTranslatorStatus({ state: 'available', languages: [{ tag: 'it', state: 'ready' }, 'de'] })).toBeNull()
    expect(parseAppleTranslatorStatus({ state: 'available' })).toBeNull()
  })
})

describe('a failure of the Apple module', () => {
  it.each([
    ['cancelled', { status: 'cancelled' }],
    ['busy', { status: 'busy' }],
    ['invalid-output', { status: 'invalid-output' }],
    ['refused-guardrail', { status: 'refused', by: 'guardrail' }],
    ['refused-model', { status: 'refused', by: 'model' }],
    ['too-long', { status: 'too-long', limits: LIMITS }],
    ['limit-reached', { status: 'limit-reached', retryAfterMs: null }],
    ['language-not-supported', { status: 'unavailable', reason: 'language-not-supported' }],
    ['language-missing', { status: 'unavailable', reason: 'language-missing' }],
    ['not-supported', { status: 'unavailable', reason: 'not-supported' }],
    ['device-not-eligible', { status: 'unavailable', reason: 'device-not-eligible' }],
    ['setting-off', { status: 'unavailable', reason: 'system-setting-off' }],
    ['preparing', { status: 'error' }],
    ['assets-unavailable', { status: 'error' }],
    ['schema-refused', { status: 'error' }],
    ['bad-request', { status: 'error' }],
    ['error', { status: 'error' }],
    ['a-word-of-a-newer-module', { status: 'error' }],
  ])('maps the code %s', (code, expected) => {
    expect(parseAppleFailure({ status: 'failed', code }, LIMITS).failure).toEqual(expected)
  })

  it('is an error, not a too-long with invented limits, when no limits are known', () => {
    expect(parseAppleFailure({ status: 'failed', code: 'too-long' }, null).failure).toEqual({ status: 'error' })
  })

  it('carries nothing but the code: a message beside it is not read', () => {
    const failure = parseAppleFailure({ status: 'failed', code: 'refused-guardrail', message: 'Alice is in the Kitchen', by: 'Alice' }, LIMITS).failure
    expect(failure).toEqual({ status: 'refused', by: 'guardrail' })
    expect(JSON.stringify(parseAppleFailure({ status: 'failed', code: 'Alice is in the Kitchen' }, LIMITS))).not.toContain('Kitchen')
  })

  it.each([undefined, null, 'failed', {}, { status: 'failed' }, { status: 'failed', code: 7 }, { status: 'done', code: 'busy' }, { code: 'busy' }])(
    'is an error for the malformed answer %j',
    (wire) => {
      expect(parseAppleFailure(wire, LIMITS)).toEqual({ failure: { status: 'error' }, rereadStatus: false, nativeReason: null })
    },
  )

  it('names the native reason behind a bare error, from a closed list', () => {
    const reason = (code: unknown) => parseAppleFailure({ status: 'failed', code }, LIMITS).nativeReason
    expect(['schema-refused', 'preparing', 'assets-unavailable', 'bad-request'].map(reason)).toEqual(['schema-refused', 'preparing', 'assets-unavailable', 'bad-request'])
    // A word outside the list is not repeated: a module could put anything there.
    expect(['error', 'a-word-of-a-newer-module', 'Alice is in the Kitchen', 'busy', 'refused-guardrail', 'too-long'].map(reason)).toEqual([null, null, null, null, null, null])
    // The app's outcome is the same with or without the reason.
    expect(parseAppleFailure({ status: 'failed', code: 'schema-refused' }, LIMITS).failure).toEqual({ status: 'error' })
  })

  it('asks for the status again only for a code about the engine, never for a refusal', () => {
    const reread = (code: string): boolean => parseAppleFailure({ status: 'failed', code }, LIMITS).rereadStatus
    expect(['assets-unavailable', 'device-not-eligible', 'setting-off', 'preparing', 'not-supported', 'language-missing'].map(reread)).toEqual([true, true, true, true, true, true])
    expect(['refused-guardrail', 'refused-model', 'too-long', 'busy', 'cancelled', 'invalid-output', 'error', 'limit-reached'].map(reread)).toEqual(
      [false, false, false, false, false, false, false, false],
    )
  })
})

describe('a result of the Apple module', () => {
  it('takes a text and keeps the flag', () => {
    expect(parseAppleText({ status: 'done', text: 'Gut', truncated: false }, 50)).toEqual({ done: { status: 'done', value: { text: 'Gut', truncated: false } } })
    expect(parseAppleText({ status: 'done', text: 'Gut', truncated: true }, 50)).toEqual({ done: { status: 'done', value: { text: 'Gut', truncated: true } } })
  })

  it('cuts a text the native side did not cut, and says so', () => {
    expect(parseAppleText({ status: 'done', text: 'Kitchen', truncated: false }, 4)).toEqual({ done: { status: 'done', value: { text: 'Kitc', truncated: true } } })
  })

  it('never leaves half of a surrogate pair at the cut', () => {
    const parsed = parseAppleText({ status: 'done', text: 'ab\u{1F600}cd', truncated: false }, 3)
    expect(parsed).toEqual({ done: { status: 'done', value: { text: 'ab', truncated: true } } })
  })

  it.each([{ status: 'done' }, { status: 'done', text: 7, truncated: false }, { status: 'done', text: 'Gut' }, { status: 'done', text: 'Gut', truncated: 'no' }])(
    'is an error for the malformed text %j',
    (wire) => {
      expect(parseAppleText(wire, 50)).toEqual({ done: { status: 'error' } })
    },
  )

  it('hands anything that is not done to the failure reader', () => {
    const wire = { status: 'failed', code: 'busy' }
    expect(parseAppleText(wire, 50)).toEqual({ failed: wire })
    expect(parseAppleValue(null, 50)).toEqual({ failed: null })
    expect(parseAppleTranslations('done', 1)).toEqual({ failed: 'done' })
  })

  it('parses the JSON of a structured answer', () => {
    expect(parseAppleValue({ status: 'done', json: '{"room":"Kitchen","count":2}' }, 100)).toEqual({ done: { status: 'done', value: { value: { room: 'Kitchen', count: 2 } } } })
  })

  it('answers invalid-output for text that is not JSON, and for JSON over the limit', () => {
    expect(parseAppleValue({ status: 'done', json: '{"room":"Kit' }, 100)).toEqual({ done: { status: 'invalid-output' } })
    expect(parseAppleValue({ status: 'done', json: '{"room":"Kitchen"}' }, 10)).toEqual({ done: { status: 'invalid-output' } })
    expect(parseAppleValue({ status: 'done', json: { room: 'Kitchen' } }, 100)).toEqual({ done: { status: 'error' } })
  })

  it('takes a batch only when it has one text per text asked', () => {
    expect(parseAppleTranslations({ status: 'done', texts: ['Küche', 'Besprechung'] }, 2)).toEqual({
      done: { status: 'done', value: { texts: ['Küche', 'Besprechung'], engine: 'translator' } },
    })
    expect(parseAppleTranslations({ status: 'done', texts: ['Küche'] }, 2)).toEqual({ done: { status: 'error' } })
    expect(parseAppleTranslations({ status: 'done', texts: ['Küche', null] }, 2)).toEqual({ done: { status: 'error' } })
    expect(parseAppleTranslations({ status: 'done', texts: 'Küche' }, 1)).toEqual({ done: { status: 'error' } })
  })

  it('reads a text-so-far event, or nothing', () => {
    expect(parseAppleRunText({ runId: 'a', text: 'Gu' })).toEqual({ runId: 'a', text: 'Gu' })
    expect(parseAppleRunText({ runId: 7, text: 'Gu' })).toBeNull()
    expect(parseAppleRunText({ runId: 'a' })).toBeNull()
    expect(parseAppleRunText(null)).toBeNull()
  })
})
