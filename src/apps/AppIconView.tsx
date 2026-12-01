/**
 * AppIconView — one app's icon: the image its addon ships (the dark variant on a dark
 * surface), or a glyph. An image that fails to load becomes the glyph, so an icon never
 * leaves a blank button. Cached in memory only: an addon that changes its icon
 * keeps the same URL, and a disk cache would show the old one forever.
 */
import React, { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { Image } from 'expo-image'

import { useServer } from '../app/ServerProvider.js'
import { useTheme } from '../theme/theme-provider.js'
import type { AppIcon } from './app-catalog.js'
import { appIconDrawing, appIconFor, appIconRequest } from './app-icons.js'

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

  const drawing = appIconDrawing(icon, failed)
  if (icon.kind === 'image' && drawing.kind === 'image' && server !== null) {
    const source = appIconRequest(Platform.OS, server.serverUrl, addonId, icon, mode === 'dark', token)
    return (
      <Image
        source={source}
        style={{ width: size, height: size }}
        contentFit="contain"
        cachePolicy="memory"
        accessibilityIgnoresInvertColors
        onError={() => setFailed(true)}
        testID={`app-icon-image-${addonId}`}
      />
    )
  }
  const Glyph = appIconFor(drawing.kind === 'glyph' ? drawing.name : 'layers')
  return <Glyph size={size} color={color} />
}
