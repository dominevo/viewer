/**
 * kit-push — what only the viewer process knows about THIS phone (host API 10, planning#1252): whether it can
 * receive notifications (`useKitPushStatus`) and a test push to it (`useKitSendTestPush`).
 *
 * Both sit on the pieces the Settings screen uses (`useRegistrationStatus`, `notifications-row.ts`,
 * `NotificationsToggleRow`'s refresh, `send-test-push.ts`): there is no second registration or test-push path.
 * The phone's device and installation ids never leave the host.
 */
import { useCallback, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { log } from '../lib/logger.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { notificationsSupported } from '../notifications/native-support.js'
import { hubRegistrationView } from '../notifications/notifications-row.js'
import { useNotificationsStore } from '../notifications/notifications-store.js'
import { kitPushAction, kitPushDetailKey, kitPushState, type KitPushState } from '../notifications/kit-push-status.js'
import { syncPushRegistration, useRegistrationStatus } from '../notifications/registration/runtime.js'
import { liveSelfTestPushDeps, sendSelfTestPush } from '../notifications/send-test-push.js'
import { sendableKinds, statusKey, TEST_PUSH_KINDS, testPushReady, type TestPushKind } from '../notifications/test-push.js'
import { listOwnDevices } from '../personal-device/registration.js'
import { registrationDeps } from '../personal-device/runtime.js'
import { useActiveServerId } from '../store/server-scope.js'
import { useOpenViewerPage } from './kit-viewer-page.js'

export type { KitPushState } from '../notifications/kit-push-status.js'

/** Where `requestPermission` goes: the same pre-permission screen the Settings switch opens. */
const PERMISSION_ROUTE = '/notifications-permission'

export interface KitPushStatus {
  readonly state: KitPushState
  /** Localized reason, from the viewer's own registration runtime; `null` when there is nothing to explain. */
  readonly detail: string | null
  /** This phone's registered name on the hub, when known. */
  readonly deviceName: string | null
  /** Opens the permission flow (not asked, blocked) or retries the registration; does nothing when registered or unsupported. */
  readonly requestPermission: () => void
}

/**
 * One permission re-read + registration sync at a time: the status hook and the test-push hook both mount in the
 * Notifications app and each asks on foreground; a second ask while one runs joins it.
 */
let refreshing: Promise<void> | null = null
function refreshAndSync(refresh: () => Promise<void>): void {
  if (refreshing !== null) return
  refreshing = refresh()
    .then(() => syncPushRegistration())
    .then(() => undefined)
    .catch((error: unknown) => {
      log.warn('push', error instanceof Error ? error.message : String(error)) // i18n-ok: log detail
    })
    .finally(() => {
      refreshing = null
    })
}

/** Test seam: forget an in-flight refresh so one spec cannot inherit another's. */
export function _resetKitPushRefresh(): void {
  refreshing = null
}

function usePushState(): KitPushState {
  const hubKey = useActiveServerId()
  const foreground = useAppForeground()
  const permission = useNotificationsStore((s) => s.permission)
  const enabled = useNotificationsStore((s) => s.enabled)
  const loaded = useNotificationsStore((s) => s.loaded)
  const refresh = useNotificationsStore((s) => s.refresh)
  const registrationStatus = useRegistrationStatus()
  // The permission may have changed in the phone's Settings while the app was away: read it again on return.
  useEffect(() => {
    if (foreground && notificationsSupported()) refreshAndSync(refresh)
  }, [foreground, refresh, hubKey])
  return kitPushState({ supported: notificationsSupported(), loaded, permission, enabled, registration: hubRegistrationView(registrationStatus, hubKey) })
}

export function useKitPushStatus(): KitPushStatus {
  const { t } = useTranslation()
  const hubKey = useActiveServerId()
  const state = usePushState()
  const registration = useRegistrationStatus()
  const name = useQuery<string | null>({
    queryKey: ['kit', 'push', 'device-name', hubKey],
    enabled: state === 'registered',
    queryFn: async () => {
      const deps = registrationDeps()
      if (deps === null) return null
      const own = await listOwnDevices(deps)
      return own.kind === 'devices' ? (own.current?.name ?? null) : null
    },
  })
  const key = kitPushDetailKey(state)
  const reason = registration.state.kind === 'failed' ? registration.state.reason : null
  const detail =
    state === 'error' && reason !== null
      ? t('v2.notifications.regFailed', { reason: t(`v2.notifications.regReason_${reason}`) })
      : key === null
        ? null
        : t(key)
  const openPage = useOpenViewerPage()
  const requestPermission = useCallback((): void => {
    const action = kitPushAction(state)
    if (action === 'permission-screen') openPage(PERMISSION_ROUTE)
    else if (action === 'register') void syncPushRegistration()
  }, [openPage, state])
  return { state, detail, deviceName: state === 'registered' ? (name.data ?? null) : null, requestPermission }
}

export type KitTestPushMedia = TestPushKind
/** The media a test push can carry, in the order the Settings panel offers them. */
export const KIT_TEST_PUSH_MEDIA: readonly KitTestPushMedia[] = TEST_PUSH_KINDS

export interface KitTestPushInput {
  /** Which media to attach (the Settings panel's choice, several at once). Empty: the plain push. A kind needs `cameraId`. */
  readonly media: readonly KitTestPushMedia[]
  /** The camera device the media is rendered from. */
  readonly cameraId: number | null
  /** The notification group to simulate (host API 20): the phone shows the group's identity. Absent: the plain test. */
  readonly groupId?: string
  /**
   * The saved server to test against (host API 18; `useKitTestTargets` lists them). Absent: the active server. A
   * server that is not saved, or where this phone has no registration, is an `{ ok: false }` answer — never the active one.
   */
  readonly serverId?: string
}

export type KitTestPushResult =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly error: string
      /** Set when the cause is one the app can act on: the group does not exist for this person. */
      readonly reason?: 'group-not-found'
    }

export interface KitSendTestPush {
  /** `false` while this phone is not registered on this hub. */
  readonly available: boolean
  readonly send: (input: KitTestPushInput) => Promise<KitTestPushResult>
}

export function useKitSendTestPush(): KitSendTestPush {
  const { t } = useTranslation()
  const available = usePushState() === 'registered'
  const send = useCallback(
    async (input: KitTestPushInput): Promise<KitTestPushResult> => {
      const draft = { kinds: sendableKinds(input.media), cameraDeviceId: input.cameraId, ...(input.groupId === undefined ? {} : { groupId: input.groupId }) }
      if (!testPushReady(draft)) return { ok: false, error: t('v2.testPush.needsCamera') }
      const outcome = await sendSelfTestPush(draft, liveSelfTestPushDeps(input.serverId))
      if (outcome.kind === 'error') return outcome.reason === undefined ? { ok: false, error: t(outcome.key) } : { ok: false, error: t(outcome.key), reason: outcome.reason }
      return outcome.result.status === 'sent' ? { ok: true } : { ok: false, error: t(statusKey(outcome.result.status)) }
    },
    [t],
  )
  return { available, send }
}
