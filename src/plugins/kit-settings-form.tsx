/**
 * kit-settings-form — `SettingsSchemaForm` (planning#945): an addon's settings, drawn from the schema
 * the hub serves for them (`addonSettings.getScopedSettings`, the same one the admin UI derives its
 * form from), so one definition has two renderers. Edits stay in a local draft until Save; Discard
 * puts the served values back. A secret is write-only: set / not set, set, replace, remove, never read.
 *
 * The hub refuses `updateScopedSettings` to a non-admin, so a caller shows this only behind
 * `useKitIsAdmin()`; the refusal is still surfaced, never swallowed.
 */
import React, { useCallback, useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { Button } from '../components/ui/Button.js'
import { Section } from '../components/ui/Section.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { useNotice } from '../components/ui/confirm.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, capQuery, isCapClient } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { FieldCell } from './kit-settings-fields.js'
import { buildPatch, fieldVisible, initialValues, parseSettingsSchema, type SettingsSchema, type SettingsValues } from './settings-form-model.js'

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
}

function Note({ text, tone }: { readonly text: string; readonly tone?: 'danger' }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={[styles.note, { color: tone === 'danger' ? colors.danger : colors.foregroundSubtle }]}>{text}</Text>
}

export function SettingsSchemaForm({ addonId, cap, scope = 'cluster', nodeId, sectionIds }: SettingsSchemaFormProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { controller, state } = useConnection()
  const queryClient = useQueryClient()
  const notice = useNotice()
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
  /** Bumped on Discard and Save: a cell keeps typed text of its own, so every cell is remounted from the values. */
  const [epoch, setEpoch] = useState(0)
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set())
  const schema = served.data ?? null
  const initial = useMemo(() => (schema === null ? {} : initialValues(schema)), [schema])
  const values = useMemo(() => ({ ...initial, ...draft }), [initial, draft])
  const patch = useMemo(() => (schema === null ? {} : buildPatch(schema, initial, values)), [schema, initial, values])
  const pending = Object.keys(patch).length

  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      await capMutateOrThrow(client, 'addonSettings', 'updateScopedSettings', { ...target, patch })
    },
    onSuccess: async () => {
      setDraft({})
      setInvalid(new Set())
      setEpoch((n) => n + 1)
      await queryClient.invalidateQueries({ queryKey })
    },
    onError: (error: Error) => {
      log.warn('plugin:settings-form', 'save refused', { addonId, cap, message: error.message })
      notice({ title: t('v2.kitSettings.saveFailed'), message: error.message })
    },
  })

  const onValidity = useCallback((id: string, valid: boolean) => {
    setInvalid((current) => {
      if (valid === !current.has(id)) return current
      const next = new Set(current)
      if (valid) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const discard = (): void => {
    setDraft({})
    setInvalid(new Set())
    setEpoch((n) => n + 1)
  }

  if (served.isError) return <Note tone="danger" text={t('v2.kitSettings.unavailable')} />
  if (served.data === undefined) return served.isPending ? <SkeletonBox style={styles.skeleton} /> : <Note text={t('v2.kitSettings.unavailable')} />
  if (schema === null) return <Note text={t('v2.kitSettings.unavailable')} />

  const sections = sectionIds === undefined ? schema.sections : schema.sections.filter((section) => sectionIds.includes(section.id))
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
                key={`${epoch}:${field.key}`}
                id={field.key}
                field={field}
                value={values[field.key]}
                original={initial[field.key]}
                last={index === visible.length - 1}
                onValidity={onValidity}
                onChange={(next) => setDraft((current) => ({ ...current, [field.key]: next }))}
                values={values}
              />
            ))}
          </Section>
        )
      })}
      {pending > 0 || invalid.size > 0 ? (
        <View style={[styles.bar, { backgroundColor: colors.backgroundElevated, borderColor: colors.border }]}>
          <Text style={[styles.count, { color: colors.foregroundMuted }]}>{pending > 0 ? t('v2.kitSettings.pending', { count: pending }) : t('v2.kitSettings.invalidNumber')}</Text>
          <Button label={t('v2.kitSettings.discard')} kind="secondary" onPress={discard} disabled={save.isPending} />
          <Button label={t('v2.kitSettings.save')} onPress={() => save.mutate()} busy={save.isPending} disabled={invalid.size > 0} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: SPACING.xl },
  skeleton: { height: 120, width: '100%' },
  note: { fontSize: TYPOGRAPHY.size.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
  bar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.lg, borderWidth: 1, borderRadius: RADIUS.lg },
  count: { flex: 1, fontSize: TYPOGRAPHY.size.md },
})
