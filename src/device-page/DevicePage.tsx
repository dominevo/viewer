/**
 * DevicePage — a device drawn by the app itself from the hub's hero model (planning#1422): the state in large words, its
 * power and timer, every adjustment, what it uses, its other values, and the rows that open another page.
 *
 * What goes where is decided in `page-model.ts`; whether a device is drawn here at all in `native-page.ts`.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { Linking, StyleSheet, Text } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { HeroModel } from '@dominevo/types'

import { useUnitPreference } from '../account/use-unit-preference.js'
import { CatalogIcon } from '../components/CatalogIcon.js'
import { Row, type RowProps } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { useHasFeature, useIsAdmin } from '../data/use-me.js'
import { peekDeviceCardConfirm, subscribeDeviceCardSession, takeDeviceCardConfirm } from '../device-embed/device-card-session.js'
import { heroLocale } from '../hero/hero-view.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { log } from '../lib/logger.js'
import { ExternalLink, Gamepad2, History, Package, Plug, Server, SlidersHorizontal } from '../lib/icons.js'
import { POWER_STATE_KEYS } from '../power-source/use-power-source-control.js'
import { remoteRoute } from '../remote/remote-route.js'
import { useTheme } from '../theme/theme-provider.js'
import { TYPOGRAPHY } from '../theme/tokens.js'
import { Adjustments } from './Adjustments.js'
import { AlarmBlock } from './AlarmBlock.js'
import { sinceText, useClock } from './age.js'
import { CameraBlock } from './camera/CameraBlock.js'
import { ClimateBlock } from './ClimateBlock.js'
import { FEED_ID } from './command-safety.js'
import { ConsumptionCard } from './ConsumptionCard.js'
import { ColorSwatches, FanAxes, SirenBlock } from './KindBlocks.js'
import { settingReading, withPageParts } from './page-compose.js'
import { EnergyDay } from './EnergyDay.js'
import { isOfTheDay } from './energy-view.js'
import { DayChartCard } from './history/charts/DayChartCard.js'
import { FeedBlock } from './FeedBlock.js'
import { useImplements, useKindStatus, STATUS_CAPS } from './kind-status.js'
import { kindView } from './kind-view.js'
import { KindGroups } from './KindGroups.js'
import { MOTION_ROW, partKind } from './native-page.js'
import { withPhoneWords } from './phone-view.js'
import { PageArtwork } from './PageArtwork.js'
import { ActionButtons, PowerButtons } from './PageButtons.js'
import { HEADLINE_GLYPH, PageHeadline } from './PageHeadline.js'
import { controlIds, linkedAction, pageView, type PageLabel } from './page-model.js'
import { CycleProgress } from './CycleProgress.js'
import { SeekBlock } from './SeekBlock.js'
import { PageScroll } from './PageScroll.js'
import { PartSections } from './PartSections.js'
import { ValuesCard } from './ValuesCard.js'
import { usePageCommands, type PageCommands } from './use-page-commands.js'

/** The pages a device page opens in its own place. */
export type DeviceSubpage = 'history' | 'power' | 'consumables'

export interface DevicePageProps {
  readonly deviceId: number
  readonly deviceName: string
  readonly model: HeroModel
  /** On screen: a prompt a link armed opens only here. */
  readonly active: boolean
  readonly onOpen: (page: DeviceSubpage) => void
  /** Another device this one is made of, or runs on: opened in this page's place. */
  readonly onOpenDevice: (deviceId: number, name: string) => void
  /** The person's own value and controls for this device's row; absent where there is no row to change. */
  readonly onOwnChoice?: () => void
}

/** Answers how many times a link asked to disarm: the alarm's own block asks for that, with its code. A link asked for a garage door: the person confirms here, and only then it moves. */
function useLinkedConfirm(model: HeroModel, active: boolean, commands: PageCommands): number {
  const [disarmAsked, setDisarmAsked] = useState(0)
  // Read through a subscription, not a snapshot: two links with the same word in a row are two questions.
  useEffect(() => {
    const ask = (): void => {
      if (!active || peekDeviceCardConfirm(model.deviceId) === null) return
      const word = takeDeviceCardConfirm(model.deviceId)
      if (word === 'disarm') return setDisarmAsked((asked) => asked + 1)
      const action = word === null ? null : linkedAction(model, word)
      if (action === null) return
      void commands.run(action.id, action, true)
    }
    ask()
    return subscribeDeviceCardSession(ask)
  }, [active, commands, model])
  return disarmAsked
}

export function DevicePage({ deviceId, deviceName, model, active, onOpen, onOpenDevice, onOwnChoice }: DevicePageProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const { colors } = useTheme()
  const locale = heroLocale(i18n.language)
  const now = useClock()
  const units = useUnitPreference(partKind(model) === 'control' || STATUS_CAPS[model.type] !== undefined)
  const admin = useIsAdmin()
  const canActuate = useCanActuate()
  const status = useKindStatus(model, active, admin)
  const answer = status.data ?? (status.isError ? null : undefined)
  const kind = useMemo(() => kindView(model, answer, { word: (key, values) => t(key, values ?? {}), language: i18n.language, units, now, mayCommand: canActuate, admin }), [admin, answer, canActuate, i18n.language, model, now, t, units])
  // The web card of a switch has it only where it can be set; a generic device's card does not look. Only an answer takes it
  // away: until there is one it is drawn, and takes no press.
  const asksMotion = model.type !== 'generic' && model.rows.some((row) => row.id === MOTION_ROW)
  const setsMotion = useImplements(deviceId, MOTION_ROW, 'setMotionTrigger', active && asksMotion)
  const composed = useMemo(() => {
    const whole = kind?.model ?? withPageParts(withPhoneWords(model, (key) => t(key)), (key) => t(key), units)
    return asksMotion && setsMotion === false ? { ...whole, rows: whole.rows.filter((row) => row.id !== MOTION_ROW) } : whole
  }, [asksMotion, kind, model, setsMotion, t, units])
  const reading = useMemo(() => settingReading(model, units), [model, units])
  // A feeder that is feeding has no feed to offer: a yes to a question left open must not send a second portion.
  const heldByKind = useMemo(() => (kind === null ? undefined : kind.feed === null || kind.feed.held ? new Set([...kind.held, FEED_ID]) : kind.held), [kind])
  const commands = usePageCommands({ model: composed, name: deviceName, reading, active, dispensing: kind?.dispensing, held: heldByKind })
  const mayRemote = useHasFeature('device.remote') && canActuate && model.remote !== null && !model.gated.includes('remote')
  const view = useMemo(() => pageView(commands.shown, locale, (key) => t(key)), [commands.shown, locale, t])
  const disarmAsked = useLinkedConfirm(model, active, commands)

  const words = (label: PageLabel): string => ('text' in label ? label.text : t(label.key))
  // A headline of the kind's own has its own time, also when that is not known.
  const headlineSince = kind !== null && kind.headline !== '' ? kind.since : view.headlineSince
  const since = headlineSince === null ? '' : sinceText(headlineSince, now, (key, opts) => t(key, opts))
  const shared = { locale, commands, tone: view.tone, offline: view.offline }
  const waiting = asksMotion && typeof setsMotion !== 'boolean' ? model.rows.filter((row) => row.id === MOTION_ROW).flatMap(controlIds) : []
  const held = new Set([...(kind?.held ?? view.held), ...waiting])
  const readNote = asksMotion && setsMotion === null ? t('v2.devicePage.motionUnknown') : null
  const note = kind?.note ?? (view.note === null ? readNote : words(view.note))
  const [failedLink, setFailedLink] = useState<string | null>(null)
  const openPage = (key: string, url: string): void => {
    setFailedLink(null)
    Linking.openURL(url).catch((err: unknown) => {
      log.warn('device-page', 'the page of the device could not be opened', { tags: { deviceId }, error: err instanceof Error ? err.message : String(err) })
      setFailedLink(key)
    })
  }
  const groups = kind?.groups ?? []
  // An energy system is read day by day, and its last 24 hours are in that; until it answers neither is drawn.
  const energy = model.type === 'energy-system'
  const byDay = energy && answer != null && groups.length > 0
  const camera = model.type === 'camera'
  const consumption = model.consumption === null ? null : <ConsumptionCard consumption={model.consumption} locale={locale} now={now} />
  const supply = model.powerSupply
  const attention = model.consumables?.attention ?? 0
  const links: readonly (RowProps & { readonly key: string })[] = [
    ...(kind?.links ?? []).map(({ key, label, value, to }) => ({
      key,
      label,
      value: value ?? undefined,
      icon: to.kind === 'device' ? Server : ExternalLink,
      onPress: () => (to.kind === 'device' ? onOpenDevice(to.deviceId, to.name) : openPage(key, to.url)),
      error: failedLink === key ? t('v2.devicePage.linkFailed') : undefined,
    })),
    ...(mayRemote ? [{ key: 'remote', label: t('v2.hero.remote'), icon: Gamepad2, onPress: () => router.push(remoteRoute(deviceId, deviceName)) }] : []),
    { key: 'history', label: t('v2.devicePage.history.open'), icon: History, onPress: () => onOpen('history') },
    ...(supply === null ? [] : [{ key: 'power', label: t('v2.powerSource.title'), icon: Plug, value: t(POWER_STATE_KEYS[supply.on === null ? 'unknown' : supply.on ? 'on' : 'off']), onPress: () => onOpen('power') }]),
    ...(model.consumables === null || model.consumables.items.length === 0
      ? []
      : [{ key: 'consumables', label: t('v2.devicePage.consumables'), icon: Package, value: attention === 0 ? undefined : t('v2.devicePage.toReplace', { count: attention }), onPress: () => onOpen('consumables') }]),
    ...(onOwnChoice === undefined ? [] : [{ key: 'own-choice', label: t('v2.devicePage.ownChoice'), icon: SlidersHorizontal, onPress: onOwnChoice }]),
  ]

  return (
    <PageScroll testID="device-page">
      {camera ? (
        <CameraBlock deviceId={deviceId} name={deviceName} model={model} view={view} locale={locale} now={now} admin={admin} active={active}>
          {consumption}
        </CameraBlock>
      ) : (
        <>
          {view.artworkUrl === null ? null : <PageArtwork url={view.artworkUrl} icon={view.icon} label={deviceName} />}
          <PageHeadline
            icon={(ink) => <CatalogIcon iconKey={view.icon} size={HEADLINE_GLYPH} color={ink} />}
            tone={view.tone}
            lit={view.lit}
            offline={view.offline}
            title={kind?.headline || view.headline}
            subtitle={[kind?.subline ?? '', view.subline, since].filter((part) => part !== '').join(', ')}
            problem={kind?.problem ?? view.problem}
          />
        </>
      )}
      {view.progress === null ? null : <CycleProgress percent={view.progress} tone={view.tone} />}
      {view.seek === null ? null : <SeekBlock {...shared} seek={view.seek} />}
      {view.climate === null ? null : <ClimateBlock {...shared} held={held} view={view.climate} icon={view.icon} />}
      <PowerButtons {...shared} power={view.power} timerDeviceId={view.timer ? deviceId : null} timerUntil={view.timerUntil} />
      {kind?.feed == null ? null : <FeedBlock {...shared} feed={kind.feed} now={now} />}
      {view.actions.map((row) => (
        <ActionButtons key={row.key} {...shared} held={held} actions={row.actions} />
      ))}
      {note === null ? null : (
        <Text testID="device-page-note" style={[styles.note, { color: colors.warning }]}>
          {note}
        </Text>
      )}
      {view.alarm === null ? null : <AlarmBlock {...shared} deviceId={deviceId} alarm={view.alarm} active={active} disarmAsked={disarmAsked} />}
      {view.siren === null ? null : <SirenBlock {...shared} held={held} siren={view.siren} />}
      {view.adjustments.length === 0 ? null : <Adjustments {...shared} held={held} lit={view.lit && !view.faulty} blocks={view.adjustments} />}
      {view.swatches.length === 0 ? null : <ColorSwatches {...shared} held={held} swatches={view.swatches} />}
      {view.axes.length === 0 ? null : <FanAxes {...shared} held={held} axes={view.axes} />}
      <KindGroups groups={byDay ? groups.filter((group) => !isOfTheDay(group)) : groups} now={now} />
      {byDay ? <EnergyDay key={deviceId} deviceId={deviceId} now={now} tone={view.tone} answer={answer} today={groups.filter(isOfTheDay)} /> : null}
      <PartSections parts={kind?.parts ?? []} onOpen={onOpenDevice} />
      {camera ? null : consumption}
      {camera ? null : <ValuesCard values={view.values} now={now} />}
      {camera || byDay || (energy && answer === undefined) ? null : <DayChartCard deviceId={deviceId} tone={view.tone} now={now} />}
      <Section sunken testID="device-page-links">
        {links.map(({ key, ...row }, index) => (
          <Row key={key} {...row} tall={kind !== null || camera} last={index === links.length - 1} testID={`device-page-open-${key}`} />
        ))}
      </Section>
    </PageScroll>
  )
}

const styles = StyleSheet.create({ note: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium } })
