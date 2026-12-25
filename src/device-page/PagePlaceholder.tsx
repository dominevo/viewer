/** The shape of a device page before the hub has said what the device is: no word, no control, no earlier look. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { RADIUS, SPACING } from '../theme/tokens.js'
import { HEADLINE_TILE } from './PageHeadline.js'

function Bone({ width, height, radius = RADIUS.xl }: { readonly width: number | '100%'; readonly height: number; readonly radius?: number }): React.JSX.Element {
  return (
    <View style={{ width, height, borderRadius: radius, overflow: 'hidden' }}>
      <SkeletonBox />
    </View>
  )
}

export function PagePlaceholder(): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <View style={styles.page} accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')} testID="device-page-loading">
      <View style={styles.head}>
        <Bone width={HEADLINE_TILE} height={HEADLINE_TILE} />
        <View style={styles.words}>
          <Bone width={140} height={28} radius={RADIUS.md} />
          <Bone width={96} height={14} radius={RADIUS.md} />
        </View>
      </View>
      <Bone width="100%" height={48} />
      <Bone width="100%" height={132} />
      <Bone width="100%" height={96} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: SPACING.xl, paddingTop: SPACING.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xl },
  words: { gap: SPACING.md },
})
