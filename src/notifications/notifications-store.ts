/**
 * What the Settings row and the pre-permission screen share: the system
 * permission and the local flag, re-read on demand (the permission can change
 * behind the app's back, in the phone's Settings).
 */
import { create } from 'zustand'
import { log } from '../lib/logger.js'
import { disableNotifications, enableNotifications, type EnableOutcome } from './enable-flow.js'
import { readNotificationPermission, type NotificationPermission } from './permission.js'
import { getNotificationsEnabled } from './push-token.js'
import { syncPushRegistration } from './registration/runtime.js'

interface NotificationsState {
  readonly permission: NotificationPermission
  readonly enabled: boolean
  /** False until the first read answered: an unanswered read is not "off". */
  readonly loaded: boolean
  refresh: () => Promise<void>
  enable: () => Promise<EnableOutcome>
  disable: () => Promise<void>
}

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  permission: 'undetermined',
  enabled: false,
  loaded: false,
  refresh: async () => {
    try {
      const [permission, enabled] = await Promise.all([readNotificationPermission(), getNotificationsEnabled()])
      set({ permission, enabled, loaded: true })
    } catch (e: unknown) {
      log.error('notifications', 'state read failed', { error: e instanceof Error ? e.message : String(e) })
    }
  },
  enable: async () => {
    const outcome = await enableNotifications()
    await get().refresh()
    if (outcome === 'enabled') await syncPushRegistration()
    return outcome
  },
  disable: async () => {
    await disableNotifications()
    await get().refresh()
    await syncPushRegistration()
  },
}))
