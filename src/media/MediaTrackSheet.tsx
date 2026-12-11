/**
 * MediaTrackSheet — "Audio & subtitles" of the player, in the shared selector
 * surface: the embedded audio tracks, and the subtitle tracks with an Off
 * entry, two independent single choices in one list. A pick applies at once
 * to this playback only (the preferred languages live in the media settings)
 * and the surface stays open, so both can be set in one visit.
 */
import React, { useMemo } from 'react'
import type { SelectorOption } from '@dominevo/ui-library/headless'
import { useTranslation } from 'react-i18next'
import {
  SelectorList,
  SelectorSurface,
  useSelectorLabels,
  useSelectorPresentation,
  type SelectorSection,
} from '../components/ui/selector/index.js'
import { trackLabel, type PlayerTrack } from './media-tracks.js'

export interface MediaTrackSheetProps {
  readonly audioTracks: readonly PlayerTrack[]
  readonly textTracks: readonly PlayerTrack[]
  /** The playing audio track index; null is the system default. */
  readonly audio: number | null
  /** The shown subtitle track index; null is off. */
  readonly text: number | null
  readonly onAudio: (index: number) => void
  readonly onText: (index: number | null) => void
  readonly onClose: () => void
}

const AUDIO = 'a'
const TEXT = 't'
const TEXT_OFF = 'off'

function trackIndexOf(value: string, prefix: string): number {
  return Number(value.slice(prefix.length))
}

export function MediaTrackSheet({ audioTracks, textTracks, audio, text, onAudio, onText, onClose }: MediaTrackSheetProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const labels = useSelectorLabels()
  const presentation = useSelectorPresentation()
  const sections = useMemo((): readonly SelectorSection[] => {
    const numbered = (n: number): string => t('media.player.trackNumber', { number: n })
    const optionOf = (prefix: string, track: PlayerTrack): SelectorOption => ({
      value: `${prefix}${String(track.index)}`,
      label: trackLabel(track, i18n.language, numbered),
    })
    const result: SelectorSection[] = []
    if (audioTracks.length > 0) {
      result.push({
        id: AUDIO,
        title: t('media.player.audio'),
        options: audioTracks.map((track) => optionOf(AUDIO, track)),
        selected: audio === null ? [] : [`${AUDIO}${String(audio)}`],
      })
    }
    if (textTracks.length > 0) {
      result.push({
        id: TEXT,
        title: t('media.player.subtitles'),
        options: [{ value: TEXT_OFF, label: t('media.player.subtitlesOff') }, ...textTracks.map((track) => optionOf(TEXT, track))],
        selected: [text === null ? TEXT_OFF : `${TEXT}${String(text)}`],
      })
    }
    return result
  }, [audioTracks, textTracks, audio, text, t, i18n.language])

  const pick = (sectionId: string, value: string): void => {
    if (sectionId === AUDIO) onAudio(trackIndexOf(value, AUDIO))
    else onText(value === TEXT_OFF ? null : trackIndexOf(value, TEXT))
  }

  return (
    <SelectorSurface
      label={t('media.player.tracks')}
      visible
      onClose={onClose}
      presentation={presentation}
      anchor={null}
      testID="media-track-sheet"
    >
      <SelectorList
        kind="single"
        label={t('media.player.tracks')}
        sections={sections}
        query=""
        presentation={presentation}
        labels={labels}
        onPick={pick}
        testID="media-track"
      />
    </SelectorSurface>
  )
}
