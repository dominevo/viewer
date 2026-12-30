/**
 * usePagePlayback: what the page of one camera plays while the media connection draws it (planning#1368): the camera's
 * timeline (`page-timeline.ts`), or a clip that a provider keeps (`media-clip.ts`). The host has one set of
 * commands for both, so this is where a command finds the one that is on the screen.
 */
import type { ClipAsked, ClipInfo, ClipNews, LiveSession, LiveViewState, ViewStart } from '@dominevo/ui-library/media-player'
import { useState } from 'react'
import type { LiveNotes } from '../../../src/live/live-notes'
import type { ClipAudioReason } from '../../../src/recording/recording-messages'
import type { RecordedTrackSession } from '../playback/recorded-track-session'
import { type CarriedCommand, commandsTo, commandsToClip } from './carried-commands'
import { clipEndWord } from './clip-end-word'
import { type ClipAsker, createMediaClip, type MediaClip } from './media-clip'
import { type PlayerStateReport, stateReportOf } from './state-report'
import { createPageTimeline, type PageTimeline, type PageTimelineInput } from './page-timeline'

/** So long an opening is nothing to speak of. */
const OPENING_SAID_AFTER_MS = 4_000
/** A position from here on is a moment of the day: no clip is that long. */
const EPOCH_FROM_MS = 100_000_000_000

export interface PagePlaybackInput extends PageTimelineInput {
  /** The clip the page was opened on. */
  readonly startClip: Pick<ClipAsked, 'clipId' | 'provider'> | null
  /** The media connection draws the view. */
  readonly isOnMedia: () => boolean
}

export interface PagePlayback extends Omit<PageTimeline, 'hold'> {
  hold(session: Pick<LiveSession, 'timeline' | 'clip' | 'hasAskedForClip'> | null): void
  /** What is on the screen, or is being opened, is a clip. */
  isClip(): boolean
  /** Whether a player made now may ask the hub for what it starts with. */
  mayOpen(): boolean
  playClip(clipId: string, provider: string, offsetMs: number, asker: ClipAsker): void
  clipNews(news: ClipNews): void
  /** A person asked for the picture again. */
  again(): void
  /** What the host is told of the player's state. */
  stateReport(state: LiveViewState): PlayerStateReport
  /** What puts the WebRTC player where this one stands. */
  standing(deviceId: number, profile: string): readonly CarriedCommand<Pick<RecordedTrackSession, 'playRecorded' | 'playClip' | 'setRate'>>[]
}

/** The host's words for a silent clip. What it does not know is left out. */
const SILENT_BECAUSE: Readonly<Record<string, ClipAudioReason>> = {
  'no-track': 'no-audio-track',
  'unsupported-codec': 'unsupported-codec',
  rate: 'rate',
  failed: 'stream-failed',
}

/** Made once: what it is given must be good for the life of the player. */
export function usePagePlayback(input: PagePlaybackInput): PagePlayback {
  const [playback] = useState(() => createPagePlayback(input))
  return playback
}

export function createPagePlayback(input: PagePlaybackInput): PagePlayback {
  const { deviceId, startClip, isOnMedia, post, overlay, gestures, steps, tellNotes } = input
  let noted: LiveNotes['recorded'] = null
  // One place on the screen for the notes of both.
  const note = (recorded: LiveNotes['recorded']): void => {
    if (recorded === noted) return
    noted = recorded
    tellNotes({ recorded })
  }
  const timeline = createPageTimeline({ ...input, tellNotes: ({ recorded }) => note(recorded) })
  let endWord = 'clip-failed'
  let opening: ReturnType<typeof setTimeout> | null = null
  let rate = 1

  const log = (msg: string, data: Readonly<Record<string, unknown>>): void =>
    post({ type: 'log', scope: 'clip:play', msg, data: { deviceId, ...data } })
  const tellInfo = (clipId: string, { durationMs, audio, audioReason, incomplete }: ClipInfo): void => {
    if (durationMs !== null && durationMs > 0) post({ type: 'clipDuration', clipId, durationMs })
    const reason = audio || audioReason === null ? undefined : SILENT_BECAUSE[audioReason]
    post({
      type: 'clipAudio',
      clipId,
      carried: audio,
      ...(reason === undefined ? {} : { reason }),
      ...(reason === 'rate' ? { rate } : {}),
    })
    // The hub gives a word here, and no sentence of its own.
    if (incomplete !== null) post({ type: 'clipIncomplete', clipId, code: incomplete, reason: null })
  }
  const isOpening = (is: boolean): void => {
    if (is && opening !== null) return
    if (opening !== null) clearTimeout(opening)
    opening = is ? setTimeout(() => note('clip-opening'), OPENING_SAID_AFTER_MS) : null
    if (!is) note(null)
  }
  const clip: MediaClip = createMediaClip({
    startsWith:
      startClip === null || !isOnMedia()
        ? null
        : { clipId: startClip.clipId, provider: startClip.provider, offsetMs: 0 },
    hears: {
      state: (state) => {
        steps().state(state)
        // Nothing the hub has stored of the camera belongs over a clip: without a moment nothing is drawn.
        overlay.state('live')
        overlay.state('loading')
        post({ type: 'recState', state })
      },
      position: (positionMs) => {
        steps().position(positionMs)
        steps().presented(positionMs)
        // Not `presented`: the host lays the wall clock over that one.
        post({ type: 'position', positionMs })
      },
      info: tellInfo,
      scrubDrawn: () => post({ type: 'scrubDrawn' }),
      stepRefused: () => steps().refused('the player did not take the step'),
      opening: isOpening,
      opened: (offsetMs) => log('clip opened', { offsetMs }),
      over: ({ reason, detail, offsetMs, isFinal }, wasDrawn) => {
        if (reason !== 'left') endWord = clipEndWord(reason, wasDrawn)
        log('clip over', { reason, detail, offsetMs, isFinal, wasDrawn })
      },
      notDone: (what, reason) =>
        post({ type: 'log', scope: 'recorded:session', msg: 'not done in a clip', data: { deviceId, what, reason } }),
    },
  })

  /** To the camera's own time, with the speed and the pause the person chose in the clip. */
  const toMoment = (go: () => void): void => {
    if (!clip.isShown()) return go()
    const goesOnWith = clip.leave()
    go()
    timeline.setRate(goesOnWith)
  }
  const isOfClip = (ms: number): boolean => clip.isShown() && ms < EPOCH_FROM_MS

  return {
    isClip: () => isOnMedia() && clip.isShown(),
    mayOpen: clip.mayOpen,
    playClip: (clipId, provider, offsetMs, asker) => {
      if (asker === 'press') gestures.wire('playClip')
      clip.play({ clipId, provider, offsetMs: Math.max(0, Math.round(offsetMs)) }, asker)
    },
    clipNews: clip.news,
    again: clip.again,
    stateReport: (state) => {
      if (!clip.isShown()) return stateReportOf(state)
      if (state.state === 'connecting' && state.waitingFor === 'waking') {
        if (opening !== null) clearTimeout(opening)
        note('clip-waking')
      }
      // Nobody tries again: the camera may sleep, and a person has to ask.
      return state.state === 'error' ? { state: 'error', message: endWord, retry: 'never' } : stateReportOf(state)
    },
    standing: (id, profile) => {
      const place = clip.place()
      return place === null ? commandsTo(timeline.place(), id, profile) : commandsToClip(place, id)
    },
    start: (): ViewStart => clip.start() ?? timeline.start(),
    hold: (session) => {
      clip.hold(session)
      timeline.hold(session)
    },
    news: (news) => {
      // Under a clip the camera's timeline has nothing to say to the host.
      if (!clip.isShown()) timeline.news(news)
    },
    place: () => (clip.isShown() ? null : timeline.place()),
    served: (picture, target) => {
      // Its provider chose the quality, and nobody chooses another one.
      if (!clip.isShown()) timeline.served(picture, target)
    },
    seek: (ms) => (isOfClip(ms) ? clip.seek(ms) : toMoment(() => timeline.seek(ms))),
    scrubStart: (dragId) => (clip.isShown() ? clip.scrubStart(dragId) : timeline.scrubStart(dragId)),
    scrubTo: (ms, hint) => (clip.isShown() ? clip.scrubTo(ms, hint) : timeline.scrubTo(ms, hint)),
    scrubCommit: (ms, dragId) =>
      isOfClip(ms) ? clip.scrubCommit(ms, dragId) : toMoment(() => timeline.scrubCommit(ms, dragId)),
    setRate: (next) => {
      if (next !== 0) rate = next
      clip.setRate(next)
      if (!clip.isShown()) timeline.setRate(next)
    },
    step: (dir, stepId) => (clip.isShown() ? clip.step(dir, stepId) : timeline.step(dir, stepId)),
    goLive: () => {
      clip.leave()
      clip.setRate(1)
      rate = 1
      timeline.goLive()
    },
    warm: timeline.warm,
  }
}
