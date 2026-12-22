/**
 * useSpeechOutput / useSpeechInput — a voice and ears for a plugin app (host API 23, planning#1466).
 *
 * One engine serves every hook (`kit-speech-engine.ts`). A hook stops what it started when its frame stops being the
 * visible app (or the application leaves the foreground) and when it unmounts; `revision` goes up when the frame comes
 * back, so an app re-asks `availability` (the user may have changed a language or a permission in the settings).
 * Importing this file loads no speech package: they are read on first use and a binary without them answers
 * `not-supported`. Browsers speak through their own voice and never recognise.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Platform } from 'react-native'

import { configureForPlayback } from '../live/audio-session.js'
import { audioOwners } from '../live/audio-owners.js'
import { log } from '../lib/logger.js'
import { loadSpeechSupport } from '../speech/speech-support.js'
import {
  createSpeechEngine,
  loadRecognitionPackage,
  loadSpeechPackage,
  type RecognizeInput,
  type RecognizeResult,
  type SpeakInput,
  type SpeechEngine,
} from './kit-speech-engine.js'
import { browserSynthesis, createWebSpeechOutput, type WebSpeechOutput } from './kit-speech-web.js'
import type { SpeakStatus, SpeechAvailability, SpeechVoice } from './kit-speech-output-model.js'
import type { SpeechInputAvailability } from './kit-speech-input-model.js'
import { useKitFrameActive } from './kit-frame.js'

export type { SpeakInput, RecognizeInput, RecognizeResult }
export type { SpeakStatus, SpeechAvailability, SpeechVoice, SpeechInputAvailability }

export interface KitSpeechOutput {
  /** Goes up each time the frame comes back to the screen; ask `availability` again then. */
  readonly revision: number
  availability(language: string): Promise<SpeechAvailability>
  voices(language: string): Promise<readonly SpeechVoice[]>
  speak(input: SpeakInput): Promise<SpeakStatus>
  stop(): void
}

export interface KitSpeechInput {
  readonly revision: number
  /** Never asks for the microphone. */
  availability(language: string): Promise<SpeechInputAvailability>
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
}

let engine: SpeechEngine | null = null

function nativeEngine(): SpeechEngine {
  engine ??= createSpeechEngine({
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    apiLevel: typeof Platform.Version === 'number' ? Platform.Version : 0,
    speechPackage: loadSpeechPackage,
    recognitionPackage: loadRecognitionPackage,
    support: loadSpeechSupport(),
    owners: audioOwners,
    configureForPlayback,
    clock,
    warn: (message, detail) => log.warn('speech', message, { detail }),
  })
  return engine
}

let webOutput: WebSpeechOutput | null = null

function output(): WebSpeechOutput {
  if (Platform.OS === 'web') {
    webOutput ??= createWebSpeechOutput(browserSynthesis(), audioOwners)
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

export function useSpeechOutput(): KitSpeechOutput {
  const active = useKitFrameActive()
  const revision = useRevision(active)
  const inFlight = useRef(0)

  useEffect(() => {
    if (!active && inFlight.current > 0) output().stop()
  }, [active])
  useEffect(
    () => () => {
      if (inFlight.current > 0) output().stop()
    },
    [],
  )

  const speak = useCallback(
    async (input: SpeakInput): Promise<SpeakStatus> => {
      // A hidden app makes no sound.
      if (!active) return 'stopped'
      inFlight.current++
      try {
        return await output().speak(input)
      } finally {
        inFlight.current--
      }
    },
    [active],
  )

  return useMemo(
    () => ({
      revision,
      availability: (language) => output().availability(language),
      voices: (language) => output().voices(language),
      speak,
      stop: () => output().stop(),
    }),
    [revision, speak],
  )
}

export function useSpeechInput(): KitSpeechInput {
  const active = useKitFrameActive()
  const revision = useRevision(active)
  const inFlight = useRef(0)
  const cancelMine = (): void => {
    if (inFlight.current > 0 && Platform.OS !== 'web') nativeEngine().cancel()
  }

  useEffect(() => {
    if (!active) cancelMine()
  }, [active])
  useEffect(() => cancelMine, [])

  const recognizeOnce = useCallback(
    async (input: RecognizeInput): Promise<RecognizeResult> => {
      if (Platform.OS === 'web') return { status: 'not-supported' }
      if (!active) return { status: 'cancelled' }
      inFlight.current++
      try {
        return await nativeEngine().recognizeOnce(input)
      } finally {
        inFlight.current--
      }
    },
    [active],
  )

  return useMemo(
    () => ({
      revision,
      availability: async (language) => (Platform.OS === 'web' ? 'not-supported' : nativeEngine().inputAvailability(language)),
      recognizeOnce,
      cancel: () => {
        if (Platform.OS !== 'web') nativeEngine().cancel()
      },
      openPermissionSettings: async () => {
        if (Platform.OS === 'web' || typeof Linking.openSettings !== 'function') return
        try {
          await Linking.openSettings()
        } catch (error) {
          log.warn('speech', 'could not open the system settings', { error })
        }
      },
    }),
    [revision, recognizeOnce],
  )
}
