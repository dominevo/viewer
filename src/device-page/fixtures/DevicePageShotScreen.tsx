// i18n-ok-file: dev-only screen for the device page's screenshots (planning#1422); never shown to an operator
import React, { useMemo, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { HeroModel } from '@dominevo/types'

import { CommandOutcomeUnknownError } from '@dominevo/sdk'

import { useServer } from '../../app/ServerProvider.js'
import { ConnectionContext } from '../../connection/ConnectionProvider.js'
import { SystemController } from '../../connection/system-controller.js'
import { SheetIconButton } from '../../components/ui/SheetHeader.js'
import { ChevronLeft } from '../../lib/icons.js'
import { meQueryKey, toSessionUser } from '../../data/use-me.js'
import { SnapshotOverviewProvider } from '../../data/SnapshotOverviewProvider.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { kindStatusKey, type StatusAnswer } from '../kind-status.js'
import { heatPump } from './device-models.js'
import { cameraSamples, earlierSamples, kindSamples, statusSamples } from './kind-models.js'
import { CAMERA_MODEL_OF, seedCamera } from './seed-camera.js'
import { seedDevicePage } from './seed-device-page.js'
import { feederStatus } from './status-answers.js'

/** Where a camera's picture is asked for: the page's own address, whose answer the screenshot script draws. */
const PICTURES = { serverUrl: Platform.OS === 'web' ? window.location.origin : 'http://hub.invalid' }
/** The feeder, on a hub that never answers a feed. */
const UNANSWERED = 'feederUnanswered'
const NEVER_ANSWERS = { trpcClient: { petFeeder: { feed: { mutate: () => Promise.reject(new CommandOutcomeUnknownError()) } } } }
/** The feeder, with two hoppers and nothing wrong. */
const TWO_HOPPERS = 'feederTwoHoppers'
const noop = (): void => undefined

const SAMPLES: ReadonlyMap<string, HeroModel> = new Map([...earlierSamples(), ['heatPump', heatPump], ...kindSamples(), ...statusSamples(), ...cameraSamples()])

export interface DevicePageShotScreenProps {
  /** A name of the generated samples, or `heatPump`; any other name draws the page before the hub has answered. */
  readonly sample: string
  readonly width: number | null
  readonly admin: boolean
}

/** The real detail body over answers put in the cache: no hub, no sign-in. Opened only through `app/dev/device-page.tsx`. */
export function DevicePageShotScreen({ sample, width, admin }: DevicePageShotScreenProps): React.JSX.Element {
  const { server, sessionToken } = useServer()
  const { colors } = useTheme()
  const unanswered = sample === UNANSWERED
  const model = SAMPLES.get(unanswered || sample === TWO_HOPPERS ? 'feeder' : (CAMERA_MODEL_OF[sample] ?? sample)) ?? null
  const [client] = useState(() => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } } })
    queryClient.setQueryData(meQueryKey(server?.serverUrl ?? null, sessionToken), toSessionUser({ id: 'u1', username: 'tester', isAdmin: admin }))
    if (model !== null) seedDevicePage(queryClient, model, Date.now())
    if (model?.type === 'camera') seedCamera(queryClient, model, sample, Date.now())
    if (model !== null && sample === TWO_HOPPERS) {
      const status = { ...feederStatus(Date.now()), isDualHopper: true, food1: 70, food2: 45, lastFeedGrams: null, lastFeedHopper1: 60, lastFeedHopper2: 30 }
      queryClient.setQueryData<StatusAnswer>(kindStatusKey(model.deviceId, model.type), { status: { 'pet-feeder': status }, methods: new Map([['pet-feeder', null]]) })
    }
    return queryClient
  })
  // Never told to connect: the page draws the seeded answers, and a command is refused as on a phone with no hub.
  const [controller] = useState(() => {
    const idle = new SystemController({ serverUrl: 'http://hub.invalid', candidates: [] })
    if (model?.type === 'camera') return Object.assign(idle, { getSystem: () => PICTURES })
    return unanswered ? Object.assign(idle, { getSystem: () => NEVER_ANSWERS }) : idle
  })
  const connection = useMemo(() => ({ controller, state: model === null ? ('connecting' as const) : ('disconnected' as const), startingUp: false }), [controller, model])
  const shown = useMemo(() => (model === null ? [] : [model.deviceId]), [model])
  return (
    <ConnectionContext.Provider value={connection}>
    <QueryClientProvider client={client}>
    <SnapshotOverviewProvider deviceIds={shown} enabled={false}>
      <View style={[styles.page, { backgroundColor: colors.surface }]}>
        <View style={[styles.sheet, { backgroundColor: colors.background }, width === null ? null : { width, alignSelf: 'center' }]}>
          <DeviceDetailBody deviceId={model?.deviceId ?? 0} deviceName={model?.name ?? 'Sample device'} leading={<SheetIconButton round icon={ChevronLeft} label="Back" onPress={noop} />} onOwnChoice={noop} />
        </View>
      </View>
    </SnapshotOverviewProvider>
    </QueryClientProvider>
    </ConnectionContext.Provider>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  sheet: { flex: 1, padding: SPACING.xl, borderRadius: RADIUS.xl },
})
