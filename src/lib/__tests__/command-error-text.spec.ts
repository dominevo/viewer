import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { afterAll, describe, expect, it } from 'vitest'

import i18n from '../../app/i18n.js'
import { NOT_FOR_YOUR_ACCOUNT_KEY, refusalAwareKey } from '../../auth/forbidden.js'
import { ncErrorKey, ncNotConnectedError } from '../../data/nc-errors.js'
import { commandErrorForPerson, commandErrorKey, commandErrorText } from '../command-error-text.js'

const WORDS = {
  en: {
    notSent: 'Not connected: the command was not sent.',
    unknown: 'Connection lost: it is not known whether the command was carried out. Check before trying again.',
  },
  it: {
    notSent: 'Non connesso: il comando non è stato inviato.',
    unknown: 'Connessione persa: non si sa se il comando è stato eseguito. Controlla prima di riprovare.',
  },
} as const

describe('what a person reads when a command got no answer', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en')
  })

  it.each(['en', 'it'] as const)('says which of the two happened, in %s', async (language) => {
    await i18n.changeLanguage(language)
    expect(commandErrorText(i18n.t, new HubNotConnectedError(), 'other')).toBe(WORDS[language].notSent)
    expect(commandErrorText(i18n.t, new CommandOutcomeUnknownError(), 'other')).toBe(WORDS[language].unknown)
  })

  it('leaves any other error to the place that shows it', () => {
    for (const error of [new Error('the hub refused'), 'text', null, undefined]) {
      expect(commandErrorKey(error)).toBeUndefined()
      expect(commandErrorText(i18n.t, error, 'what it shows today')).toBe('what it shows today')
    }
    const refused = new Error('the hub refused')
    expect(commandErrorForPerson(i18n.t, refused)).toBe(refused)
  })

  it('is what the two older choosers of a failure text answer too', () => {
    expect(ncErrorKey(new HubNotConnectedError())).toBe('v2.commandError.notSent')
    expect(ncErrorKey(ncNotConnectedError())).toBe('v2.nc.rules.editor.notConnected')
    expect(ncErrorKey(new Error('the hub refused'))).toBeUndefined()
    expect(refusalAwareKey(new CommandOutcomeUnknownError(), 'fallback')).toBe('v2.commandError.outcomeUnknown')
    expect(refusalAwareKey(new Error('FORBIDDEN: no'), 'fallback')).toBe(NOT_FOR_YOUR_ACCOUNT_KEY)
    expect(refusalAwareKey(new Error('the hub refused'), 'fallback')).toBe('fallback')
  })
})
