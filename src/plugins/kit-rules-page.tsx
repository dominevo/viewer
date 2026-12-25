/**
 * kit-rules-page — `AppRulesPage`: the notification rules of one app or of all of them, one card per kind, drawn inside
 * the app that uses it (planning#1504). It has no header of its own: the screen around it is the app's.
 *
 * A person sees their own rules and the house rules the hub lets them read; an administrator sees their own under "For
 * me" and the house rules under "For everyone". An app that does not answer has a card that says so.
 */
import React, { useState } from 'react'
// ui-check-ok: the switch sits beside a row that opens the rule; a ToggleRow is a whole row and opens nothing
import { Platform, StyleSheet, Switch, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Badge } from '../components/ui/Badge.js'
import { useNotice } from '../components/ui/confirm.js'
import { EmptyState, ErrorState } from '../components/ui/EmptyState.js'
import { KitScreenScroll } from '../components/ui/KitScreenScroll.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { SegmentedControl } from '../components/ui/SegmentedControl.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { switchWebPaint } from '../components/ui/switch-paint.js'
import { useAdminVerdict, useMe } from '../data/use-me.js'
import { hapticAction } from '../lib/haptics.js'
import { Lock, Plus, WifiOff } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { targetsText, type AppRule, type AppRuleKind, type AppRuleSourceView, type AppRuleTargetOption, type RuleOutcome } from './app-rules-model.js'
import { useAppRules, type AppRules, type AppRulesData } from './kit-app-rules.js'
import { NothingSentText } from './kit-rule-field.js'
import { RuleForm, ruleOutcomeText } from './kit-rule-form.js'

const COLUMN_WIDTH = 560
const SKELETON_HEIGHT = 160

export interface AppRulesPageProps {
  /** Only this app's rules. */
  readonly addonId?: string
  /** With `addonId`: the app's name, for the card that says it is not answering. */
  readonly title?: string
}

type RulesView = 'mine' | 'house'
/** Which of the two views the apps have something for. */
type Offer = 'both' | 'mine' | 'house'

function holdsHouseRules(kind: AppRuleKind): boolean {
  return kind.level === 'admin' || kind.houseRules !== undefined
}

function offerOf(sources: readonly AppRuleSourceView[]): Offer {
  const kinds = sources.flatMap((source) => source.kinds)
  if (!kinds.some(holdsHouseRules)) return 'mine'
  return kinds.some((kind) => kind.level === 'personal') ? 'both' : 'house'
}

/** One card: the rules of a kind, and whether a new one may be made there. */
interface Group {
  readonly addonId: string
  /** `null`: these rules are of a kind that could not be read, so they have no form. */
  readonly kind: AppRuleKind | null
  readonly rules: readonly AppRule[]
  readonly canCreate: boolean
}

function groupsOf(source: AppRuleSourceView, rules: readonly AppRule[], view: RulesView): readonly Group[] {
  const { addonId, kinds } = source
  const theirs = rules.filter((rule) => rule.addonId === addonId)
  const byKind = kinds.map((kind): Group => {
    const ofKind = theirs.filter((rule) => rule.kindId === kind.kindId)
    const belongsHere = kind.level === (view === 'house' ? 'admin' : 'personal')
    return { addonId, kind, rules: ofKind, canCreate: kind.canCreate && belongsHere && (kind.cardinality === 'many' || ofKind.length === 0) }
  })
  const known = new Set(kinds.map((kind) => kind.kindId))
  const unknown: Group = { addonId, kind: null, rules: theirs.filter((rule) => !known.has(rule.kindId)), canCreate: false }
  return [...byKind, unknown].filter((group) => group.rules.length > 0 || group.canCreate)
}

function Note({ text }: { readonly text: string }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={[styles.note, { color: colors.foregroundMuted }]}>{text}</Text>
}

interface RuleRowProps {
  readonly rule: AppRule
  readonly kind: AppRuleKind | null
  readonly isMine: boolean
  readonly targetOptions: readonly AppRuleTargetOption[] | null
  readonly onOpen: () => void
  readonly onToggle: (enabled: boolean) => Promise<void>
  readonly last: boolean
}

/** A rule: tapping it opens its form; the switch beside it (never inside the tap) turns it on and off. */
function RuleRow({ rule, kind, isMine, targetOptions, onOpen, onToggle, last }: RuleRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [busy, setBusy] = useState(false)
  const name = rule.name === '' ? (kind?.label ?? '') : rule.name
  const targets = targetsText(t, rule.targets, targetOptions, isMine, rule.knownTargets)
  const warns = targets.sendsNothing === true && rule.enabled
  const line = [rule.summary, warns ? undefined : targets.text].filter((part) => part !== undefined && part !== '').join(' · ')
  const toggle = async (enabled: boolean): Promise<void> => {
    hapticAction()
    setBusy(true)
    await onToggle(enabled)
    setBusy(false)
  }
  return (
    <View testID={`rule-${rule.id}`} style={[styles.rule, { borderBottomColor: colors.borderSubtle, borderBottomWidth: last ? 0 : 1 }]}>
      <View style={styles.grow}>
        <Row
          label={name}
          description={line}
          onPress={kind === null ? undefined : onOpen}
          action
          last
          right={
            rule.ownerUserId === null && rule.readOnly === true ? (
              <View style={styles.badge}>
                <Badge look="outline" dashed label={t('v2.appRules.house')} renderIcon={(color, size) => <Lock size={size} color={color} />} />
              </View>
            ) : undefined
          }
        />
        {warns ? <NothingSentText text={targets.text} /> : null}
      </View>
      {rule.readOnly === true ? null : (
        <View style={styles.switch}>
          <Switch
            accessibilityLabel={name}
            value={rule.enabled}
            disabled={busy}
            onValueChange={(enabled) => void toggle(enabled)}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.onPicture}
            ios_backgroundColor={colors.border}
            {...switchWebPaint(colors, Platform.OS, busy)}
          />
        </View>
      )}
    </View>
  )
}

/** An app that did not answer. Without a name it is "an app": its id says nothing to a person. */
function SilentSource({ name, onRetry }: { readonly name: string | undefined; readonly onRetry: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <Section title={name}>
      <Row
        label={name === undefined ? t('v2.appRules.sourceSilent') : t('v2.appRules.notificationsOf', { name })}
        description={name === undefined ? undefined : t('v2.appRules.sourceSilentHint')}
        wrap
        right={
          <View style={styles.badge}>
            <Badge label={t('v2.appRules.notAnswering')} renderIcon={(color, size) => <WifiOff size={size} color={color} />} />
          </View>
        }
      />
      <Row label={t('common.retry')} onPress={onRetry} action last />
    </Section>
  )
}

function groupNote(t: ReturnType<typeof useTranslation>['t'], { kind, rules }: Group, view: RulesView): string {
  if (view === 'house' && kind?.houseRules === 'readable') return t('v2.appRules.houseForEveryone')
  const readsHouse = rules.some((rule) => rule.ownerUserId === null && rule.readOnly === true)
  return [kind?.description, readsHouse ? t('v2.appRules.houseChangedBy') : undefined].filter((part) => part !== undefined && part !== '').join(' ')
}

/** What is open: as it was when it was opened, for a rule that disappears meanwhile. */
interface Editing {
  readonly addonId: string
  readonly kind: AppRuleKind
  readonly rule: AppRule | null
}

interface RulesProps {
  readonly data: AppRulesData
  readonly api: AppRules
  readonly view: RulesView
  readonly personId: string
  readonly name: string | undefined
}

function Rules({ data, api, view, personId, name }: RulesProps): React.JSX.Element {
  const { t } = useTranslation()
  const notice = useNotice()
  const [editing, setEditing] = useState<Editing | null>(null)
  const { sources, targetOptions, unplaced, refreshFailed } = data
  const answering = sources.filter((source) => source.status !== 'unavailable')
  const silent = sources.filter((source) => source.status === 'unavailable')
  const leftOut = unplaced > 0 || answering.some((source) => source.status === 'partial')
  const nothing = silent.length === 0 && !leftOut && !answering.some((source) => groupsOf(source, data.rules, view).length > 0)

  const toggle = async (rule: AppRule, enabled: boolean): Promise<void> => {
    const outcome = await api.setEnabled(rule, enabled)
    const said = outcome.kind === 'invalid' ? [...outcome.issues.values()].flat().join(' ') : ruleOutcomeText(t, outcome)
    if (said !== null) notice({ title: t('v2.appRules.changeFailed'), message: said })
  }
  const open = editing === null ? null : { ...editing, rule: editing.rule === null ? null : (data.rules.find((rule) => rule.addonId === editing.addonId && rule.id === editing.rule?.id) ?? editing.rule) }

  return (
    <>
      {refreshFailed ? <Note text={t('v2.appRules.stale')} /> : null}
      {answering.map((source) => (
        <React.Fragment key={source.addonId}>
          {groupsOf(source, data.rules, view).map((group) => {
            const { addonId, kind, rules, canCreate } = group
            const note = groupNote(t, group, view)
            return (
              <View key={kind?.kindId ?? ''} style={styles.group}>
                <Section title={kind?.label}>
                  {rules.map((rule, index) => (
                    <RuleRow
                      key={rule.id}
                      rule={rule}
                      kind={kind}
                      isMine={rule.ownerUserId === personId}
                      targetOptions={targetOptions}
                      onOpen={() => (kind === null ? undefined : setEditing({ addonId, kind, rule }))}
                      onToggle={(enabled) => toggle(rule, enabled)}
                      last={!canCreate && index === rules.length - 1}
                    />
                  ))}
                  {canCreate && kind !== null ? <Row icon={Plus} label={t('v2.appRules.new')} onPress={() => setEditing({ addonId, kind, rule: null })} action last /> : null}
                </Section>
                {note === '' ? null : <Note text={note} />}
              </View>
            )
          })}
          {source.status === 'partial' ? <Note text={source.skipped === null ? t('v2.appRules.someLeftOut') : t('v2.appRules.sourcePartial', { count: source.skipped })} /> : null}
        </React.Fragment>
      ))}
      {silent.map((source) => (
        <SilentSource key={source.addonId} name={name} onRetry={api.retry} />
      ))}
      {unplaced > 0 ? <Note text={t('v2.appRules.sourcePartial', { count: unplaced })} /> : null}
      {nothing ? <EmptyState title={t('v2.appRules.empty')} fill={false} /> : null}
      {open !== null ? (
        <RuleForm
          visible
          kind={open.kind}
          rule={open.rule}
          targetOptions={targetOptions}
          onSave={(draft): Promise<RuleOutcome> => api.save({ addonId: open.addonId, kind: open.kind, rule: open.rule, ...draft })}
          onDelete={open.rule === null ? undefined : deleting(api, open.rule)}
          onTest={(config) => api.test({ addonId: open.addonId, kind: open.kind, config })}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}

function deleting(api: AppRules, rule: AppRule): () => Promise<RuleOutcome> {
  return () => api.remove(rule)
}

export function AppRulesPage({ addonId, title }: AppRulesPageProps): React.JSX.Element {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const verdict = useAdminVerdict()
  const [chosen, setChosen] = useState<RulesView>('mine')
  /** Kept while the other view loads, so the control does not come and go. */
  const [offer, setOffer] = useState<Offer>('mine')
  const isAdmin = verdict === 'admin'
  const view: RulesView = !isAdmin || offer === 'mine' ? 'mine' : offer === 'house' ? 'house' : chosen
  // To a person the hub answers their own rules AND the house rules they may read only without `mine`; to an
  // administrator that is everybody's rules, and leaves out their own ones that were never saved.
  const api = useAppRules({ addonId, scope: verdict === 'not-admin' || view === 'house' ? 'all' : 'mine' })
  const { state } = api
  const answered = state.status === 'ready' ? offerOf(state.sources) : offer
  if (answered !== offer) setOffer(answered)

  const shows = (rule: AppRule, personId: string): boolean => (rule.ownerUserId === null ? view === 'house' || !isAdmin : view === 'mine' && rule.ownerUserId === personId)
  return (
    <KitScreenScroll contentContainerStyle={styles.screen}>
      <View style={styles.column}>
        {isAdmin && offer === 'both' ? (
          <SegmentedControl
            value={view}
            onChange={setChosen}
            options={[
              { value: 'mine', label: t('v2.appRules.forMe') },
              { value: 'house', label: t('v2.appRules.forEveryone') },
            ]}
          />
        ) : null}
        {state.status === 'pending' ? <SkeletonBox style={styles.skeleton} /> : null}
        {state.status === 'failed' ? <ErrorState title={t('v2.appRules.loadFailed')} onRetry={api.retry} fill={false} /> : null}
        {state.status === 'absent' ? <EmptyState title={t('v2.appRules.absent')} fill={false} /> : null}
        {state.status === 'ready' && me !== undefined ? <Rules data={{ ...state, rules: state.rules.filter((rule) => shows(rule, me.id)) }} api={api} view={view} personId={me.id} name={addonId === undefined ? undefined : title} /> : null}
      </View>
    </KitScreenScroll>
  )
}

const styles = StyleSheet.create({
  screen: { padding: SCREEN_GUTTER, alignItems: 'center' },
  column: { width: '100%', maxWidth: COLUMN_WIDTH, gap: SPACING.xl },
  group: { gap: SPACING.lg },
  rule: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1, minWidth: 0 },
  switch: { paddingRight: SPACING.xl },
  badge: { alignSelf: 'flex-start' },
  note: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, paddingHorizontal: SPACING.sm },
  skeleton: { height: SKELETON_HEIGHT, width: '100%', borderRadius: RADIUS.lg },
})
