/**
 * use-alerts — what the Alerts pages are drawn from: the rules, every camera and, for an administrator,
 * the hub's Actions (which rules set the alarm off is read there). Nothing is said to be absent
 * before all of it answered.
 */
import { useMemo } from 'react'

import { alarmRelation, type AlertCamera, type AlertsInput } from '../../alerts/alerts-model.js'
import { useActionsList } from '../../data/use-actions-list.js'
import { FEATURE, useAllCameras, type CameraInfo } from '../../data/use-cameras.js'
import { useAdminVerdict, useMe } from '../../data/use-me.js'
import { useNcRules } from '../../data/use-notification-center.js'

export type AlertsRead =
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly retry: () => void }
  | {
      readonly status: 'ready'
      readonly input: AlertsInput
      /** Some rule runs an Action nobody could read: whether it sets the alarm off is not known. */
      readonly alarmUnread: boolean
    }

const toAlertCamera = (camera: CameraInfo): AlertCamera => ({
  id: camera.id,
  name: camera.name,
  hidden: camera.hidden,
  doorbell: camera.features.includes(FEATURE.doorbell),
})

export function useAlerts(enabled = true): AlertsRead {
  const rules = useNcRules()
  const cameras = useAllCameras()
  const verdict = useAdminVerdict()
  const me = useMe()
  const actions = useActionsList(enabled && verdict === 'admin')
  const actionsPending = verdict === 'pending' || (verdict === 'admin' && actions.isPending)
  const userId = me.data?.id

  return useMemo((): AlertsRead => {
    if (rules.data === undefined || cameras.data === undefined) {
      if (!rules.isError && !cameras.isError) return { status: 'pending' }
      const retry = (): void => {
        void rules.refetch()
        void cameras.refetch()
      }
      return { status: 'failed', retry }
    }
    if (actionsPending) return { status: 'pending' }
    const input: AlertsInput = { rules: rules.data, cameras: cameras.data.map(toAlertCamera), actions: actions.data, userId }
    return { status: 'ready', input, alarmUnread: rules.data.some((rule) => alarmRelation(rule, actions.data) === 'unknown') }
  }, [rules, cameras, actionsPending, actions.data, userId])
}
