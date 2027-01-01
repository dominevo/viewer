/**
 * kit-settings-action-cell — an `addon-action-button` of a settings schema as a row (planning#1785). A one-shot
 * command, not a settings write: it runs `addons.custom` with what the button declares (static params, the draft's
 * values, the value it prompts for), asks first when the schema gives a `confirmMessage` or marks it dangerous, and
 * says the result or the error as text. Params, result text and assigned fields follow the admin UI's rules (the headless settings form).
 */
import React, { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { assignResult, formatSuccess, resolveActionParams } from '@dominevo/ui-library/headless'

import { useConfirm, useNotice, usePrompt } from '../components/ui/confirm.js'
import { Row } from '../components/ui/Row.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, isCapClient } from '../data/cap-query.js'
import { commandErrorText, commandErrorTitle } from '../lib/command-error-text.js'
import { log } from '../lib/logger.js'
import type { CellProps } from './kit-settings-fields.js'
import type { SettingsField } from './settings-form-model.js'

export function ActionCell({ field, values, onAssign, last }: CellProps & { readonly field: Extract<SettingsField, { kind: 'action' }> }): React.JSX.Element {
  const { t } = useTranslation()
  const { controller } = useConnection()
  const confirm = useConfirm()
  const prompt = usePrompt()
  const notice = useNotice()
  const [running, setRunning] = useState(false)
  // A second press while the question or the command is open does nothing.
  const busy = useRef(false)
  const { button } = field

  const send = async (promptValue: string | undefined): Promise<void> => {
    const params = resolveActionParams(button, values ?? {})
    if (button.prompt !== undefined && promptValue !== undefined) params[button.prompt.param] = promptValue
    const client = controller.getSystem()?.trpcClient
    setRunning(true)
    try {
      if (!isCapClient(client)) throw new Error('not connected')
      const result: unknown = await capMutateOrThrow(client, 'addons', 'custom', { addonId: button.addonId, action: button.action, input: params })
      const assigned = assignResult(button, result)
      if (Object.keys(assigned).length > 0) onAssign?.(assigned)
      const said = button.successMessage === undefined ? '' : formatSuccess(button, result).trim()
      notice({ title: button.label, message: said === '' ? t('v2.kitSettings.actionDone') : said })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.warn('plugin:settings-form', 'action failed', { addonId: button.addonId, action: button.action, message })
      notice({ title: commandErrorTitle(t, error, t('v2.kitSettings.actionFailed')), message: commandErrorText(t, error, message) })
    } finally {
      setRunning(false)
    }
  }

  const run = async (): Promise<void> => {
    let promptValue: string | undefined
    if (button.prompt !== undefined) {
      const { title, message, placeholder } = button.prompt
      const typed = await prompt({ title: title ?? button.label, ...(message !== undefined ? { message } : {}), ...(placeholder !== undefined ? { placeholder } : {}) })
      if (typed === null) return
      promptValue = typed
    }
    const destructive = button.variant === 'danger'
    if (button.confirmMessage !== undefined || destructive) {
      const agreed = await confirm({ title: button.label, ...(button.confirmMessage !== undefined ? { message: button.confirmMessage } : {}), confirmLabel: button.buttonLabel, destructive })
      if (!agreed) return
    }
    await send(promptValue)
  }

  const press = (): void => {
    if (busy.current) return
    busy.current = true
    void run().finally(() => {
      busy.current = false
    })
  }

  return (
    <Row
      label={button.label}
      {...(field.description !== undefined ? { description: field.description } : {})}
      {...(running ? { value: t('v2.kitSettings.actionRunning') } : {})}
      disabled={running}
      danger={button.variant === 'danger'}
      onPress={press}
      wrap
      last={last}
    />
  )
}
