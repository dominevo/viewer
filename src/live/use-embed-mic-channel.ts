/**
 * use-embed-mic-channel: the app's web view as the page that `use-page-intercom.ts` talks through (planning#1368). Only
 * while its picture is on the hub's media connection: on WebRTC the app has a talk session of its own.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { createEmbedChannel, type EmbedChannel, registerEmbedChannel } from './embed-channel.js'
import { parseMicState } from './embed-player-messages.js'
import { embedCallScript } from './overlay-bridge.js'

export interface EmbedMicChannelInput {
  readonly deviceId: number
  readonly isOnMedia: boolean
  readonly inject: (script: string) => void
}

export interface EmbedMicChannel {
  /** Whether a message of the page was for this. */
  readonly heard: (raw: string) => boolean
  /** The page is gone, and its talk with it: the button and the sound session are let go. */
  readonly pageGone: () => void
}

export function useEmbedMicChannel({ deviceId, isOnMedia, inject }: EmbedMicChannelInput): EmbedMicChannel {
  const channelRef = useRef<EmbedChannel | null>(null)
  const injectRef = useRef(inject)
  useEffect(() => {
    injectRef.current = inject
  })
  useEffect(() => {
    if (!isOnMedia) return undefined
    const channel = createEmbedChannel((command) => {
      if (command.kind === 'setMic') injectRef.current(embedCallScript('setMic', command.value))
    })
    channelRef.current = channel
    const off = registerEmbedChannel(deviceId, channel)
    return () => {
      channelRef.current = null
      off()
    }
  }, [deviceId, isOnMedia])
  const heard = useCallback((raw: string): boolean => {
    const said = parseMicState(raw)
    if (said === null) return false
    channelRef.current?.setMicState(said.state, said.reason ?? null)
    return true
  }, [])
  const pageGone = useCallback((): void => channelRef.current?.setMicState('idle'), [])
  return useMemo(() => ({ heard, pageGone }), [heard, pageGone])
}
