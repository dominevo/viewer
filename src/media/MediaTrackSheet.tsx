/**
 * MediaTrackSheet — "Audio & subtitles" of the player: the embedded audio tracks,
 * the subtitle tracks with an Off entry, and the playback speed. A pick applies
 * at once to this playback only (the preferred languages live in the media
 * settings).
 */
import React from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MenuRow } from '../components/ui/MenuRow.js'
import { PickerSheet, PickerSheetButton } from '../components/ui/PickerSheet.js'
import { Check, X } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { SPEED_OPTIONS, speedLabel, trackLabel, type PlayerTrack } from './media-tracks.js'

export interface MediaTrackSheetProps {
  readonly audioTracks: readonly PlayerTrack[]
  readonly textTracks: readonly PlayerTrack[]
  /** The playing audio track index; null is the system default. */
  readonly audio: number | null
  /** The shown subtitle track index; null is off. */
  readonly text: number | null
  readonly speed: number
  readonly onAudio: (index: number) => void
  readonly onText: (index: number | null) => void
  readonly onSpeed: (speed: number) => void
  readonly onClose: () => void
}

export function MediaTrackSheet({ audioTracks, textTracks, audio, text, speed, onAudio, onText, onSpeed, onClose }: MediaTrackSheetProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const numbered = (n: number): string => t('media.player.trackNumber', { number: n })
  const mark = (on: boolean): React.ReactNode => (on ? <Check size={18} color={colors.primary} /> : null)
  const heading = (label: string): React.JSX.Element => (
    <Text style={[styles.heading, { color: colors.foregroundMuted }]}>{label}</Text>
  )
  return (
    <PickerSheet
      title={t('media.player.tracks')}
      testID="media-track-sheet"
      onClose={onClose}
      headerRight={
        <PickerSheetButton label={t('v2.common.close')} onPress={onClose}>
          <X size={18} color={colors.foreground} />
        </PickerSheetButton>
      }
    >
      <ScrollView contentContainerStyle={styles.list}>
        {audioTracks.length > 0 ? (
          <View>
            {heading(t('media.player.audio'))}
            {audioTracks.map((track) => (
              <MenuRow
                key={`a${track.index}`}
                label={trackLabel(track, i18n.language, numbered)}
                selected={audio === track.index}
                trailing={mark(audio === track.index)}
                onPress={() => onAudio(track.index)}
              />
            ))}
          </View>
        ) : null}
        {textTracks.length > 0 ? (
          <View>
            {heading(t('media.player.subtitles'))}
            <MenuRow label={t('media.player.subtitlesOff')} selected={text === null} trailing={mark(text === null)} onPress={() => onText(null)} />
            {textTracks.map((track) => (
              <MenuRow
                key={`t${track.index}`}
                label={trackLabel(track, i18n.language, numbered)}
                selected={text === track.index}
                trailing={mark(text === track.index)}
                onPress={() => onText(track.index)}
              />
            ))}
          </View>
        ) : null}
        <View>
          {heading(t('media.player.speed'))}
          {SPEED_OPTIONS.map((option) => (
            <MenuRow key={option} label={speedLabel(option)} selected={speed === option} trailing={mark(speed === option)} onPress={() => onSpeed(option)} />
          ))}
        </View>
      </ScrollView>
    </PickerSheet>
  )
}

const styles = StyleSheet.create({
  list: { paddingBottom: SPACING.lg },
  heading: {
    fontSize: TYPOGRAPHY.size.sm,
    fontWeight: TYPOGRAPHY.weight.medium,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.sm,
  },
})
