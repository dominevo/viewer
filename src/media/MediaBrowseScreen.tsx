/**
 * MediaBrowseScreen — the Series and Movies sections: the library's titles as a
 * poster grid, sorted by title as the hub lists them.
 */
import React from 'react'
import { Clapperboard } from '../lib/icons.js'
import { useTranslation } from 'react-i18next'
import { EmptyState, ErrorState } from '../components/ui/EmptyState.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { StyleSheet, View } from 'react-native'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { MEDIA_CAPSULE_FOOTPRINT } from './components/MediaCapsule.js'
import { MediaPosterGrid } from './MediaPosterGrid.js'
import { useBrowse } from './use-media.js'

export interface MediaBrowseScreenProps {
  readonly kind: 'series' | 'movie'
}

export function MediaBrowseScreen({ kind }: MediaBrowseScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const browse = useBrowse(kind)
  if (browse.isError) {
    return <ErrorState title={t('media.browse.loadFailed')} onRetry={() => void browse.refetch()} />
  }
  if (browse.isPending) {
    return (
      <View style={styles.skeletons}>
        <SkeletonBox style={styles.skeleton} />
      </View>
    )
  }
  if (browse.data.items.length === 0) {
    return <EmptyState icon={Clapperboard} title={t(kind === 'series' ? 'media.browse.noSeries' : 'media.browse.noMovies')} />
  }
  return <MediaPosterGrid items={browse.data.items} bottomInset={MEDIA_CAPSULE_FOOTPRINT + SPACING['2xl']} />
}

const styles = StyleSheet.create({
  skeletons: { padding: SCREEN_GUTTER },
  skeleton: { height: 220 },
})
