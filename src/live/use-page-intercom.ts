/**
 * use-page-intercom: the talk button in front of a page that does the talking itself: the browser's iframe always, the
 * app's web view while its picture is on the hub's media connection (planning#1368).
 *
 * In the app the page's microphone needs the phone's sound session first, or the camera's sound stops with it; in the
 * browser the page must be told in the touch itself.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getEmbedChannel, MIC_IDLE, type MicReport, subscribeEmbedChannels } from './embed-channel.js'
import type { TalkNote } from './talk-notes.js'
import type { IntercomController } from './use-intercom.js'

/** The phone's sound session around a talk of the page. */
export interface PageTalkAudio {
  /** It never rejects. */
  readonly prepare: () => Promise<void>
  /** Said once for each `prepare`. */
  readonly done: () => void
}

export interface PageIntercom {
  /** There is a page to talk through. */
  readonly isThere: boolean
  readonly controller: IntercomController
}

/** From the press to the first word of the page. */
export const PAGE_ANSWER_MAX_MS = 5_000

export function usePageIntercom(deviceId: number, audio: PageTalkAudio | null = null): PageIntercom {
  const channel = useSyncExternalStore(subscribeEmbedChannels, () => getEmbedChannel(deviceId))
  const subscribe = useCallback((cb: () => void) => channel?.subscribeMicState(cb) ?? (() => undefined), [channel])
  const mic = useSyncExternalStore(subscribe, () => channel?.getMic() ?? MIC_IDLE)
  /** The failure the person has pressed again after. */
  const [dismissed, setDismissed] = useState(MIC_IDLE)
  /** What the page had said last when it was asked to talk: until it says more, it is being asked. */
  const [asked, setAsked] = useState<MicReport | null>(null)
  const isAsking = asked === mic
  const [ownError, setOwnError] = useState<TalkNote | null>(null)

  /** The talk this button began. `null`: none. */
  const begun = useRef<{ readonly end: () => void } | null>(null)
  const over = useCallback((): void => {
    begun.current?.end()
    begun.current = null
  }, [])

  // Every report is another object, so the same failure twice is heard twice.
  useEffect(() => {
    if (mic.state !== 'starting' && mic.state !== 'talking') over()
  }, [mic, over])
  useEffect(() => {
    if (!isAsking) return undefined
    const timer = setTimeout(() => {
      channel?.postCommand({ kind: 'setMic', value: false })
      setOwnError('talk-failed')
      setAsked(null)
      over()
    }, PAGE_ANSWER_MAX_MS)
    return () => clearTimeout(timer)
  }, [isAsking, channel, over])
  // A screen that goes away ends the talk it began.
  useEffect(
    () => () => {
      if (begun.current === null) return
      channel?.postCommand({ kind: 'setMic', value: false })
      over()
    },
    [channel, over],
  )

  const toggle = useCallback((): void => {
    if (channel === undefined || isAsking) return
    const now = channel.getMic()
    if (now.state === 'starting') return
    setDismissed(now)
    setOwnError(null)
    if (now.state === 'talking') return channel.postCommand({ kind: 'setMic', value: false })
    if (audio === null) return channel.postCommand({ kind: 'setMic', value: true })
    const mine = { end: audio.done }
    begun.current = mine
    setAsked(now)
    void audio.prepare().then(() => {
      if (begun.current === mine) channel.postCommand({ kind: 'setMic', value: true })
    })
  }, [channel, isAsking, audio])

  const isFailed = mic.state === 'error' && mic !== dismissed
  return {
    isThere: channel !== undefined,
    controller: {
      talking: mic.state === 'talking',
      busy: isAsking || mic.state === 'starting',
      error: isFailed ? (mic.reason ?? 'intercom error') : ownError,
      toggle,
    },
  }
}
