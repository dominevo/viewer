/**
 * kit-settings-fields — one cell per field kind of `SettingsSchemaForm` (planning#945), drawn with the
 * viewer's own rows (`ToggleRow`, `SelectRow`, `Row`, `TextField`, `ChipMultiselect`, `Button`). A cell holds no state of
 * the document: it shows the draft value it is given and reports a change; the form owns the draft
 * and the Save. A secret cell never shows a stored value, only whether one is set.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { appendPath, decodePathList, encodePathList, removePathAt, visiblePathRows } from '@dominevo/ui-library/headless'

import { ChevronDown, ChevronUp, Plus, Trash2 } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, ICON, RADIUS, SPACING, TYPOGRAPHY, controlHitSlop } from '../theme/tokens.js'
import { Button } from '../components/ui/Button.js'
import { ChipMultiselect } from '../components/ui/ChipMultiselect.js'
import { FolderSheet } from '../components/ui/FolderSheet.js'
import { SelectRow } from '../components/ui/SelectRow.js'
import { TextField } from '../components/ui/TextField.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { ActionCell, type SettingsActions } from './kit-settings-action-cell.js'
import { TimeCell } from './kit-settings-time-cell.js'
import { kitPathSource, PathBrowseUnavailableError, type PathBrowseCall } from './kit-path-source.js'
import { useCapClient } from './kit-cap-client.js'
import {
  addRow,
  fieldVisible,
  moveRow,
  originalRowFor,
  parseNumberInput,
  pathNodeId,
  removeRow,
  replaceRow,
  rowsOf,
  rowTitle,
  sameValue,
  SECRET_CLEAR,
  secretState,
  stripHtml,
  type SettingsField,
  type SettingsRow,
  type SettingsValues,
} from './settings-form-model.js'

export interface CellProps {
  readonly field: SettingsField
  /** The draft value. */
  readonly value: unknown
  /** What the hub served: a secret reverts to it. A cell holds typed text, so the form remounts it on Discard and Save. */
  readonly original: unknown
  readonly onChange: (value: unknown) => void
  /** The typed text stopped being a value: the draft goes back to `before`, what it held when that edit began. */
  readonly onRevert: (before: unknown) => void
  /** A cell whose typed text is not a valid value says so; the form then blocks Save. */
  readonly onValidity: (id: string, valid: boolean) => void
  readonly id: string
  readonly last: boolean
  /** The field's siblings (the form's values, or its row's): a path field may browse the node another field holds. */
  readonly values?: SettingsValues
  /** An action's result fills these fields of the draft. Absent where an action is not run. */
  readonly onAssign?: (assigned: Readonly<Record<string, string>>) => void
  /** The form's action runner. Absent where an action is not run. */
  readonly actions?: SettingsActions
}

function Frame({ label, description, last, children }: { readonly label?: string; readonly description?: string | undefined; readonly last: boolean; readonly children?: React.ReactNode }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.frame, { borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.borderSubtle }]}>
      {label !== undefined ? <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text> : null}
      {description !== undefined && description !== '' ? <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{description}</Text> : null}
      {children}
    </View>
  )
}

function Input({ value, onChangeText, label, secure = false, multiline = false, keyboard, autoFocus = false }: { readonly value: string; readonly onChangeText: (text: string) => void; readonly label: string; readonly secure?: boolean; readonly multiline?: boolean; readonly keyboard?: 'default' | 'numeric' | 'url'; readonly autoFocus?: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      secureTextEntry={secure}
      multiline={multiline}
      autoCapitalize="none"
      autoCorrect={false}
      autoFocus={autoFocus}
      {...(keyboard !== undefined ? { keyboardType: keyboard === 'numeric' ? 'numeric' : keyboard === 'url' ? 'url' : 'default' } : {})}
      accessibilityLabel={label}
      style={[styles.input, multiline ? styles.multiline : null, { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border }]}
    />
  )
}

function MiniButton({ label, onPress, kind = 'secondary' }: { readonly label: string; readonly onPress: () => void; readonly kind?: 'secondary' | 'danger' }): React.JSX.Element {
  return <Button label={label} onPress={onPress} kind={kind} />
}

function NumberCell({ field, value, original, onChange, onRevert, onValidity, id, last }: CellProps & { readonly field: Extract<SettingsField, { kind: 'number' }> }): React.JSX.Element {
  const { t } = useTranslation()
  const [textValue, setTextValue] = useState<string | null>(null)
  /** What the key held at the first keystroke, and what the hub served then. */
  const began = useRef({ value, original })
  const shown = textValue ?? (typeof value === 'number' ? String(value) : '')
  const bounds = { required: field.required, ...(field.min !== undefined ? { min: field.min } : {}), ...(field.max !== undefined ? { max: field.max } : {}), ...(field.step !== undefined ? { step: field.step } : {}) }
  const parsed = parseNumberInput(shown, bounds)
  const invalid = textValue !== null && !parsed.ok
  // A cell that leaves the screen takes its typed text with it: it must not go on blocking Save.
  useEffect(() => () => onValidity(id, true), [id, onValidity])
  return (
    <Frame label={field.unit !== undefined ? `${field.label} (${field.unit})` : field.label} description={field.description} last={last}>
      <TextField
        value={shown}
        label={field.label}
        placeholder=""
        keyboardType="numeric"
        autoCapitalize="none"
        {...(invalid ? { error: t('v2.kitSettings.invalidNumber') } : {})}
        onChangeText={(next) => {
          if (textValue === null) began.current = { value, original }
          setTextValue(next)
          const result = parseNumberInput(next, bounds)
          onValidity(id, result.ok)
          // A valid beginning of an invalid number ("1" of "15") is not kept: a hidden cell would have it sent.
          // Served values that moved since (a Save while typing) are what the key holds now.
          if (result.ok) onChange(result.value)
          else onRevert(Object.is(began.current.original, original) ? began.current.value : original)
        }}
      />
    </Frame>
  )
}

function SecretCell({ field, value, original, onChange, last }: CellProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [typing, setTyping] = useState(false)
  const state = secretState(original, value)
  const stateLabel = { set: t('v2.kitSettings.secretSet'), 'not-set': t('v2.kitSettings.secretNotSet'), 'will-change': t('v2.kitSettings.secretWillChange'), 'will-clear': t('v2.kitSettings.secretWillClear') }[state]
  const stateColor = state === 'set' ? colors.success : state === 'not-set' ? colors.foregroundSubtle : colors.warning
  const undo = (): void => {
    setTyping(false)
    onChange(original)
  }
  return (
    <Frame label={field.label} description={field.description} last={last}>
      <Text style={[styles.hint, { color: stateColor }]}>{stateLabel}</Text>
      {typing ? (
        <Input
          value={typeof value === 'string' ? value : ''}
          label={`${field.label} — ${t('v2.kitSettings.secretNewValue')}`}
          secure
          autoFocus
          onChangeText={(next) => onChange(next === '' ? original : next)}
        />
      ) : null}
      <View style={styles.actions}>
        {!typing && state !== 'will-clear' ? <MiniButton label={state === 'not-set' ? t('v2.kitSettings.secretSetAction') : t('v2.kitSettings.secretReplaceAction')} onPress={() => setTyping(true)} /> : null}
        {state === 'set' && !typing ? <MiniButton kind="danger" label={t('v2.kitSettings.secretClearAction')} onPress={() => onChange(SECRET_CLEAR)} /> : null}
        {state === 'will-change' || state === 'will-clear' || typing ? <MiniButton label={t('v2.kitSettings.secretUndoAction')} onPress={undo} /> : null}
      </View>
    </Frame>
  )
}

function MultiSelectCell({ field, value, onChange, last }: CellProps & { readonly field: Extract<SettingsField, { kind: 'multiselect' }> }): React.JSX.Element {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const selected = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  const known = new Set(field.options.map((option) => option.value))
  const options = [...field.options, ...selected.filter((item) => !known.has(item)).map((item) => ({ value: item, label: item }))]
  const toggle = (item: string): void => onChange(selected.includes(item) ? selected.filter((current) => current !== item) : [...selected, item])
  const add = (): void => {
    const next = draft.trim()
    if (next === '') return
    if (!selected.includes(next)) onChange([...selected, next])
    setDraft('')
  }
  return (
    <Frame label={field.label} description={field.description} last={last}>
      <ChipMultiselect options={options} selected={selected} onToggle={toggle} />
      {field.creatable ? (
        <View style={styles.actions}>
          <View style={styles.grow}>
            <Input value={draft} label={t('v2.kitSettings.addValue')} onChangeText={setDraft} />
          </View>
          <MiniButton label={t('v2.kitSettings.addRow')} onPress={add} />
        </View>
      ) : null}
    </Frame>
  )
}

function IconButton({ label, onPress, children }: { readonly label: string; readonly onPress: () => void; readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={controlHitSlop(CONTROL.md)} style={styles.iconButton}>
      {children}
    </Pressable>
  )
}

function ArrayCell({ field, value, original, onChange, onRevert, onValidity, id, last }: CellProps & { readonly field: Extract<SettingsField, { kind: 'array' }> }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const rows = rowsOf(value)
  const originals = rowsOf(original)
  const set = (next: readonly SettingsRow[]): void => onChange(next)
  return (
    <Frame label={field.label} description={field.description} last={last}>
      {rows.length === 0 ? <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{field.emptyMessage ?? t('v2.kitSettings.noRows')}</Text> : null}
      {rows.map((row, index) => {
        const source = originalRowFor(originals, row, index, field.itemIdKey)
        const visible = field.itemFields.filter((item) => fieldVisible(item, row))
        return (
          <View key={`${String(row[field.itemIdKey] ?? '')}:${index}`} style={[styles.rowCard, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <View style={styles.rowHead}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={1}>{rowTitle(row, index, field.rowTitleTemplate, { row: (position) => t('v2.kitSettings.rowN', { count: position }), missing: t('v2.kitSettings.rowMissing') })}</Text>
              {field.reorderable ? (
                <>
                  <IconButton label={t('v2.kitSettings.moveUp')} onPress={() => set(moveRow(rows, index, -1))}><ChevronUp size={ICON.lg} color={index === 0 ? colors.foregroundDisabled : colors.foregroundMuted} /></IconButton>
                  <IconButton label={t('v2.kitSettings.moveDown')} onPress={() => set(moveRow(rows, index, 1))}><ChevronDown size={ICON.lg} color={index === rows.length - 1 ? colors.foregroundDisabled : colors.foregroundMuted} /></IconButton>
                </>
              ) : null}
              {!field.fixedRows ? <IconButton label={t('v2.kitSettings.removeRow')} onPress={() => set(removeRow(rows, index, field.minRows))}><Trash2 size={ICON.lg} color={colors.danger} /></IconButton> : null}
            </View>
            {visible.map((item, at) => (
              <FieldCell
                key={item.key}
                id={`${id}.${index}.${item.key}`}
                field={item}
                value={row[item.key]}
                original={source[item.key]}
                last={at === visible.length - 1}
                onValidity={onValidity}
                onChange={(next) => set(replaceRow(rows, index, { ...row, [item.key]: next }))}
                onRevert={(before) => {
                  const next = replaceRow(rows, index, { ...row, [item.key]: before })
                  if (sameValue(next, originals)) onRevert(original)
                  else set(next)
                }}
                values={row}
              />
            ))}
          </View>
        )
      })}
      {!field.fixedRows ? (
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={() => set(addRow(rows, field))} style={styles.addRow}>
            <Plus size={ICON.md} color={colors.primary} />
            <Text style={[styles.label, { color: colors.primary }]}>{field.addLabel ?? t('v2.kitSettings.addRow')}</Text>
          </Pressable>
        </View>
      ) : null}
    </Frame>
  )
}

const BROWSE_CAP = 'filesystemBrowse'
const UNAVAILABLE = new PathBrowseUnavailableError().name

/** How long one answer to "can this node be browsed" is reused by the path fields of a form. */
const PATH_PROBE_STALE_MS = 5 * 60_000

/**
 * A folder on a node, or a list of them: the chosen path(s), each removable, and a button that opens
 * the folder sheet on the field's node (`values` are the sibling values a `field` node is read from).
 * When the hub answers that it has no folder browsing for this session the path is typed instead (one
 * per line for a `lines` list); a list stored as an array, and a field whose node cannot be told, are
 * a read-only "Edit in the admin UI" row.
 */
function PathCell({ field, value, onChange, last, values }: CellProps & { readonly field: Extract<SettingsField, { kind: 'path' }> }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const capClient = useCapClient()
  const [open, setOpen] = useState(false)
  const nodeId = pathNodeId(field.node, values ?? {})
  // The node travels in the input (the hub routes the call by it), which the typed call cannot carry: the kit's cap client.
  const source = useMemo(() => {
    const call: PathBrowseCall = (method, input) => capClient.query(BROWSE_CAP, method, input)
    return kitPathSource(call, nodeId ?? '')
  }, [capClient, nodeId])
  // One probe per node, shared by the form's path fields: only an ANSWERED "no browsing here" turns
  // the row into a typed field. Unanswered or failed keeps the picker, whose sheet says what failed.
  const probe = useQuery({ queryKey: ['kit', 'path-browse', nodeId], queryFn: () => source.roots(), enabled: nodeId !== null, retry: false, staleTime: PATH_PROBE_STALE_MS })
  const typed = probe.isError && probe.error.name === UNAVAILABLE
  const stored = field.list ? decodePathList(value, field.listStorage) : []
  const rows = visiblePathRows(stored)
  const single = typeof value === 'string' ? value : ''
  const encode = (list: readonly string[]): unknown => (field.listStorage === 'lines' ? encodePathList(list, 'lines') : encodePathList(list, 'array'))
  const choose = (path: string): void => {
    setOpen(false)
    // A folder already in the list changes nothing: the stored text is not rewritten.
    if (field.list && rows.includes(path.trim())) return
    onChange(field.list ? encode(appendPath(stored, path)) : path)
  }
  if (nodeId === null || (typed && field.list && field.listStorage === 'array')) {
    return <Frame label={field.label} description={field.description} last={last}><Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{t('v2.kitSettings.unsupported')}</Text></Frame>
  }
  if (typed) {
    // The hub cannot be browsed from this session: the folder is typed, one per line for a list.
    return <Frame label={field.label} description={field.description} last={last}><Input value={single} label={field.label} multiline={field.list} onChangeText={onChange} /></Frame>
  }
  const shown = field.list ? rows : single === '' ? [] : [single]
  return (
    <Frame label={field.label} description={field.description} last={last}>
      {shown.map((row, index) => (
        <View key={`${index}:${row}`} style={[styles.pathRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text numberOfLines={2} style={[styles.pathText, styles.grow, { color: colors.foreground }]}>{row}</Text>
          <IconButton label={t('v2.kitSettings.pathRemove', { path: row })} onPress={() => onChange(field.list ? encode(removePathAt(stored, index)) : '')}><Trash2 size={ICON.lg} color={colors.danger} /></IconButton>
        </View>
      ))}
      {!field.list && single === '' ? <Text style={[styles.pathText, { color: colors.foregroundSubtle }]}>{t('v2.kitSettings.pathNone')}</Text> : null}
      <View style={styles.actions}>
        <MiniButton label={t(field.list ? 'v2.kitSettings.pathAdd' : 'v2.kitSettings.pathChoose')} onPress={() => setOpen(true)} />
      </View>
      <FolderSheet visible={open} onClose={() => setOpen(false)} source={source} value={field.list ? '' : single} onChoose={choose} unavailableErrorName={UNAVAILABLE} />
    </Frame>
  )
}

/** One field of the form. An array inside a row, and any kind the viewer cannot draw, is a read-only pointer to the admin UI. */
export function FieldCell(props: CellProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { field, value, onChange, last } = props
  switch (field.kind) {
    case 'text':
      if (field.time) return <TimeCell {...props} field={field} />
      return (
        <Frame label={field.label} description={field.description} last={last}>
          <TextField value={typeof value === 'string' ? value : ''} label={field.label} placeholder={field.placeholder ?? ''} autoCapitalize="none" onChangeText={onChange} />
        </Frame>
      )
    case 'action':
      // A row of a list has no params of its own to give an action.
      if (props.id.includes('.') || props.actions === undefined) return <Frame label={field.label} last={last}><Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{t('v2.kitSettings.unsupported')}</Text></Frame>
      return <ActionCell {...props} field={field} actions={props.actions} />
    case 'textarea':
      return <Frame label={field.label} description={field.description} last={last}><Input value={typeof value === 'string' ? value : ''} label={field.label} multiline onChangeText={onChange} /></Frame>
    case 'path':
      return <PathCell {...props} field={field} />
    case 'number':
      return <NumberCell {...props} field={field} />
    case 'boolean':
      return <ToggleRow label={field.label} {...(field.description !== undefined ? { description: field.description } : {})} value={value === true} onValueChange={onChange} last={last} />
    case 'select':
      return <SelectRow label={field.label} {...(field.description !== undefined ? { description: field.description } : {})} options={field.options} value={typeof value === 'string' ? value : ''} onChange={onChange} last={last} />
    case 'multiselect':
      return <MultiSelectCell {...props} field={field} />
    case 'secret':
      return <SecretCell {...props} />
    case 'info':
      return <Frame label={field.label} last={last}><Text style={[styles.hint, { color: colors.foregroundMuted }]}>{field.html ? stripHtml(field.content) : field.content}</Text></Frame>
    case 'array':
      return props.id.includes('.') ? <Frame label={field.label} last={last}><Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{t('v2.kitSettings.unsupported')}</Text></Frame> : <ArrayCell {...props} field={field} />
    case 'unsupported':
      return <Frame label={field.label} last={last}><Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{t('v2.kitSettings.unsupported')}</Text></Frame>
  }
}

const styles = StyleSheet.create({
  frame: { paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg, gap: SPACING.sm },
  label: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  hint: { fontSize: TYPOGRAPHY.size.md },
  input: { borderWidth: 1, borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.md, fontSize: TYPOGRAPHY.size.lg },
  multiline: { minHeight: CONTROL.lg * 2, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, flexWrap: 'wrap' },
  grow: { flex: 1 },
  pathRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, borderWidth: 1, borderRadius: RADIUS.md, paddingLeft: SPACING.md },
  pathText: { fontSize: TYPOGRAPHY.size.lg },
  rowCard: { borderWidth: 1, borderRadius: RADIUS.lg, overflow: 'hidden' },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
  rowTitle: { flex: 1, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  iconButton: { width: CONTROL.md, height: CONTROL.md, alignItems: 'center', justifyContent: 'center' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.md },
})
