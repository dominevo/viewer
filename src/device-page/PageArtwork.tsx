/** The picture a device shows (a chart, a robot's map), whole on a quiet box; a picture that does not load says so with a glyph. */
import React, { useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { useAuthHeaders, useHubUrl } from '../plugins/kit-hub-url.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS } from '../theme/tokens.js'

const GLYPH = 40

export function PageArtwork({ url, icon, label }: { readonly url: string; readonly icon: string; readonly label: string }): React.JSX.Element {
  const { colors } = useTheme()
  const uri = useHubUrl()(url)
  const headers = useAuthHeaders()(uri)
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <View style={[styles.box, { backgroundColor: colors.surfaceHover }]} testID="device-page-artwork">
      {failed === uri ? (
        <CatalogIcon iconKey={icon} size={GLYPH} color={colors.foregroundMuted} />
      ) : (
        <Image source={{ uri, ...(headers === undefined ? {} : { headers }) }} accessibilityLabel={label} resizeMode="contain" onError={() => setFailed(uri)} style={styles.picture} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, borderRadius: RADIUS.xl, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  picture: { width: '100%', height: '100%' },
})
