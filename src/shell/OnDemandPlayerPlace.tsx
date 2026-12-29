/**
 * The place of the on-demand player, over every route (D483, planning#909). The app that has the cameras fills it, and
 * is also the only one that asks for the player.
 *
 * What draws it loads with the first request; until then there is nothing to draw. A request that cannot be served is
 * told and dropped: a player that never appears would look like a press that did nothing.
 */
import React, { Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { useNotice } from '../components/ui/confirm.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { log } from '../lib/logger.js'
import { useOnDemandPlayerStore } from '../store/ondemand-player-store.js'
import { useContribution } from './contributions.js'

function PlayerNotAvailable({ deviceId }: { readonly deviceId: number }): null {
  const { t } = useTranslation()
  const notice = useNotice()
  const close = useOnDemandPlayerStore((s) => s.close)
  useEffect(() => {
    log.warn('ondemand', 'closing: the player is not available', { tags: { deviceId } })
    notice({ title: t('v2.onDemandPlayer.notAvailableTitle'), message: t('v2.onDemandPlayer.notAvailable') })
    close()
  }, [deviceId, close, notice, t])
  return null
}

export function OnDemandPlayerPlace(): React.JSX.Element | null {
  const player = useContribution('onDemandPlayer')
  const deviceId = useOnDemandPlayerStore((s) => s.request?.deviceId)
  const hydrate = useOnDemandPlayerStore((s) => s.hydrate)
  // The stored box is read at once, not with the first request: the player would open at one size and jump to another.
  useEffect(() => {
    void hydrate()
  }, [hydrate])
  if (deviceId === undefined) return null
  const notAvailable = <PlayerNotAvailable deviceId={deviceId} />
  if (player === null) return notAvailable
  return (
    <RenderErrorBoundary fallback={notAvailable} onError={(error) => log.warn('ondemand', 'the player could not be drawn', { tags: { deviceId }, error: error.message })}>
      <Suspense fallback={null}>
        {React.createElement(player)}
      </Suspense>
    </RenderErrorBoundary>
  )
}
