/**
 * kit-settings-form — `SettingsSchemaForm` (planning#945): an addon's settings, drawn from the schema
 * the hub serves for them (`addonSettings.getScopedSettings`, the same one the admin UI derives its
 * form from), so one definition has two renderers. Edits stay in a local draft until Save; Discard
 * puts the served values back. A secret is set / not set, replaced or removed; an administrator may ask to see it (`use-secret-reveal`),
 * and every eye shuts after a Save, when the stored view is read again.
 *
 * The hub refuses `updateScopedSettings` to a non-admin, so a caller shows this only behind
 * `useKitIsAdmin()`; the refusal is still surfaced, never swallowed.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { SaveDiscardBar } from '../components/ui/SaveDiscardBar.js'
import { SaveBarEntry, useSaveSlot, type SaveSlotStore } from '../components/ui/save-slot.js'
import { Section } from '../components/ui/Section.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { useNotice } from '../components/ui/confirm.js'
import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, capQuery, isCapClient } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { useSettingsActions } from './kit-settings-action-cell.js'
import { FieldCell } from './kit-settings-fields.js'
import { buildPatch, fieldVisible, initialValues, parseSettingsSchema, sameValue, type SettingsSchema, type SettingsSection, type SettingsValues } from './settings-form-model.js'
import { commandErrorText, commandErrorTitle } from '../lib/command-error-text.js'

export type SettingsScope = 'cluster' | 'device-defaults' | 'node'

export interface SettingsSchemaFormProps {
  /** The addon whose settings these are (`media-library`'s addon id). */
  readonly addonId: string
  /** The capability that declares the schema (`media-library`). */
  readonly cap: string
  /** Default `cluster`. */
  readonly scope?: SettingsScope
  /** Only for the `node` scope. */
  readonly nodeId?: string
  /** Show only these sections (by id); default all. */
  readonly sectionIds?: readonly string[]
  /** Show only these fields (by key); default all. With `sectionIds`, a field must pass both. */
  readonly fieldKeys?: readonly string[]
}

/** One Save: what it sends, and how often each of those keys had been edited by then. */
interface SentPatch {
  readonly patch: SettingsValues
  readonly edits: ReadonlyMap<string, number>
}

/** Keys an app asked for that its schema does not have, already said. */
const saidUnknownKeys = new Set<string>()

/** The sections and fields the caller picked. A section with nothing to show is not drawn. */
function pickedSections(schema: SettingsSchema, sectionIds: readonly string[] | undefined, fieldKeys: readonly string[] | undefined): readonly SettingsSection[] {
  return schema.sections
    .filter((section) => sectionIds === undefined || sectionIds.includes(section.id))
    .map((section) => (fieldKeys === undefined ? section : { ...section, fields: section.fields.filter((field) => fieldKeys.includes(field.key)) }))
}

function Note({ text, tone }: { readonly text: string; readonly tone?: 'danger' }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={[styles.note, { color: tone === 'danger' ? colors.danger : colors.foregroundSubtle }]}>{text}</Text>
}

interface FormBarProps {
  readonly slot: SaveSlotStore | null
  readonly pending: number
  readonly message: string
  readonly saving: boolean
  readonly invalid: boolean
  readonly onSave: () => void
  readonly onDiscard: () => void
}

/** The form's bar: handed to the scroller around with its count, so several forms share one; drawn here with none. */
function FormBar({ slot, pending, message, saving, invalid, onSave, onDiscard }: FormBarProps): React.JSX.Element {
  if (slot === null) return <SaveDiscardBar message={message} onSave={onSave} onDiscard={onDiscard} saving={saving} saveDisabled={invalid} />
  // One form says its own line; the bar counts across several.
  return <SaveBarEntry store={slot} pending={pending} message={message} dirty saving={saving} invalid={invalid} onSave={onSave} onDiscard={onDiscard} />
}

/**
 * One draft per addon, node, hub and person: what was typed for one is never shown, or saved, for another. A new session
 * of the same person keeps it.
 */
export function SettingsSchemaForm(props: SettingsSchemaFormProps): React.JSX.Element {
  const { server, personEpoch } = useServer()
  return <SettingsForm key={JSON.stringify([props.addonId, props.cap, props.scope ?? 'cluster', props.nodeId ?? null, server?.id ?? null, personEpoch])} {...props} />
}

function SettingsForm({ addonId, cap, scope = 'cluster', nodeId, sectionIds, fieldKeys }: SettingsSchemaFormProps): React.JSX.Element {
  // Its bar must render whenever it does: that is when the bar asks whether this form is still shown.
  'use no memo'
  const { t } = useTranslation()
  const { controller, state } = useConnection()
  const queryClient = useQueryClient()
  const notice = useNotice()
  const slot = useSaveSlot()
  const target = useMemo(() => ({ addonId, cap, scope, ...(nodeId !== undefined ? { nodeId } : {}) }), [addonId, cap, scope, nodeId])
  const queryKey = useMemo(() => ['plugin', 'kit-settings-form', target] as const, [target])

  const served = useQuery({
    queryKey,
    enabled: state === 'connected',
    queryFn: async (): Promise<SettingsSchema | null> => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      const raw = await capQuery(client, 'addonSettings', 'getScopedSettings', target, { rethrow: true })
      return parseSettingsSchema(raw)
    },
  })

  const [draft, setDraft] = useState<SettingsValues>({})
  /** By field key, bumped when Discard or a Save clears it: a cell keeps typed text of its own, so it is remounted from the values. */
  const [remounts, setRemounts] = useState<Readonly<Record<string, number>>>({})
  /** By field key, how often the draft was edited: a Save clears no key edited again while it ran. */
  const edits = useRef(new Map<string, number>())
  const actions = useSettingsActions()
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set())
  const schema = served.data ?? null
  const initial = useMemo(() => (schema === null ? {} : initialValues(schema)), [schema])
  const sections = useMemo(() => (schema === null ? [] : pickedSections(schema, sectionIds, fieldKeys)), [schema, sectionIds, fieldKeys])
  const drawn = useMemo(() => new Set(sections.flatMap((section) => section.fields.map((field) => field.key))), [sections])
  // Only a drawn field is read from the draft: the rest keep what the hub served, so they are never sent.
  const values = useMemo(() => ({ ...initial, ...Object.fromEntries(Object.entries(draft).filter(([key]) => drawn.has(key))) }), [initial, draft, drawn])
  const patch = useMemo(() => (schema === null ? {} : buildPatch(schema, initial, values)), [schema, initial, values])
  const pending = Object.keys(patch).length

  const touch = useCallback((keys: readonly string[]) => {
    for (const key of keys) edits.current.set(key, (edits.current.get(key) ?? 0) + 1)
  }, [])
  const change = useCallback(
    (changed: SettingsValues) => {
      touch(Object.keys(changed))
      setDraft((current) => ({ ...current, ...changed }))
    },
    [touch],
  )
  const drop = (keys: readonly string[]): void => setDraft((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))))
  /** A cell whose text stopped being a value puts back what its key held before: the served value is no draft at all. */
  const revert = (key: string, before: unknown): void => {
    if (!sameValue(before, initial[key])) return change({ [key]: before })
    touch([key])
    drop([key])
  }
  /** The cells of these keys give up their draft and the text typed in them. What is not named here keeps both. */
  const clear = (keys: readonly string[]): void => {
    drop(keys)
    remount(keys)
  }
  const remount = (keys: readonly string[]): void => setRemounts((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, (current[key] ?? 0) + 1])) }))
  /** A secret cell drawn again has its eye shut; what is typed in it is the draft's and stays. */
  const shutEyes = (): void => remount((schema?.sections ?? []).flatMap((section) => section.fields.filter((field) => field.kind === 'secret').map((field) => field.key)))

  const save = useMutation({
    mutationFn: async ({ patch: sent }: SentPatch): Promise<void> => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      await capMutateOrThrow(client, 'addonSettings', 'updateScopedSettings', { ...target, patch: sent })
    },
    onSuccess: async (_answer, sent) => {
      clear(Object.keys(sent.patch).filter((key) => edits.current.get(key) === sent.edits.get(key)))
      shutEyes()
      await queryClient.invalidateQueries({ queryKey })
    },
    onError: (error: Error) => {
      log.warn('plugin:settings-form', 'save refused', { addonId, cap, message: error.message })
      notice({ title: commandErrorTitle(t, error, t('v2.kitSettings.saveFailed')), message: commandErrorText(t, error, error.message) })
    },
  })

  useEffect(() => {
    if (schema === null || fieldKeys === undefined) return
    const known = new Set(schema.sections.flatMap((section) => section.fields.map((field) => field.key)))
    const keys = fieldKeys.filter((key) => !known.has(key) && !saidUnknownKeys.has(`${addonId}/${cap}/${key}`))
    if (keys.length === 0) return
    for (const key of keys) saidUnknownKeys.add(`${addonId}/${cap}/${key}`)
    log.warn('plugin:settings-form', 'unknown field key', { addonId, cap, keys })
  }, [schema, fieldKeys, addonId, cap])

  const assign = useCallback(
    (assigned: Readonly<Record<string, string>>) => {
      const kept = Object.entries(assigned).filter(([key]) => drawn.has(key))
      const left = Object.keys(assigned).filter((key) => !drawn.has(key))
      if (left.length > 0) log.warn('plugin:settings-form', 'action result not assigned', { addonId, cap, keys: left })
      if (kept.length > 0) change(Object.fromEntries(kept))
    },
    [drawn, change, addonId, cap],
  )

  const onValidity = useCallback((id: string, valid: boolean) => {
    setInvalid((current) => {
      if (valid === !current.has(id)) return current
      const next = new Set(current)
      if (valid) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  if (served.isError) return <Note tone="danger" text={t('v2.kitSettings.unavailable')} />
  if (served.data === undefined) return served.isPending ? <SkeletonBox style={styles.skeleton} /> : <Note text={t('v2.kitSettings.unavailable')} />
  if (schema === null) return <Note text={t('v2.kitSettings.unavailable')} />

  return (
    <View style={styles.form}>
      {sections.map((section) => {
        const visible = section.fields.filter((field) => fieldVisible(field, values))
        if (visible.length === 0) return null
        return (
          <Section key={section.id} title={section.title}>
            {section.description !== undefined ? <Note text={section.description} /> : null}
            {visible.map((field, index) => (
              <FieldCell
                key={`${remounts[field.key] ?? 0}:${field.key}`}
                id={field.key}
                field={field}
                value={values[field.key]}
                original={initial[field.key]}
                last={index === visible.length - 1}
                onValidity={onValidity}
                onChange={(next) => change({ [field.key]: next })}
                onRevert={(before) => revert(field.key, before)}
                values={values}
                onAssign={assign}
                actions={actions}
              />
            ))}
          </Section>
        )
      })}
      {pending > 0 || invalid.size > 0 ? (
        <FormBar
          slot={slot}
          pending={pending}
          message={pending > 0 ? t('v2.kitSettings.pending', { count: pending }) : t('v2.kitSettings.invalidNumber')}
          onDiscard={() => clear([...drawn])}
          onSave={() => save.mutate({ patch, edits: new Map(edits.current) })}
          saving={save.isPending}
          invalid={invalid.size > 0}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: SPACING.xl },
  skeleton: { height: 120, width: '100%' },
  note: { fontSize: TYPOGRAPHY.size.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
})
