/** "Restart now", wherever it is offered: when it would cut a call, a download or a running activity it says so instead. */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { useNotice } from '../components/ui/confirm.js'
import { restartBlocker } from './busy-work.js'
import { restartForUpdate } from './app-update-activity.js'

/** Answers `true`, after saying why, when a restart has to wait. */
export function useRestartRefusal(): () => boolean {
  const { t } = useTranslation()
  const notice = useNotice()
  return useCallback(() => {
    const blocker = restartBlocker()
    if (blocker === null) return false
    const key = { call: 'v2.updates.waitCall', download: 'v2.updates.waitDownload', job: 'v2.updates.waitJob' }[blocker]
    notice({ title: t('v2.updates.waitTitle'), message: t(key) })
    return true
  }, [notice, t])
}

export function useRestartForUpdate(): () => Promise<void> {
  const refused = useRestartRefusal()
  return useCallback(async () => {
    if (!refused()) await restartForUpdate()
  }, [refused])
}
