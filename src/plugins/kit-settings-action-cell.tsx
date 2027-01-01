/**
 * kit-settings-action-cell — an `addon-action-button` of a settings schema as a row (planning#1785). A one-shot
 * command, not a settings write: it runs `addons.custom` with what the button declares (static params, the draft's
 * values, the value it prompts for), asks first when the schema gives a `confirmMessage` or marks it dangerous, and
 * says the result or the error as text. Params, result text and assigned fields follow the admin UI's rules (the headless settings form).
 * The form runs it (`useSettingsActions`): Save, Discard and a change of the drawn fields remount the row while it runs.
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
import type { SettingsAction, SettingsField, SettingsValues } from './settings-form-model.js'

/** One press of an action row: the button, the draft it reads and the fields its result may fill. */
export interface ActionRequest {
  readonly button: SettingsAction
  readonly values: SettingsValues
  readonly onAssign?: ((assigned: Readonly<Record<string, string>>) => void) | undefined
}

export interface SettingsActions {
  /** The keys of the buttons whose command is on its way. */
  readonly running: ReadonlySet<string>
  readonly press: (request: ActionRequest) => void
}

/** Held by the form, not by the row: a row is remounted while its action runs, and a second press must still do nothing. */
export function useSettingsActions(): SettingsActions {
  const { t } = useTranslation()
  const { controller } = useConnection()
  const confirm = useConfirm()
  const prompt = usePrompt()
  const notice = useNotice()
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set())
  // A second press while the question or the command is open does nothing.
  const busy = useRef(new Set<string>())

  const send = async ({ button, values, onAssign }: ActionRequest, promptValue: string | undefined): Promise<void> => {
    const params = resolveActionParams(button, values ?? {})
    if (button.prompt !== undefined && promptValue !== undefined) params[button.prompt.param] = promptValue
    const client = controller.getSystem()?.trpcClient
    setRunning((current) => new Set([...current, button.key]))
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
      setRunning((current) => new Set([...current].filter((key) => key !== button.key)))
    }
  }

  const run = async (request: ActionRequest): Promise<void> => {
    const { button } = request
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
    await send(request, promptValue)
  }

  const press = (request: ActionRequest): void => {
    const { key } = request.button
    if (busy.current.has(key)) return
    busy.current.add(key)
    void run(request).finally(() => {
      busy.current.delete(key)
    })
  }

  return { running, press }
}

export function ActionCell({ field, values, onAssign, actions, last }: CellProps & { readonly field: Extract<SettingsField, { kind: 'action' }>; readonly actions: SettingsActions }): React.JSX.Element {
  const { t } = useTranslation()
  const { button } = field
  const running = actions.running.has(button.key)

  return (
    <Row
      label={button.label}
      {...(field.description !== undefined ? { description: field.description } : {})}
      {...(running ? { value: t('v2.kitSettings.actionRunning') } : {})}
      disabled={running}
      danger={button.variant === 'danger'}
      onPress={() => actions.press({ button, values: values ?? {}, onAssign })}
      wrap
      last={last}
    />
  )
}
