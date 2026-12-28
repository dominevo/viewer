/**
 * use-alerts — what the Alerts pages are drawn from: who is asking, the rules, every camera and, for an
 * administrator, the hub's Actions (which rules set the alarm off is read there). Nothing is said to
 * be absent before all of it answered. The person's destinations only add a word to a line, so the
 * page does not wait for them.
 */
import { useMemo } from 'react'

import { alarmRelation, type AlertCamera, type AlertsInput } from '../../alerts/alerts-model.js'
import { useActionsList } from '../../data/use-actions-list.js'
import { FEATURE, useAllCameras, type CameraInfo } from '../../data/use-cameras.js'
import { useMe } from '../../data/use-me.js'
import { useNcRules, useNcTargets } from '../../data/use-notification-center.js'
import { useNotifierGroups } from '../../data/use-notifier-groups.js'
import { useRefetchOnReturn } from '../../data/use-refetch-on-return.js'

/** Some rule runs an Action nobody could read: whether it sets the alarm off is not known. */
export interface AlarmUnread {
  /** Read the Actions again. Absent when that is not what is missing: an ordinary person may not read them. */
  readonly retry?: () => void
}

export type AlertsRead =
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly retry: () => void }
  | { readonly status: 'ready'; readonly input: AlertsInput; readonly alarmUnread: AlarmUnread | undefined }

const toAlertCamera = (camera: CameraInfo): AlertCamera => ({
  id: camera.id,
  name: camera.name,
  hidden: camera.hidden,
  doorbell: camera.features.includes(FEATURE.doorbell),
})

export function useAlerts(): AlertsRead {
  const rules = useNcRules()
  const cameras = useAllCameras()
  // Whose rules are whose is read from it: without it the person's own rules would look like somebody else's.
  const me = useMe()
  const isAdmin = me.data?.isAdmin === true
  const actions = useActionsList(isAdmin)
  const targets = useNcTargets()
  const groups = useNotifierGroups(isAdmin)
  useRefetchOnReturn(rules.refetch)
  const actionsPending = isAdmin && actions.isPending
  const ownTargetIds = useMemo(() => targets.data?.map((target) => target.id), [targets.data])

  return useMemo((): AlertsRead => {
    if (rules.data === undefined || cameras.data === undefined || me.data === undefined) {
      const missing = [rules, cameras, me].filter((read) => read.data === undefined)
      if (!missing.some((read) => read.isError)) return { status: 'pending' }
      return { status: 'failed', retry: () => missing.forEach((read) => void read.refetch()) }
    }
    if (actionsPending) return { status: 'pending' }
    const input: AlertsInput = {
      rules: rules.data,
      cameras: cameras.data.map(toAlertCamera),
      actions: actions.data,
      userId: me.data.id,
      seesEveryCamera: isAdmin,
      destinations: { ownTargetIds, groups: groups.data },
    }
    const unknown = rules.data.some((rule) => alarmRelation(rule, actions.data) === 'unknown')
    const { refetch } = actions
    const alarmUnread: AlarmUnread | undefined = unknown ? { ...(isAdmin && actions.isError ? { retry: () => void refetch() } : {}) } : undefined
    return { status: 'ready', input, alarmUnread }
  }, [rules, cameras, me, isAdmin, actions, actionsPending, ownTargetIds, groups.data])
}
