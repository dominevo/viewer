/**
 * useSpeechOutput / useSpeechInput — a voice and ears for a plugin app (host API 23, planning#1466).
 *
 * One engine serves every hook (`kit-speech-engine.ts`). A hook stops what it started when its frame stops being the
 * visible app (or the application leaves the foreground) and when it unmounts; `revision` goes up when the frame comes
 * back, so an app re-asks `availability` (the user may have changed a language or a permission in the settings).
 * Importing this file loads no speech package: they are read on first use and a binary without them answers
 * `not-supported`. Browsers speak through their own voice and never recognise.
 */
import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Linking, Platform } from 'react-native'

import { configureForPlayback } from '../audio/audio-session.js'
import { audioOwners } from '../audio/audio-owners.js'
import { log } from '../lib/logger.js'
import { walkieHoldsAudioNow } from '../intercom/walkie-phase-probe.js'
import { loadSpeechSupport } from '../speech/speech-support.js'
import {
  createSpeechEngine,
  loadRecognitionPackage,
  loadSpeechPackage,
  type RecognizeCancelReason,
  type RecognizeInput,
  type RecognizeResult,
  type SpeakInput,
  type SpeechEngine,
  type SpeechOwner,
} from './kit-speech-engine.js'
import { browserSynthesis, createWebSpeechOutput, type WebSpeechOutput } from './kit-speech-web.js'
import { createSpeechLog, type RecognizeEndReason, type SpeechLog } from './kit-speech-log.js'
import { normalizeSpeechRate } from './kit-speech-output-model.js'
import type { SpeakStatus, SpeechAvailability, SpeechOutputAvailability, SpeechVoice } from './kit-speech-output-model.js'
import type { SpeechInputAvailability, SpeechInputReadiness, SpeechInputReason } from './kit-speech-input-model.js'
import { KitFrameContext, useKitFrameActive } from './kit-frame.js'

export type { SpeakInput, RecognizeInput, RecognizeResult }
export type { SpeakStatus, SpeechAvailability, SpeechOutputAvailability, SpeechVoice, SpeechInputAvailability }
export type { SpeechInputReadiness, SpeechInputReason }

export interface KitSpeechOutput {
  /** Goes up each time the frame comes back to the screen; ask `availability` again then. */
  readonly revision: number
  availability(language: string): Promise<SpeechOutputAvailability>
  voices(language: string): Promise<readonly SpeechVoice[]>
  speak(input: SpeakInput): Promise<SpeakStatus>
  stop(): void
}

export interface KitSpeechInput {
  readonly revision: number
  /** Never asks for the microphone. */
  availability(language: string): Promise<SpeechInputAvailability>
  /**
   * The same answer with its `reason` (planning#1532). Absent on a shell that predates it: check
   * `typeof input.availabilityDetail === 'function'`. Never asks for the microphone, and reads the phone on every call.
   */
  availabilityDetail?(language: string): Promise<SpeechInputReadiness>
  recognizeOnce(input: RecognizeInput): Promise<RecognizeResult>
  cancel(): void
  /** Opens the system settings page of this app, where a refused permission is changed. Nothing happens in a browser. */
  openPermissionSettings(): Promise<void>
}

/** Seconds-scale timers of the engine; the global clock lives here and nowhere else. */
const clock = {
  after(run: () => void, ms: number): () => void {
    const handle = setTimeout(run, ms)
    return () => clearTimeout(handle)
  },
  now: () => Date.now(),
}

let speechLogCell: SpeechLog | null = null

/** One log for the engine, the browser output and the hooks, so the installed-voices line is written once per change. */
function speechLog(): SpeechLog {
  speechLogCell ??= createSpeechLog(
    Platform.OS === 'web' ? 'web' : Platform.OS === 'ios' ? 'ios' : 'android',
    (message, data) => log.info('speech', message, data),
  )
  return speechLogCell
}

/** A hidden app makes no sound; the refusal is written like every other end of a `speak`. */
function refuseHidden(input: SpeakInput): SpeakStatus {
  speechLog().speak({
    status: 'stopped',
    reason: 'frame-hidden',
    language: input.language,
    voiceId: input.voiceId,
    choice: null,
    rate: normalizeSpeechRate(input.rate),
    textLength: input.text.trim().length,
    durationMs: 0,
  })
  return 'stopped'
}

/** A hidden app does not listen and a browser never does; the refusal is written like every other end of a `recognizeOnce`. */
function refuseRecognition(input: RecognizeInput, appId: string | null, result: RecognizeResult, end: RecognizeEndReason): RecognizeResult {
  speechLog().recognize({
    status: result.status,
    reason: undefined,
    end,
    error: null,
    code: null,
    detail: null,
    language: input.language,
    locale: null,
    probe: null,
    durationMs: 0,
    appId,
  })
  return result
}

/** A browser never recognises. Written once per app and language, like every other availability answer. */
function webInputReadiness(language: string, appId: string | null): SpeechInputReadiness {
  speechLog().inputAvailability({ status: 'not-supported', reason: undefined, language, probe: null, appId })
  return { status: 'not-supported' }
}

let engine: SpeechEngine | null = null

function nativeEngine(): SpeechEngine {
  // Starts loading the walkie port, so its phase can be read by the time the first session restore asks.
  walkieHoldsAudioNow()
  engine ??= createSpeechEngine({
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    apiLevel: typeof Platform.Version === 'number' ? Platform.Version : 0,
    speechPackage: loadSpeechPackage,
    recognitionPackage: loadRecognitionPackage,
    support: loadSpeechSupport(),
    owners: audioOwners,
    walkieHoldsAudio: walkieHoldsAudioNow,
    configureForPlayback,
    clock,
    warn: (message, detail) => log.warn('speech', message, { detail: detail instanceof Error ? `${detail.name}: ${detail.message}` : detail }),
    speechLog: speechLog(),
  })
  return engine
}

let webOutput: WebSpeechOutput | null = null

function output(): WebSpeechOutput {
  if (Platform.OS === 'web') {
    webOutput ??= createWebSpeechOutput(browserSynthesis(), audioOwners, clock, speechLog())
    return webOutput
  }
  const native = nativeEngine()
  return { availability: native.outputAvailability, voices: native.voices, speak: native.speak, stop: native.stop }
}

/** A counter that goes up when `active` turns true again after having been false. */
function useRevision(active: boolean): number {
  const [seen, setSeen] = useState(active)
  const [revision, setRevision] = useState(0)
  if (active !== seen) {
    setSeen(active)
    if (active) setRevision((r) => r + 1)
  }
  return revision
}

/** Stop and cancel never create an engine: without one nothing can be running. */
function stopOutput(owner: SpeechOwner): void {
  if (Platform.OS === 'web') webOutput?.stop(owner)
  else engine?.stop(owner)
}

function cancelRecognition(owner: SpeechOwner, why: RecognizeCancelReason): void {
  engine?.cancel(owner, why)
}

/**
 * The frame's activity as the callbacks see it NOW. A callback a timer or listener kept from an older render must not
 * speak for a hidden frame, nor stay refused after the frame came back, so it asks this cell and not its closure. It is
 * written in a layout effect: that runs before every passive effect of the same commit, so a call made from one of them
 * already sees the new value.
 */
function useActivityCell(active: boolean): { readonly isActive: () => boolean } {
  const [cell] = useState(() => {
    let current = active
    return {
      isActive: () => current,
      set: (value: boolean): void => {
        current = value
      },
    }
  })
  useLayoutEffect(() => cell.set(active), [active, cell])
  return cell
}

export function useSpeechOutput(): KitSpeechOutput {
  const active = useKitFrameActive()
  const revision = useRevision(active)
  const cell = useActivityCell(active)
  // This hook instance: its stop() and the cleanups below touch only what it started.
  const [owner] = useState<SpeechOwner>(() => ({}))

  useEffect(() => {
    if (!active) stopOutput(owner)
  }, [active, owner])
  useEffect(() => () => stopOutput(owner), [owner])

  return useMemo(
    () => ({
      revision,
      availability: (language) => output().availability(language),
      voices: (language) => output().voices(language),
      speak: async (input) => (cell.isActive() ? output().speak(input, owner) : refuseHidden(input)),
      stop: () => stopOutput(owner),
    }),
    [revision, cell, owner],
  )
}

export function useSpeechInput(): KitSpeechInput {
  const active = useKitFrameActive()
  const revision = useRevision(active)
  const cell = useActivityCell(active)
  const [owner] = useState<SpeechOwner>(() => ({}))
  // Names the asking app in the log; it changes nothing else.
  const { appId } = useContext(KitFrameContext)

  useEffect(() => {
    if (!active) cancelRecognition(owner, 'frame-left')
  }, [active, owner])
  useEffect(() => () => cancelRecognition(owner, 'unmounted'), [owner])

  return useMemo(() => {
    const readiness = async (language: string): Promise<SpeechInputReadiness> =>
      Platform.OS === 'web' ? webInputReadiness(language, appId) : nativeEngine().inputAvailability(language, appId)
    return {
      revision,
      availability: async (language) => (await readiness(language)).status,
      availabilityDetail: readiness,
      recognizeOnce: async (input) => {
        if (Platform.OS === 'web') return refuseRecognition(input, appId, { status: 'not-supported' }, 'no-engine')
        if (!cell.isActive()) return refuseRecognition(input, appId, { status: 'cancelled' }, 'frame-hidden')
        return nativeEngine().recognizeOnce(input, owner, appId)
      },
      cancel: () => cancelRecognition(owner, 'cancel-called'),
      openPermissionSettings: async () => {
        if (Platform.OS === 'web' || typeof Linking.openSettings !== 'function') return
        try {
          await Linking.openSettings()
        } catch (error) {
          log.warn('speech', 'could not open the system settings', { error })
        }
      },
    }
  }, [revision, cell, owner, appId])
}
