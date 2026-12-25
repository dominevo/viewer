import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { afterAll, describe, expect, it } from 'vitest'

import i18n from '../../app/i18n.js'
import { NOT_FOR_YOUR_ACCOUNT_KEY, refusalAwareKey } from '../../auth/forbidden.js'
import { ncCommandErrorKey, ncNotConnectedError, ncReadErrorKey } from '../../data/nc-errors.js'
import {
  CommandAnswerUnreadableError,
  commandErrorForPerson,
  commandErrorKey,
  commandErrorShortText,
  commandErrorText,
  commandErrorTitle,
  isCommandOutcomeUnknown,
  readErrorText,
} from '../command-error-text.js'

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

  it.each([
    ['en', 'Not sent', 'Outcome unknown', 'Not connected to the hub'],
    ['it', 'Non inviato', 'Esito sconosciuto', "Non connesso all'hub"],
  ])('has a short form, a neutral title and a sentence for a read, in %s', async (language, notSent, unknown, read) => {
    await i18n.changeLanguage(language)
    expect(commandErrorShortText(i18n.t, new HubNotConnectedError(), 'other')).toBe(notSent)
    expect(commandErrorShortText(i18n.t, new CommandOutcomeUnknownError(), 'other')).toBe(unknown)
    expect(commandErrorShortText(i18n.t, new Error('no'), 'other')).toBe('other')
    // A command that was not sent did fail: only the unknown outcome changes the title.
    expect(commandErrorTitle(i18n.t, new CommandOutcomeUnknownError(), 'Could not save')).toBe(unknown)
    expect(commandErrorTitle(i18n.t, new HubNotConnectedError(), 'Could not save')).toBe('Could not save')
    for (const error of [new HubNotConnectedError(), new CommandOutcomeUnknownError()]) {
      expect(readErrorText(i18n.t, error, 'other')).toBe(read)
    }
    expect(readErrorText(i18n.t, new Error('no'), 'other')).toBe('other')
  })

  it('an answer that cannot be read is a command that ran, not one that failed', async () => {
    await i18n.changeLanguage('en')
    const error = new CommandAnswerUnreadableError('pruneFootage answer unreadable')
    expect(isCommandOutcomeUnknown(error)).toBe(true)
    expect(isCommandOutcomeUnknown(new HubNotConnectedError())).toBe(false)
    expect(commandErrorText(i18n.t, error, 'other')).toBe('The hub answered, but its answer could not be read. Check before trying again.')
    expect(commandErrorShortText(i18n.t, error, 'other')).toBe('Outcome unknown')
  })

  it('a notification-center read never speaks of a command', () => {
    expect(ncReadErrorKey(new CommandOutcomeUnknownError())).toBe('v2.personalDevice.hubNoClient')
    expect(ncReadErrorKey(ncNotConnectedError())).toBe('v2.nc.rules.editor.notConnected')
    expect(ncReadErrorKey(new Error('the hub refused'))).toBeUndefined()
  })

  it('is what the two older choosers of a failure text answer too', () => {
    expect(ncCommandErrorKey(new HubNotConnectedError())).toBe('v2.commandError.notSent')
    expect(ncCommandErrorKey(ncNotConnectedError())).toBe('v2.nc.rules.editor.notConnected')
    expect(ncCommandErrorKey(new Error('the hub refused'))).toBeUndefined()
    expect(refusalAwareKey(new CommandOutcomeUnknownError(), 'fallback')).toBe('v2.commandError.outcomeUnknown')
    expect(refusalAwareKey(new Error('FORBIDDEN: no'), 'fallback')).toBe(NOT_FOR_YOUR_ACCOUNT_KEY)
    expect(refusalAwareKey(new Error('the hub refused'), 'fallback')).toBe('fallback')
  })
})
