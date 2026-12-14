/**
 * useNotificationsRowState — the Settings "Receive notifications" row's state for the ACTIVE hub, shared with the shell
 * (the app tile's bell, the sheet's status line) so no surface re-derives "are notifications on". `null` where
 * notifications cannot work (no native support).
 */
import { useActiveServerId } from '../store/server-scope.js'
import { notificationsSupported } from './native-support.js'
import { hubRegistrationView, notificationsRowState, type NotificationsRowState } from './notifications-row.js'
import { useNotificationsStore } from './notifications-store.js'
import { useRegistrationStatus } from './registration/runtime.js'

export function useNotificationsRowState(): NotificationsRowState | null {
  const hubKey = useActiveServerId()
  const permission = useNotificationsStore((s) => s.permission)
  const enabled = useNotificationsStore((s) => s.enabled)
  const registration = useRegistrationStatus()
  if (!notificationsSupported()) return null
  return notificationsRowState(permission, enabled, hubRegistrationView(registration, hubKey))
}
