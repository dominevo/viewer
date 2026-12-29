/**
 * The place of the on-demand player, over every route (D483, planning#909). The app that has the cameras fills it, and
 * is also the only one that asks for the player.
 *
 * What draws it loads with the first request, with a box in the player's place meanwhile; on the web, where the code is
 * a file to fetch, it is fetched before, once the app is idle. A request that cannot be served is told and dropped: a
 * player that never appears would look like a press that did nothing.
 */
import React, { Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform, StyleSheet, View } from 'react-native'

import { useNotice } from '../components/ui/confirm.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { useOnDemandArea } from '../hooks/use-ondemand-area.js'
import { useNewTry } from '../lib/lazy-block.js'
import { log } from '../lib/logger.js'
import { cornerPosition, DEFAULT_ONDEMAND_CORNER, ONDEMAND_OVERLAY_Z, onDemandArea, resolveOnDemandBox } from '../lib/ondemand-geometry.js'
import { whenIdle } from '../lib/when-idle.js'
import { resolveOnDemandSize, useOnDemandPlayerStore } from '../store/ondemand-player-store.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS } from '../theme/tokens.js'
import { useContribution, type ContributedBlock } from './contributions.js'

/** Past the first lists, pictures and sockets of a start: the player's file never competes with them. */
export const PLAYER_PRELOAD_AFTER_MS = 10_000

function PlayerNotAvailable({ deviceId }: { readonly deviceId: number }): null {
  const { t } = useTranslation()
  const notice = useNotice()
  const close = useOnDemandPlayerStore((s) => s.close)
  useEffect(() => {
    log.warn('ondemand', 'closing: the player is not available', { tags: { deviceId } })
    notice({
      title: t('v2.onDemandPlayer.notAvailableTitle'),
      message: t(Platform.OS === 'web' ? 'v2.onDemandPlayer.notAvailableWeb' : 'v2.onDemandPlayer.notAvailable'),
    })
    close()
  }, [deviceId, close, notice, t])
  return null
}

/** The player's own frame, at the size and corner it will open with. */
function PlayerLoading(): React.JSX.Element {
  const { colors } = useTheme()
  const { container, insets } = useOnDemandArea()
  const prefs = useOnDemandPlayerStore((s) => s.prefs)
  const box = resolveOnDemandBox(resolveOnDemandSize(prefs), onDemandArea(container, insets))
  const at = cornerPosition(prefs.corner ?? DEFAULT_ONDEMAND_CORNER, box, container, insets)
  return (
    <View
      testID="ondemand-player-loading"
      pointerEvents="none"
      style={[styles.box, { left: at.x, top: at.y, width: box.width, height: box.height, borderColor: colors.border, backgroundColor: colors.background }]}
    >
      <SkeletonBox />
    </View>
  )
}

/** One request, from the press to the close: a new one is a new try at a player that did not load. */
function PlayerAsked({ player, deviceId }: { readonly player: ContributedBlock; readonly deviceId: number }): React.JSX.Element {
  useNewTry(player.renew)
  return (
    <RenderErrorBoundary
      fallback={<PlayerNotAvailable deviceId={deviceId} />}
      onError={(error) => log.warn('ondemand', 'the player could not be drawn', { tags: { deviceId }, error: error.message })}
    >
      <Suspense fallback={<PlayerLoading />}>
        {React.createElement(player)}
      </Suspense>
    </RenderErrorBoundary>
  )
}

export function OnDemandPlayerPlace(): React.JSX.Element | null {
  const player = useContribution('onDemandPlayer')
  const deviceId = useOnDemandPlayerStore((s) => s.request?.deviceId)
  const hydrate = useOnDemandPlayerStore((s) => s.hydrate)
  // The stored box is read at once, not with the first request: the player would open at one size and jump to another.
  useEffect(() => {
    void hydrate()
  }, [hydrate])
  // In the phone app the code is already on the phone: loading it early would only cost a pause.
  useEffect(() => {
    if (Platform.OS !== 'web' || player?.preload === undefined) return undefined
    const { preload } = player
    return whenIdle(() => {
      preload().catch((error: unknown) =>
        log.info('ondemand', 'the player could not be fetched ahead; the first request tries again', { error: error instanceof Error ? error.message : String(error) }))
    }, PLAYER_PRELOAD_AFTER_MS)
  }, [player])
  if (deviceId === undefined) return null
  if (player === null) return <PlayerNotAvailable deviceId={deviceId} />
  return <PlayerAsked player={player} deviceId={deviceId} />
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    zIndex: ONDEMAND_OVERLAY_Z,
    elevation: ONDEMAND_OVERLAY_Z,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
})
