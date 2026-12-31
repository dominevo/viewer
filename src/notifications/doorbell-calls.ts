/**
 * The doorbell calls switch of an Android phone (planning#1756): the permission is asked when the person turns it on,
 * and the row says what stands in the way.
 */
import { requireOptionalNativeModule } from 'expo-modules-core'
import { PermissionsAndroid, Platform } from 'react-native'
import { create } from 'zustand'

import type { AndroidCallPushReadiness } from '../../modules/push-kit/src/android-call-push.js'
import { log } from '../lib/logger.js'
import { getDoorbellCallsEnabled, setDoorbellCallsEnabled } from './doorbell-calls-flag.js'
import type { CallPushOutcome } from './registration/android-call-provider.js'
import { revokeAllDoorbellCalls, syncPushRegistration } from './registration/runtime.js'

/** Android 13 is the first to ask for notifications at run time. */
const ASKS_FOR_NOTIFICATIONS_FROM = 33

/** An Android binary with the call pushes in it; an older one shows what it showed before. */
export function doorbellCallsSupported(): boolean {
  return Platform.OS === 'android' && requireOptionalNativeModule('PushKitCallPush') !== null
}

export interface DoorbellCallsState {
  /** Null until read: an unanswered read is not "off". */
  readonly enabled: boolean | null
  readonly readiness: AndroidCallPushReadiness | null
  /** The person was asked for notifications, or has them on, and the system says no. */
  readonly isDenied: boolean
  readonly refresh: () => Promise<void>
  readonly turnOn: () => Promise<void>
  readonly turnOff: () => Promise<void>
}

const kit = () => import('../../modules/push-kit/src/android-call-push.js')

export const useDoorbellCalls = create<DoorbellCallsState>((set, get) => ({
  enabled: null,
  readiness: null,
  isDenied: false,
  refresh: async () => {
    const [enabled, readiness] = await Promise.all([getDoorbellCallsEnabled(), (await kit()).readAndroidCallPushReadiness()])
    set({ enabled, readiness })
  },
  turnOn: async () => {
    await get().refresh()
    const asks = get().readiness?.notificationsAllowed === false && Number(Platform.Version) >= ASKS_FOR_NOTIFICATIONS_FROM
    if (asks) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
      await get().refresh()
    }
    const readiness = get().readiness
    set({ isDenied: readiness?.reason === 'ok' && !readiness.notificationsAllowed })
    if (readiness === null || readiness.reason !== 'ok' || !readiness.notificationsAllowed) return
    await setDoorbellCallsEnabled(true)
    set({ enabled: true })
    await syncPushRegistration(true)
  },
  turnOff: async () => {
    await setDoorbellCallsEnabled(false)
    set({ enabled: false })
    // At once, also offline: the pass below only tells the hub.
    await revokeAllDoorbellCalls().catch((e: unknown) =>
      log.warn('notifications', 'doorbell calls could not be revoked yet', { error: e instanceof Error ? e.message : String(e) }),
    )
    await syncPushRegistration(true)
  },
}))

export type DoorbellCallsView =
  | { readonly kind: 'off' | 'on' | 'pending' | 'notifications-blocked' }
  | { readonly kind: 'blocked'; readonly reason: Exclude<CallPushOutcome, 'ok'> }

export interface DoorbellCallsFacts {
  readonly enabled: boolean
  readonly readiness: AndroidCallPushReadiness | null
  readonly isDenied: boolean
  /** What the last registration at the hub on screen came to; null: none was tried. */
  readonly outcome: CallPushOutcome | null
  /** The hub on screen holds this phone's registration. */
  readonly isRegistered: boolean
}

export function doorbellCallsView({ enabled, readiness, isDenied, outcome, isRegistered }: DoorbellCallsFacts): DoorbellCallsView {
  if (readiness !== null && readiness.reason !== 'ok') return { kind: 'blocked', reason: readiness.reason }
  // Never asked is not blocked.
  if (readiness?.notificationsAllowed === false && (enabled || isDenied)) return { kind: 'notifications-blocked' }
  if (!enabled) return { kind: 'off' }
  if (outcome !== null && outcome !== 'ok') return { kind: 'blocked', reason: outcome }
  return { kind: isRegistered ? 'on' : 'pending' }
}

/** The refusals that are the phone's own: nothing the person or the hub does changes them. */
const PHONE_CANNOT: readonly CallPushOutcome[] = ['not-supported', 'no-secure-hardware', 'no-google-services']

/** What the switch shows. On a phone that cannot, it is off and dead; the stored choice is not touched. */
export function doorbellCallsSwitch(enabled: boolean | null, view: DoorbellCallsView): { readonly value: boolean; readonly isDisabled: boolean } {
  const isPhoneUnable = view.kind === 'blocked' && PHONE_CANNOT.includes(view.reason)
  return {
    value: enabled === true && view.kind !== 'notifications-blocked' && !isPhoneUnable,
    isDisabled: enabled === null || isPhoneUnable,
  }
}
