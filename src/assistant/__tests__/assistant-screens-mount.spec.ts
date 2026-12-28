/**
 * @vitest-environment jsdom
 *
 * The assistant's three surfaces, mounted (planning#1520): the notice row, the consent sheet and the settings page.
 */
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import i18n from '../../app/i18n.js'
import type { AiSheetDestination, AiSheetFacts } from '../../plugins/kit-ai-sheet.js'
import type { AiAvailability, AiConsentAnswer } from '../../plugins/kit-ai-types.js'
import { AssistantPage, type AssistantPageProps } from '../../screens/settings/AssistantPage.js'
import { DEFAULT_ASSISTANT_SETTINGS } from '../../store/assistant-settings.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { AssistantConsentSheet } from '../AssistantConsentSheet.js'
import { AssistantNotice, type AssistantNoticeProps } from '../AssistantNotice.js'

beforeAll(async () => {
  await i18n.changeLanguage('it')
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

const themed = (node: React.ReactElement) => render(React.createElement(ThemeProvider, null, node))

const READY: AiAvailability = {
  state: 'available',
  reach: 'device',
  limits: { contextTokens: null, maxInputChars: 1, maxOutputChars: 1, maxBatch: 1 },
  capabilities: { structured: 'validated', incremental: false, offline: true, images: null },
}

describe('AssistantNotice', () => {
  const mount = (props: AssistantNoticeProps) => themed(React.createElement(AssistantNotice, { testID: 'notice', ...props }))

  it('names the missing language with its article and offers the download help', () => {
    const onHowToDownload = vi.fn()
    const view = mount({ cause: { state: 'unavailable', reason: 'language-missing' }, languageName: 'tedesco', onHowToDownload })
    expect(view.getByText('Il tedesco non è scaricato su questo telefono.')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Come scaricarlo' }))
    expect(onHowToDownload).toHaveBeenCalledTimes(1)
  })
  it('writes the article of a name that starts with a silent h, and the help of an unnamed language in its gender', () => {
    expect(mount({ cause: { state: 'unavailable', reason: 'language-missing' }, languageName: 'hindi' }).getByText('L’hindi non è scaricato su questo telefono.')).toBeTruthy()
    cleanup()
    const view = mount({ cause: { state: 'unavailable', reason: 'language-missing' }, onHowToDownload: vi.fn() })
    expect(view.getByRole('button', { name: 'Come scaricarla' })).toBeTruthy()
  })
  it('speaks of the device alone when the hub was never asked, and offers the settings only for the person’s own choice', () => {
    const cause = { state: 'unavailable', reason: 'not-supported' } as const
    const onOpenSettings = vi.fn()
    const own = mount({ cause, deviceOnly: 'by-choice', onOpenSettings })
    expect(own.getByText('Questo telefono non può farlo.')).toBeTruthy()
    fireEvent.click(own.getByRole('button', { name: 'Apri le impostazioni' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
    cleanup()
    const app = mount({ cause, deviceOnly: 'by-app', onOpenSettings })
    expect(app.getByText('Questo telefono non può farlo.')).toBeTruthy()
    expect(app.queryByRole('button')).toBeNull()
  })
  it('draws no action without its callback, and none for a cause that has no action', () => {
    expect(mount({ cause: { state: 'unavailable', reason: 'switched-off' } }).queryByRole('button')).toBeNull()
    cleanup()
    const view = mount({ cause: { state: 'unavailable', reason: 'hub-unreachable' }, onOpenSettings: vi.fn(), onHowToDownload: vi.fn() })
    expect(view.getByText('Non sei collegato all’hub.')).toBeTruthy()
    expect(view.queryByRole('button')).toBeNull()
  })
  it('opens the settings from a switched-off assistant', () => {
    const onOpenSettings = vi.fn()
    const view = mount({ cause: { state: 'unavailable', reason: 'switched-off' }, onOpenSettings })
    fireEvent.click(view.getByRole('button', { name: 'Apri le impostazioni' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })
  it('says "this device" off a phone', () => {
    setTestPlatform('web')
    const view = mount({ cause: { state: 'unavailable', reason: 'hub-not-configured' } })
    expect(view.getByText('Questo dispositivo non ha un assistente e l’hub non ne ha uno configurato.')).toBeTruthy()
  })
})

describe('AssistantConsentSheet', () => {
  const mount = (facts: Partial<AiSheetFacts>, onAnswer: (answer: AiConsentAnswer) => void) =>
    themed(React.createElement(AssistantConsentSheet, { visible: true, facts: { reach: 'hub-local', home: false, photos: 0, destinations: [], earlier: false, fellBack: true, ...facts }, onAnswer, testID: 'consent' }))
  const online = (provider: string, over: Partial<AiSheetDestination> = {}): AiSheetDestination => ({ provider, reach: 'hub-cloud', usesYourData: false, isNew: false, ...over })

  it('only Continue agrees', () => {
    const onAnswer = vi.fn()
    const view = mount({}, onAnswer)
    fireEvent.click(view.getByRole('button', { name: 'Continua' }))
    expect(onAnswer.mock.calls).toEqual([['granted']])
  })
  it('Not now declines', () => {
    const onAnswer = vi.fn()
    const view = mount({}, onAnswer)
    fireEvent.click(view.getByRole('button', { name: 'Non ora' }))
    expect(onAnswer.mock.calls).toEqual([['declined']])
  })
  it('closing it another way declines: Esc on the web dialog', () => {
    setTestPlatform('web')
    const onAnswer = vi.fn()
    const view = mount({}, onAnswer)
    // The web dialog listens for Esc once its opening animation ended (jsdom has no AnimationEvent: the prefixed name).
    act(() => {
      for (let el: HTMLElement | null = view.getByTestId('consent'); el !== null; el = el.parentElement) {
        el.dispatchEvent(new Event('animationend', { bubbles: true }))
        el.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }))
      }
    })
    act(() => {
      fireEvent.keyUp(document, { key: 'Escape' })
    })
    expect(onAnswer.mock.calls).toEqual([['declined']])
  })
  it('says the hub version, with the opening sentence when the shell fell back to the hub', () => {
    const view = mount({}, vi.fn())
    expect(view.getByText('Mandare il testo al tuo hub?')).toBeTruthy()
    expect(view.getByText('Questo telefono non può farlo da solo. Il testo viene mandato al tuo hub, che risponde con un suo modello.')).toBeTruthy()
    expect(view.getByText('Il testo non viene salvato nei registri.')).toBeTruthy()
  })
  it('leaves the opening sentence out when the person picked the hub', () => {
    const view = mount({ fellBack: false }, vi.fn())
    expect(view.getByText('Il testo viene mandato al tuo hub, che risponde con un suo modello.')).toBeTruthy()
    expect(view.queryByText(/non può farlo da solo/)).toBeNull()
  })
  it('says the online-service version of a text that is no chat', () => {
    const view = mount({ reach: 'hub-cloud' }, vi.fn())
    expect(view.getByText(/Il testo viene mandato al tuo hub e da lì a un servizio online\./)).toBeTruthy()
  })
  it('names the one online service that answers, and says what it may do with the text only when it may', () => {
    const plain = mount({ reach: 'hub-cloud', fellBack: false, destinations: [online('Online & co')] }, vi.fn())
    expect(plain.getByText('I messaggi vanno a Online & co, che risponde.')).toBeTruthy()
    expect(plain.queryByText(/migliorare i suoi modelli/)).toBeNull()
    cleanup()
    const marked = mount({ reach: 'hub-cloud', destinations: [online('Online & co', { usesYourData: true })] }, vi.fn())
    expect(marked.getByText('Può usare quello che mandi per migliorare i suoi modelli.')).toBeTruthy()
  })
  it('lists everybody who may answer, the hub’s own model too, with the mark and the news on their own rows', () => {
    const home: AiSheetDestination = { provider: 'Engine', reach: 'hub-local', usesYourData: false, isNew: false }
    const view = mount({ reach: 'hub-cloud', fellBack: false, destinations: [home, online('One'), online('Two', { usesYourData: true, isNew: true })] }, vi.fn())
    expect(view.getByText('È cambiato chi può rispondere. Risponde uno di questi:')).toBeTruthy()
    for (const name of ['Il tuo hub', 'One', 'Two']) expect(view.getByText(name)).toBeTruthy()
    expect(view.getAllByText('Può usare quello che mandi per migliorare i suoi modelli.')).toHaveLength(1)
    expect(view.getAllByText('Nuovo')).toHaveLength(1)
  })
  it('asks for the photo by its name and says that it asks for every one', () => {
    const view = mount({ reach: 'hub-cloud', photos: 1, fellBack: false, destinations: [online('One')] }, vi.fn())
    expect(view.getByText('Mandare la foto online?')).toBeTruthy()
    expect(view.getByText('Questa foto e i messaggi di questa chat vanno a One, che risponde.')).toBeTruthy()
    expect(view.getByText('Te lo chiediamo per ogni foto.')).toBeTruthy()
  })
  it('says that the earlier messages go too', () => {
    const view = mount({ reach: 'hub-cloud', earlier: true, fellBack: false, destinations: [online('One')] }, vi.fn())
    expect(view.getByText('Mandare questa chat online?')).toBeTruthy()
    expect(view.getByText('Vanno anche i messaggi precedenti di questa chat.')).toBeTruthy()
  })
})

describe('AssistantPage', () => {
  const base: AssistantPageProps = {
    settings: DEFAULT_ASSISTANT_SETTINGS,
    onEnabledChange: () => undefined,
    onEngineChoiceChange: () => undefined,
    deviceText: READY,
    deviceTranslation: READY,
    translationLanguages: ['italiano', 'tedesco', 'inglese'],
    hub: { state: 'consent-needed', reach: 'hub-local' },
  }
  const mount = (props: Partial<AssistantPageProps>) => themed(React.createElement(AssistantPage, { ...base, ...props }))

  it('draws the approved page, top to bottom', () => {
    const view = mount({ hub: { ...READY, reach: 'hub-local' } })
    const texts = [
      'Usa l’assistente nelle app',
      'Traduzioni e testi generati',
      'Dove lavora',
      'Automatico',
      'Questo telefono se può, altrimenti il tuo hub',
      'Solo questo telefono',
      'Il testo non esce mai da qui',
      'Sempre, anche se il telefono potrebbe farlo',
      'Cosa c’è adesso',
      'Testi su questo telefono',
      'Pronto',
      'Traduzioni su questo telefono',
      'Italiano, tedesco, inglese',
      'Pronte',
      'Modello sul tuo hub',
      'Disponibile',
      'La scelta si fa prima di cominciare. Un testo che il telefono rifiuta non viene poi mandato all’hub.',
    ]
    const all = view.container.textContent ?? ''
    let from = 0
    for (const text of texts) {
      const at = all.indexOf(text, from)
      expect(at, text).toBeGreaterThanOrEqual(0)
      from = at + text.length
    }
    expect(view.getAllByText('Il tuo hub')).toHaveLength(2)
  })
  it('the three places are one single choice, and a tap reports the place', () => {
    const onEngineChoiceChange = vi.fn()
    const view = mount({ onEngineChoiceChange })
    expect(view.getByRole('radiogroup', { name: 'Dove lavora' })).toBeTruthy()
    const radios = view.getAllByRole('radio')
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    fireEvent.click(view.getByTestId('assistant-choice-hub'))
    expect(onEngineChoiceChange.mock.calls).toEqual([['hub']])
  })
  it('the switch reports the new value', () => {
    const onEnabledChange = vi.fn()
    const view = mount({ onEnabledChange })
    const host = view.getByTestId('assistant-enabled')
    fireEvent.click(host.getAttribute('role') === 'switch' ? host : within(host).getByRole('switch'))
    expect(onEnabledChange.mock.calls).toEqual([[false]])
  })
  it('an answer that has not arrived is the loading look, never a word', () => {
    const unknown: AiAvailability = { state: 'unknown' }
    const view = mount({ deviceText: unknown, deviceTranslation: unknown, hub: unknown })
    for (const row of ['device-text', 'device-translation', 'hub']) {
      const state = view.getByTestId(`assistant-state-${row}`)
      expect(state.textContent).toBe('')
      expect(state.getAttribute('aria-label')).toBe('Verifica in corso')
    }
    expect(view.container.textContent).not.toMatch(/Non |Spento/)
    expect(view.queryByText('Italiano, tedesco, inglese')).toBeNull()
  })
  it('says "this device" off a phone', () => {
    setTestPlatform('web')
    const view = mount({})
    expect(view.getByText('Solo questo dispositivo')).toBeTruthy()
    expect(view.container.textContent).not.toMatch(/telefono/)
  })
})
