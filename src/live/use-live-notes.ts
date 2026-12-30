/**
 * useLiveNotes: what the page said last of the live picture on this screen, for the places that already say such things.
 * With the other protocol chosen nobody says it, and then this is empty.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { type LiveNotes, qualityNoteKey, soundNoteKey } from './live-notes.js'

export interface ShownLiveNotes {
  readonly onLiveNotes: (notes: LiveNotes) => void
  /** Why the picture is smaller, as a sentence. */
  readonly reduced: string | undefined
  /** Why nothing is heard although it was asked for, as a sentence. */
  readonly silence: string | undefined
  /** The sound is on, and the browser holds it back until somebody touches the page. */
  readonly isSoundBlocked: boolean
}

export function useLiveNotes(deviceId: number, isLive: boolean): ShownLiveNotes {
  const { t } = useTranslation()
  const [notes, onLiveNotes] = useState<LiveNotes | null>(null)
  const isHubProtocol = useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub')
  const shown = isHubProtocol && isLive && notes?.deviceId === deviceId ? notes : null
  const quality = shown?.quality ?? null
  const sound = shown?.sound ?? null
  const soundKey = sound === null ? null : soundNoteKey(sound)
  return {
    onLiveNotes,
    reduced: quality === null ? undefined : t(qualityNoteKey(quality)),
    silence: soundKey === null ? undefined : t(soundKey),
    isSoundBlocked: sound === 'sound-blocked',
  }
}
