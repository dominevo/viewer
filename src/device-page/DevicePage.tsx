/**
 * DevicePage — a device drawn by the app itself from the hub's hero model (planning#1422): the state in large words, its
 * power and timer, every adjustment, what it uses, its other values, and the rows that open another page.
 *
 * What goes where is decided in `page-model.ts`; whether a device is drawn here at all in `native-page.ts`.
 */
import React, { useEffect, useMemo } from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { HeroModel } from '@dominevo/types'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { useConfirm } from '../components/ui/confirm.js'
import { Row, type RowProps } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { useHasFeature } from '../data/use-me.js'
import { peekDeviceCardConfirm, subscribeDeviceCardSession, takeDeviceCardConfirm } from '../device-embed/device-card-session.js'
import { heroLocale, heroText } from '../hero/hero-view.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { Gamepad2, History, Package, Plug, SlidersHorizontal } from '../lib/icons.js'
import { POWER_STATE_KEYS } from '../power-source/use-power-source-control.js'
import { remoteRoute } from '../remote/remote-route.js'
import { agoLabel } from '../personal-device/status.js'
import { Adjustments } from './Adjustments.js'
import { sinceText, useClock } from './age.js'
import { ConsumptionCard } from './ConsumptionCard.js'
import { DayChartCard } from './history/charts/DayChartCard.js'
import { PageArtwork } from './PageArtwork.js'
import { ActionButtons, PowerButtons } from './PageButtons.js'
import { PageCard, ValueLine } from './PageCard.js'
import { HEADLINE_GLYPH, PageHeadline } from './PageHeadline.js'
import { linkedAction, pageView, type PageLabel } from './page-model.js'
import { PageScroll } from './PageScroll.js'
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
  /** The person's own value and controls for this device's row; absent where there is no row to change. */
  readonly onOwnChoice?: () => void
}

/** A link asked for a garage door: the person confirms here, and only then it moves. */
function useLinkedConfirm(model: HeroModel, name: string, active: boolean, commands: PageCommands): void {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const locale = heroLocale(useTranslation().i18n.language)
  // Read through a subscription, not a snapshot: two links with the same word in a row are two questions.
  useEffect(() => {
    const ask = (): void => {
      if (!active || peekDeviceCardConfirm(model.deviceId) === null) return
      const word = takeDeviceCardConfirm(model.deviceId)
      const action = word === null ? null : linkedAction(model, word)
      if (action === null) return
      const label = heroText(action.label, locale)
      void confirm({ title: `${label}: ${name}`, message: t('v2.devicePage.confirm.press.message'), confirmLabel: label }).then((sure) => {
        if (sure) void commands.run(action.id, { ...action, confirm: null })
      })
    }
    ask()
    return subscribeDeviceCardSession(ask)
  }, [active, commands, confirm, locale, model, name, t])
}

export function DevicePage({ deviceId, deviceName, model, active, onOpen, onOwnChoice }: DevicePageProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const locale = heroLocale(i18n.language)
  const now = useClock()
  const commands = usePageCommands(deviceId)
  const canActuate = useCanActuate()
  const mayRemote = useHasFeature('device.remote') && canActuate && model.remote !== null && !model.gated.includes('remote')
  const view = useMemo(() => pageView(model, locale), [model, locale])
  useLinkedConfirm(model, deviceName, active, commands)

  const words = (label: PageLabel): string => ('text' in label ? label.text : t(label.key))
  const since = view.headlineSince === null ? '' : sinceText(view.headlineSince, now, (key, opts) => t(key, opts))
  const shared = { locale, commands, tone: view.tone, offline: view.offline }
  const supply = model.powerSupply
  const attention = model.consumables?.attention ?? 0
  const links: readonly (RowProps & { readonly key: string })[] = [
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
      {view.artworkUrl === null ? null : <PageArtwork url={view.artworkUrl} icon={view.icon} label={deviceName} />}
      <PageHeadline
        icon={(ink) => <CatalogIcon iconKey={view.icon} size={HEADLINE_GLYPH} color={ink} />}
        tone={view.tone}
        lit={view.lit}
        offline={view.offline}
        title={view.headline}
        subtitle={[view.subline, since].filter((part) => part !== '').join(', ')}
      />
      <PowerButtons {...shared} power={view.power} timerDeviceId={view.timer ? deviceId : null} />
      {view.actions.map((row) => (
        <ActionButtons key={row.key} {...shared} actions={row.actions} />
      ))}
      {view.adjustments.length === 0 ? null : <Adjustments {...shared} lit={view.lit} blocks={view.adjustments} />}
      {model.consumption === null ? null : <ConsumptionCard consumption={model.consumption} locale={locale} now={now} />}
      {view.values.length === 0 ? null : (
        <PageCard title={t('v2.devicePage.values')} testID="device-page-values">
          {view.values.map((row) => (
            <ValueLine key={row.key} label={words(row.label)} value={row.at === null ? row.value : agoLabel(row.at, now, i18n.language)} />
          ))}
        </PageCard>
      )}
      <DayChartCard deviceId={deviceId} tone={view.tone} now={now} />
      <Section sunken testID="device-page-links">
        {links.map(({ key, ...row }, index) => (
          <Row key={key} {...row} last={index === links.length - 1} testID={`device-page-open-${key}`} />
        ))}
      </Section>
    </PageScroll>
  )
}
