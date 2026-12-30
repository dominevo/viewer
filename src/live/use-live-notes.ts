/**
 * useLiveNotes: what the page said last of the picture on this screen, for the places that already say such things.
 * With the other protocol chosen nobody says it, and then this is empty.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { isWaitingNote, type LiveNotes, qualityNoteKey, recordedNoteKey, recordingNoteKey, soundNoteKey } from './live-notes.js'

/** A sentence in the place of the recording or the clip that was asked for. */
export interface UnplayedNote {
  readonly title: string
  /** It is on its way: nothing is wrong. */
  readonly isWaiting: boolean
}

export interface ShownLiveNotes {
  readonly onLiveNotes: (notes: LiveNotes) => void
  /** Why the picture is smaller, as a sentence. */
  readonly reduced: string | undefined
  /** Why nothing is heard although it was asked for, as a sentence. */
  readonly silence: string | undefined
  /** The sound is on, and the browser holds it back until somebody touches the page. */
  readonly isSoundBlocked: boolean
  /** Why the recording or the clip that was asked for is not shown. Back at live nobody asks for one. */
  readonly unplayed: UnplayedNote | undefined
  /** Why the recording that runs is without the camera's sound, as a sentence. */
  readonly soundlessRecording: string | undefined
}

export function useLiveNotes(deviceId: number, isLive: boolean): ShownLiveNotes {
  const { t } = useTranslation()
  const [notes, onLiveNotes] = useState<LiveNotes | null>(null)
  const isHubProtocol = useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub')
  const said = isHubProtocol && notes?.deviceId === deviceId ? notes : null
  const shown = isLive ? said : null
  const recorded = isLive ? null : (said?.recorded ?? null)
  const quality = shown?.quality ?? null
  const sound = shown?.sound ?? null
  const recording = shown?.recording ?? null
  const soundKey = sound === null ? null : soundNoteKey(sound)
  return {
    onLiveNotes,
    reduced: quality === null ? undefined : t(qualityNoteKey(quality)),
    silence: soundKey === null ? undefined : t(soundKey),
    isSoundBlocked: sound === 'sound-blocked',
    unplayed: recorded === null ? undefined : { title: t(recordedNoteKey(recorded)), isWaiting: isWaitingNote(recorded) },
    soundlessRecording: recording === null ? undefined : t(recordingNoteKey(recording)),
  }
}
