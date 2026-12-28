/**
 * The assistant's texts (planning#1520): every state and reason of the contract has its own text in both languages,
 * the web and the desktop never say "phone", and the consent sheet never says something false.
 */
import { describe, expect, it } from 'vitest'
import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'
import type { AiAvailability, AiUnavailableReason } from '../../plugins/kit-ai-types.js'
import type { AiSheetDestination, AiSheetFacts } from '../../plugins/kit-ai-sheet.js'
import { assistantConsentText, type AssistantConsentText } from '../assistant-consent-model.js'
import { ASSISTANT_NOTICE_ACTION_KEYS, assistantNoticeText, type AssistantNoticeCause } from '../assistant-notice-model.js'
import { ASSISTANT_STATUS_ROWS, assistantHubHintKey, assistantStateKey } from '../assistant-status-model.js'
import { ASSISTANT_DEVICE_NOUN_KEYS, LANGUAGE_SUBJECT_KEYS, assistantDeviceNoun, languageLine, languageSubjectForm } from '../assistant-wording.js'

/** Exhaustive by type: a reason added to the contract does not compile here until it is listed. */
const EVERY_REASON: Readonly<Record<AiUnavailableReason, true>> = {
  'not-supported': true,
  'device-not-eligible': true,
  'system-setting-off': true,
  'language-not-supported': true,
  'language-missing': true,
  'hub-not-configured': true,
  'hub-not-permitted': true,
  'hub-session-renewing': true,
  'hub-unreachable': true,
  'images-not-supported': true,
  'model-not-available': true,
  'excluded-by-choice': true,
  'switched-off': true,
}
const REASONS = Object.keys(EVERY_REASON).filter((key): key is AiUnavailableReason => key in EVERY_REASON)

const LIMITS = { contextTokens: null, maxInputChars: 1, maxOutputChars: 1, maxBatch: 1 }
const CAPABILITIES = { structured: 'validated', incremental: false, offline: false, images: null } as const
const ANSWERED: readonly AiAvailability[] = [
  { state: 'available', reach: 'device', limits: LIMITS, capabilities: CAPABILITIES },
  { state: 'consent-needed', reach: 'hub-local' },
  { state: 'preparing', reach: 'device' },
  ...REASONS.map((reason): AiAvailability => ({ state: 'unavailable', reason })),
]

const LOCALES = { en, it: it_ } as const
type Lang = keyof typeof LOCALES

function text(lang: Lang, key: string): string {
  let node: unknown = LOCALES[lang]
  for (const part of key.split('.')) {
    node = typeof node === 'object' && node !== null && part in node ? Reflect.get(node, part) : undefined
  }
  if (typeof node !== 'string' || node.trim() === '') throw new Error(`${lang}: no text for ${key}`)
  return node
}
const filled = (lang: Lang, key: string, noun: 'phone' | 'device'): string =>
  text(lang, key).replace('{{device}}', text(lang, ASSISTANT_DEVICE_NOUN_KEYS[noun])).replace('{{language}}', 'X')

describe('the device noun', () => {
  it('is "phone" only on a phone', () => {
    expect(assistantDeviceNoun({ os: 'ios', isTablet: false })).toBe('phone')
    expect(assistantDeviceNoun({ os: 'android', isTablet: false })).toBe('phone')
    expect(assistantDeviceNoun({ os: 'ios', isTablet: true })).toBe('device')
    expect(assistantDeviceNoun({ os: 'android', isTablet: true })).toBe('device')
    for (const os of ['web', 'macos', 'windows']) expect(assistantDeviceNoun({ os, isTablet: false })).toBe('device')
  })
  it('no text spells the noun out: off a phone nothing says "phone"', () => {
    for (const lang of ['en', 'it'] as const) {
      const values = (node: unknown): readonly string[] => (typeof node === 'string' ? [node] : typeof node === 'object' && node !== null ? Object.values(node).flatMap(values) : [])
      const all = values({ ...LOCALES[lang].v2.assistant, nounPhone: '' })
      expect(all.length).toBeGreaterThan(50)
      expect(all.filter((value) => /telefon|phone/i.test(value))).toEqual([])
    }
  })
})

describe('the notice row', () => {
  const causes: readonly AssistantNoticeCause[] = [{ state: 'preparing', reach: 'device' }, ...REASONS.map((reason): AssistantNoticeCause => ({ state: 'unavailable', reason }))]
  const variants = [
    { hubChosen: false, languageNamed: true, deviceOnly: null },
    { hubChosen: false, languageNamed: false, deviceOnly: null },
    { hubChosen: true, languageNamed: true, deviceOnly: null },
    { hubChosen: false, languageNamed: true, deviceOnly: 'by-choice' },
    { hubChosen: false, languageNamed: true, deviceOnly: 'by-app' },
  ] as const

  it('has a text for the preparing state and for every reason, in both languages, whatever the facts', () => {
    for (const lang of ['en', 'it'] as const) {
      for (const facts of variants) for (const cause of causes) expect(filled(lang, assistantNoticeText(cause, facts).textKey, 'device')).not.toContain('{{')
    }
  })
  it('no two causes share a text', () => {
    for (const lang of ['en', 'it'] as const) {
      for (const facts of variants) {
        const texts = causes.map((cause) => text(lang, assistantNoticeText(cause, facts).textKey))
        expect(new Set(texts).size).toBe(causes.length)
      }
    }
  })
  it('offers the download help for a missing language and the settings for what the person switched or chose', () => {
    const action = (reason: AiUnavailableReason): string | null => assistantNoticeText({ state: 'unavailable', reason }, variants[0]!).action
    expect(action('language-missing')).toBe('how-to-download')
    expect(action('switched-off')).toBe('open-settings')
    expect(action('excluded-by-choice')).toBe('open-settings')
    for (const reason of REASONS.filter((r) => !['language-missing', 'switched-off', 'excluded-by-choice'].includes(r))) expect(action(reason)).toBeNull()
    expect(assistantNoticeText({ state: 'preparing', reach: 'device' }, variants[0]!).action).toBeNull()
    for (const key of Object.values(ASSISTANT_NOTICE_ACTION_KEYS)) for (const lang of ['en', 'it'] as const) text(lang, key)
  })
  it('an action always has its label, and no label stands without an action', () => {
    for (const facts of variants) for (const cause of causes) {
      const notice = assistantNoticeText(cause, facts)
      expect(notice.actionKey === null).toBe(notice.action === null)
    }
  })
  it('speaks of the device alone when the hub was never a candidate', () => {
    const cause: AssistantNoticeCause = { state: 'unavailable', reason: 'not-supported' }
    const byChoice = assistantNoticeText(cause, { hubChosen: false, languageNamed: false, deviceOnly: 'by-choice' })
    const byApp = assistantNoticeText(cause, { hubChosen: false, languageNamed: false, deviceOnly: 'by-app' })
    expect(filled('it', byChoice.textKey, 'phone')).toBe('Questo telefono non può farlo.')
    expect(filled('en', byApp.textKey, 'phone')).toBe('This phone can’t do this.')
    for (const lang of ['en', 'it'] as const) expect(text(lang, byApp.textKey)).not.toMatch(/hub/i)
    // The person's own choice can be changed in the settings; the app's limit cannot.
    expect(byChoice.action).toBe('open-settings')
    expect(byApp.action).toBeNull()
    expect(assistantNoticeText(cause, { hubChosen: false, languageNamed: false, deviceOnly: null }).textKey).toBe('v2.assistant.notice.notSupported')
  })
  it('names who cannot look at photos: only this device, the hub that was picked, or the assistant as a whole', () => {
    const cause: AssistantNoticeCause = { state: 'unavailable', reason: 'images-not-supported' }
    const notice = (hubChosen: boolean, deviceOnly: 'by-choice' | 'by-app' | null) => assistantNoticeText(cause, { hubChosen, languageNamed: false, deviceOnly })
    expect(filled('en', notice(false, 'by-app').textKey, 'phone')).toBe('The assistant of this phone can’t look at photos.')
    expect(filled('it', notice(false, 'by-choice').textKey, 'phone')).toBe('L’assistente di questo telefono non può guardare le foto.')
    // With "only this device" the hub is asked nothing: nobody knows whether changing it would help.
    for (const [hubChosen, deviceOnly] of [[false, 'by-choice'], [false, 'by-app'], [true, null], [false, null]] as const) expect(notice(hubChosen, deviceOnly).action).toBeNull()
    for (const lang of ['en', 'it'] as const) {
      expect(text(lang, notice(true, null).textKey)).toMatch(/hub/)
      for (const key of [notice(true, null).textKey, notice(false, null).textKey]) expect(text(lang, key)).not.toContain('{{device}}')
    }
  })
  it('the download help agrees with what is missing: the named language, or "a language"', () => {
    const cause: AssistantNoticeCause = { state: 'unavailable', reason: 'language-missing' }
    expect(text('it', assistantNoticeText(cause, { hubChosen: false, languageNamed: true, deviceOnly: null }).actionKey ?? '')).toBe('Come scaricarlo')
    expect(text('it', assistantNoticeText(cause, { hubChosen: false, languageNamed: false, deviceOnly: null }).actionKey ?? '')).toBe('Come scaricarla')
  })
  it('does not speak for the device when the person picked the hub themselves', () => {
    for (const reason of ['hub-not-configured', 'not-supported'] as const) {
      const key = assistantNoticeText({ state: 'unavailable', reason }, { hubChosen: true, languageNamed: false, deviceOnly: null }).textKey
      for (const lang of ['en', 'it'] as const) expect(text(lang, key)).not.toContain('{{device}}')
    }
  })
  it('says the approved sentences', () => {
    const say = (reason: AiUnavailableReason): string => filled('it', assistantNoticeText({ state: 'unavailable', reason }, variants[0]!).textKey, 'phone')
    expect(say('hub-not-permitted')).toBe('Il tuo account non può usare l’assistente dell’hub. Chiedi a un amministratore.')
    expect(say('hub-session-renewing')).toBe('L’accesso all’hub si sta rinnovando. Riprova tra poco.')
    expect(say('hub-not-configured')).toBe('Questo telefono non ha un assistente e l’hub non ne ha uno configurato.')
    expect(say('hub-unreachable')).toBe('Non sei collegato all’hub.')
    expect(say('switched-off')).toBe('L’assistente è spento.')
    expect(say('language-missing')).toBe('X non è scaricato su questo telefono.')
  })
})

describe('a language as the subject of a sentence', () => {
  it('picks the form by the first sound of the name', () => {
    expect(languageSubjectForm('tedesco')).toBe('plain')
    expect(languageSubjectForm('inglese')).toBe('elided')
    expect(languageSubjectForm('hindi')).toBe('elided')
    expect(languageSubjectForm('spagnolo')).toBe('cluster')
    expect(languageSubjectForm('svedese')).toBe('cluster')
    expect(languageSubjectForm('serbo')).toBe('plain')
    expect(text('it', LANGUAGE_SUBJECT_KEYS.plain).replace('{{language}}', 'tedesco')).toBe('Il tedesco')
    expect(text('it', LANGUAGE_SUBJECT_KEYS.elided).replace('{{language}}', 'inglese')).toBe('L’inglese')
    expect(text('it', LANGUAGE_SUBJECT_KEYS.cluster).replace('{{language}}', 'spagnolo')).toBe('Lo spagnolo')
    for (const key of Object.values(LANGUAGE_SUBJECT_KEYS)) expect(text('en', key)).toBe('{{language}}')
  })
  it('joins the names of a list and starts with a capital', () => {
    expect(languageLine(['italiano', 'tedesco', 'inglese'])).toBe('Italiano, tedesco, inglese')
    expect(languageLine([])).toBe('')
  })
})

describe('the state word of a row', () => {
  it('unknown has no word: it is the loading look, never "not available"', () => {
    for (const row of ASSISTANT_STATUS_ROWS) expect(assistantStateKey(row, { state: 'unknown' })).toBeNull()
  })
  it('every other state and every reason has its own short word, in both languages', () => {
    for (const lang of ['en', 'it'] as const) {
      for (const row of ASSISTANT_STATUS_ROWS) {
        const words = ANSWERED.map((answer) => {
          const key = assistantStateKey(row, answer)
          if (key === null) throw new Error(`no word for ${answer.state}`)
          return filled(lang, key, 'device')
        })
        expect(new Set(words).size).toBe(ANSWERED.length)
        for (const word of words) expect(word.length).toBeLessThanOrEqual(28)
      }
    }
  })
  it('says the approved words', () => {
    const available = ANSWERED[0]!
    expect(text('it', assistantStateKey('device-text', available) ?? '')).toBe('Pronto')
    expect(text('it', assistantStateKey('device-translation', available) ?? '')).toBe('Pronte')
    expect(text('it', assistantStateKey('hub', available) ?? '')).toBe('Disponibile')
  })
  it('names where the hub answers from only once the hub said so', () => {
    expect(text('it', assistantHubHintKey({ state: 'consent-needed', reach: 'hub-local' }) ?? '')).toBe('Modello sul tuo hub')
    expect(assistantHubHintKey({ state: 'consent-needed', reach: 'hub-cloud' })).not.toBe(assistantHubHintKey({ state: 'consent-needed', reach: 'hub-local' }))
    expect(assistantHubHintKey({ state: 'unknown' })).toBeNull()
    expect(assistantHubHintKey({ state: 'unavailable', reason: 'hub-unreachable' })).toBeNull()
  })
})

describe('the consent sheet', () => {
  const one: AiSheetDestination = { provider: 'One', reach: 'hub-cloud', usesYourData: false, isNew: false }
  const home: AiSheetDestination = { ...one, provider: 'Engine', reach: 'hub-local' }
  const sheet = (over: Partial<AiSheetFacts> = {}) => assistantConsentText({ reach: 'hub-local', home: false, photos: 0, destinations: [], earlier: false, fellBack: true, ...over })
  const keysOf = ({ titleKey, bodyKey, noteKeys }: AssistantConsentText): readonly string[] => [titleKey, bodyKey, ...noteKeys]
  const EVERY: readonly Partial<AiSheetFacts>[] = (['hub-local', 'hub-cloud'] as const).flatMap((reach) =>
    [[], [reach === 'hub-cloud' ? one : home], [home, one], [home, { ...one, usesYourData: true, isNew: true }]].flatMap((destinations) =>
      [0, 1, 2].flatMap((photos) => [false, true].map((earlier) => ({ reach, destinations, photos, earlier }))),
    ),
  )

  it('has a hub version and an online-service version', () => {
    const hub = sheet()
    expect(text('it', hub.titleKey)).toBe('Mandare il testo al tuo hub?')
    expect(`${filled('it', hub.leadKey ?? '', 'phone')} ${text('it', hub.bodyKey)}`).toBe(
      'Questo telefono non può farlo da solo. Il testo viene mandato al tuo hub, che risponde con un suo modello.',
    )
    expect(hub.noteKeys.map((key) => text('it', key))).toEqual(['Il testo non viene salvato nei registri.'])
    const cloud = sheet({ reach: 'hub-cloud' })
    expect(text('it', cloud.bodyKey)).toBe('Il testo viene mandato al tuo hub e da lì a un servizio online.')
    expect(cloud.titleKey).not.toBe(hub.titleKey)
  })
  it('has every sentence in both languages, whatever is asked', () => {
    for (const facts of [...EVERY, ...EVERY.map((one_) => ({ ...one_, home: true }))]) for (const lang of ['en', 'it'] as const) for (const key of keysOf(sheet(facts))) text(lang, key)
  })
  it('leaves "this phone cannot do it on its own" out when nothing fell back to the hub', () => {
    for (const facts of EVERY) {
      expect(sheet({ ...facts, fellBack: false }).leadKey).toBeNull()
      expect(sheet(facts).leadKey).not.toBeNull()
    }
  })
  it('names the photos in the title, the body and the line about the logs when they are sent, and nowhere when they are not', () => {
    const word = { en: /photo/i, it: /foto/i } as const
    for (const facts of EVERY) {
      const { titleKey, bodyKey, noteKeys } = sheet(facts)
      for (const lang of ['en', 'it'] as const) for (const key of [titleKey, bodyKey, noteKeys.at(-1) ?? '']) expect(word[lang].test(text(lang, key))).toBe((facts.photos ?? 0) > 0)
    }
  })
  it('says online whenever anything may leave the house, and never when nothing does', () => {
    for (const facts of EVERY) expect(/online/.test(text('it', sheet(facts).titleKey))).toBe(facts.reach === 'hub-cloud')
  })
  it('says that everything goes online only when nobody on the list is at home', () => {
    const body = (lang: 'en' | 'it', destinations: readonly AiSheetDestination[], about: Partial<AiSheetFacts> = {}) => text(lang, sheet({ reach: 'hub-cloud', destinations, ...about }).bodyKey)
    const two = { ...one, provider: 'Two' }
    expect(body('it', [one, two])).toBe('I messaggi vanno online. Risponde uno di questi:')
    expect(body('it', [home, one])).toBe('I messaggi possono andare online. Risponde uno di questi:')
    expect(body('en', [one, two])).toBe('The messages go online. One of these answers:')
    expect(body('en', [one, home])).toBe('The messages may go online. One of these answers:')
    expect(body('it', [home, { ...one, isNew: true }])).toBe('È cambiato chi può rispondere. Risponde uno di questi:')
    expect(body('it', [home, one], { home: true })).toBe('Quello che la Chat legge della casa può andare online. Risponde uno di questi:')
    expect(body('it', [one, two], { home: true })).toBe('Quello che la Chat legge della casa va online. Risponde uno di questi:')
  })
  it('about the data of the house speaks of nothing else, and says what a no does', () => {
    const marked = sheet({ home: true, fellBack: false, reach: 'hub-cloud', destinations: [{ ...one, usesYourData: true }] })
    expect(text('it', marked.titleKey)).toBe('Mandare i dati di casa online?')
    expect(text('it', marked.bodyKey)).toBe('Quello che la Chat legge della casa va a {{provider}}, che risponde.')
    expect(marked.named?.name).toBe('One')
    expect(marked.noteKeys.map((key) => text('it', key))).toEqual([
      'Può usare quello che mandi per migliorare i suoi modelli.',
      'Se scegli Non ora, la Chat risponde senza i dati di casa.',
      'Il tuo hub non salva il testo nei registri.',
    ])
    const group = sheet({ home: true, fellBack: false, reach: 'hub-cloud', destinations: [{ ...one, isNew: true }, { ...one, provider: 'Two' }] })
    expect(text('it', group.bodyKey)).toBe('È cambiato chi può rispondere. Quello che la Chat legge della casa va a uno di questi:')
    expect(group.rows.map((row) => [row.name, row.isNew])).toEqual([['One', true], ['Two', false]])
    for (const { titleKey, bodyKey } of [marked, group]) for (const lang of ['en', 'it'] as const) for (const key of [titleKey, bodyKey]) expect(text(lang, key)).toMatch(/home|casa/)
    // The other sheets say nothing of it.
    for (const facts of EVERY) expect(sheet(facts).noteKeys).not.toContain('v2.assistant.consent.homeWithout')
  })
  it('never leaves the name out of a sentence that has one', () => {
    for (const facts of EVERY.filter(({ destinations = [], photos = 0 }) => destinations.length > 0 || photos === 0)) {
      const { bodyKey, named } = sheet(facts)
      for (const lang of ['en', 'it'] as const) if (text(lang, bodyKey).includes('{{provider}}') && facts.destinations?.length === 1) expect(named).not.toBeNull()
    }
    // The hub did not say what it is called.
    const { named } = sheet({ reach: 'hub-cloud', destinations: [{ ...one, provider: null }] })
    expect(text('it', named?.nameKey ?? '')).toBe('un servizio online')
  })
})
