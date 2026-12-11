/**
 * MediaPlayerSheets — the two small pickers of the player's bottom row: the
 * playback speed (this playback only) and the subtitle size (a stored
 * preference), in the shared selector. A pick applies at once and closes it.
 */
import React from 'react'
import type { SelectorOption } from '@dominevo/ui-library/headless'
import { useTranslation } from 'react-i18next'
import { Selector } from '../components/ui/selector/index.js'
import { SUBTITLE_SIZES, type SubtitleSize } from './media-prefs-store.js'
import { SPEED_OPTIONS, speedLabel } from './media-tracks.js'

export interface MediaSpeedSheetProps {
  readonly speed: number
  readonly onPick: (speed: number) => void
  readonly onClose: () => void
}

const SPEED_CHOICES: readonly SelectorOption[] = SPEED_OPTIONS.map((option) => ({
  value: String(option),
  label: speedLabel(option),
}))

export function MediaSpeedSheet({ speed, onPick, onClose }: MediaSpeedSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <Selector
      kind="single"
      trigger="none"
      open
      label={t('media.player.speed')}
      options={SPEED_CHOICES}
      value={String(speed)}
      searchable={false}
      testID="media-speed"
      onChange={(value) => onPick(Number(value))}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  )
}

export interface MediaSubtitleSizeSheetProps {
  readonly size: SubtitleSize
  readonly onPick: (size: SubtitleSize) => void
  readonly onClose: () => void
}

export function MediaSubtitleSizeSheet({ size, onPick, onClose }: MediaSubtitleSizeSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const labels: Readonly<Record<SubtitleSize, string>> = {
    small: t('media.player.subtitleSizeSmall'),
    medium: t('media.player.subtitleSizeMedium'),
    large: t('media.player.subtitleSizeLarge'),
  }
  const options: readonly SelectorOption[] = SUBTITLE_SIZES.map((option) => ({ value: option, label: labels[option] }))
  return (
    <Selector
      kind="single"
      trigger="none"
      open
      label={t('media.player.subtitleStyle')}
      options={options}
      value={size}
      searchable={false}
      testID="media-subtitle-style"
      onChange={(value) => {
        const picked = SUBTITLE_SIZES.find((s) => s === value)
        if (picked !== undefined) onPick(picked)
      }}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  )
}
