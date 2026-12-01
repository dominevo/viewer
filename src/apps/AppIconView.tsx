/**
 * AppIconView — one app's icon: the image its addon ships (the dark variant on a dark
 * surface), or a glyph. An image that fails to load becomes the glyph, so an icon never
 * leaves a blank button.
 */
import React, { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { Image } from 'expo-image'

import { useServer } from '../app/ServerProvider.js'
import { useTheme } from '../theme/theme-provider.js'
import type { AppIcon } from './app-catalog.js'
import { appIconFor, appIconImageUrl } from './app-icons.js'

export interface AppIconViewProps {
  readonly icon: AppIcon
  readonly addonId: string
  readonly size: number
  /** The glyph colour (an image keeps its own). */
  readonly color: string
}

export function AppIconView({ icon, addonId, size, color }: AppIconViewProps): React.JSX.Element {
  const { server, token } = useServer()
  const { mode } = useTheme()
  const [failed, setFailed] = useState(false)
  const imageKey = icon.kind === 'image' ? `${addonId}:${icon.asset}:${icon.darkAsset ?? ''}:${mode}` : ''
  useEffect(() => setFailed(false), [imageKey])

  if (icon.kind === 'image' && !failed && server !== null) {
    const uri = appIconImageUrl(server.serverUrl, addonId, icon, mode === 'dark')
    // The web build rides the session cookie; native sends the token like a snapshot does.
    const headers = Platform.OS !== 'web' && token !== null ? { Authorization: `Bearer ${token}` } : undefined
    return (
      <Image
        source={{ uri, ...(headers ? { headers } : {}) }}
        style={{ width: size, height: size }}
        contentFit="contain"
        cachePolicy="memory-disk"
        accessibilityIgnoresInvertColors
        onError={() => setFailed(true)}
        testID={`app-icon-image-${addonId}`}
      />
    )
  }
  const Glyph = appIconFor(icon.kind === 'glyph' ? icon.name : 'layers')
  return <Glyph size={size} color={color} />
}
