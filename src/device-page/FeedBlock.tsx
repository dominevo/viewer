/**
 * The food a pet feeder dispenses (planning#1422): the grams, the hopper of a feeder with two, and the button that says how
 * much and from which. What it says is what is asked and sent: the call is built from the same grams and hopper. The page's
 * one sender (`use-page-commands.ts`) asks, and keeps a second feed from following the first (`feed-memory.ts`).
 */
import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroAction } from '@dominevo/types'

import { SegmentedControl } from '../components/ui/SegmentedControl.js'
import type { DeviceTone } from '../hero/device-tone.js'
import type { HeroLocale } from '../hero/hero-view.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { FieldLabel, StepLine } from './Adjustments.js'
import { sinceText } from './age.js'
import { FEED_ID } from './command-safety.js'
import type { FeedSource, FeedView } from './kind-view.js'
import { portionStep } from './pet-view.js'
import { ActionButtons } from './PageButtons.js'
import type { PageCommands } from './use-page-commands.js'

type Hopper = Exclude<FeedSource, 'grams'>
const isHopper = (value: string): value is Hopper => value === 'hopper1' || value === 'hopper2'

const FEED_KEYS = { grams: 'v2.devicePage.feeder.feed', hopper1: 'v2.devicePage.feeder.feedHopper1', hopper2: 'v2.devicePage.feeder.feedHopper2' } as const satisfies Record<FeedSource, string>

export interface FeedBlockProps {
  readonly feed: FeedView
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly offline: boolean
  readonly now: number
}

export function FeedBlock({ feed, commands, offline, now, ...rest }: FeedBlockProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // By hopper; one the person has not set starts at its own last portion, also when that is read later.
  const [chosen, setChosen] = useState<Partial<Record<FeedSource, number>>>({})
  const [hopper, setHopper] = useState<Hopper>('hopper1')
  const source: FeedSource = feed.dual ? hopper : 'grams'
  const grams = chosen[source] ?? feed.portions[source]
  const waits = offline || feed.held || commands.resting || commands.runningId !== null
  const label = t(FEED_KEYS[source], { grams })
  const action: HeroAction = { id: FEED_ID, label: { en: label, it: label }, icon: 'bone', call: { cap: 'pet-feeder', method: 'feed', args: { [source]: grams } }, emphasis: feed.held ? 'normal' : 'primary', confirm: null }
  const held = useMemo(() => new Set(feed.held || commands.resting ? [FEED_ID] : []), [feed.held, commands.resting])
  // The feeder keeps no time of its last portion: what can be said is when its answer was read.
  const unknownText = [t('v2.devicePage.feeder.unknown'), ...(feed.last === null || feed.readAt === null ? [] : [t('v2.devicePage.feeder.lastKnown', { portion: feed.last, age: sinceText({ at: feed.readAt, kind: 'updated' }, now, (key, opts) => t(key, opts)) })])].join(' ')
  return (
    <View style={styles.block} testID="device-page-feed">
      <StepLine
        id="feeder.portion"
        label={t('v2.devicePage.feeder.portion')}
        text={`${grams} g`}
        down={portionStep(grams, -1)}
        up={portionStep(grams, 1)}
        busy={false}
        disabled={waits}
        onStep={(next) => setChosen((all) => ({ ...all, [source]: next }))}
      />
      {feed.dual ? (
        <View style={styles.field}>
          <FieldLabel text={t('v2.devicePage.feeder.hopper')} busy={false} />
          <SegmentedControl
            options={[{ value: 'hopper1', label: t('v2.devicePage.feeder.hopper1') }, { value: 'hopper2', label: t('v2.devicePage.feeder.hopper2') }]}
            value={hopper}
            onChange={(value) => (isHopper(value) ? setHopper(value) : undefined)}
            paint={{ fill: colors.foreground, ink: colors.background }}
            disabled={waits}
            label={t('v2.devicePage.feeder.hopper')}
            testID="device-page-feeder.hopper"
          />
        </View>
      ) : null}
      <ActionButtons {...rest} commands={commands} offline={offline} held={held} actions={[action]} />
      {commands.feedUnknown ? (
        <Text accessibilityRole="alert" testID="device-page-feed-unknown" style={[styles.unknown, { color: colors.warning }]}>
          {unknownText}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({ block: { gap: SPACING.lg }, field: { gap: SPACING.md }, unknown: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium } })
