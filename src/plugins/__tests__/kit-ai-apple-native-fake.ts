/** A stand-in for the Apple AI native module: a spec answers each call by hand and emits its events. */
import type { DominevoAppleAiNative } from '../../../modules/dominevo-apple-ai/src/index.js'

export interface FakeCall {
  readonly fn: string
  readonly args: readonly unknown[]
  resolve(value: unknown): void
  reject(error: unknown): void
}

export interface FakeAppleNative {
  readonly native: DominevoAppleAiNative
  readonly calls: FakeCall[]
  /** The calls of one function, oldest first. */
  of(fn: string): FakeCall[]
  emit(event: string, body: unknown): void
  listeners(event: string): number
  /** What `modelStatus` / `translatorStatus` answer at once; unset, the spec resolves the call itself. */
  answer(fn: string, value: unknown): void
}

export const MODEL_AVAILABLE = { state: 'available', contextTokens: 4096, maxInputChars: 6144, maxOutputChars: 6144, languages: ['de-Latn-DE', 'it-Latn-IT', 'en-Latn-US'] }
export const TRANSLATOR_AVAILABLE = {
  state: 'available',
  languages: [
    { tag: 'it', state: 'ready' },
    { tag: 'de', state: 'ready' },
    { tag: 'fr', state: 'missing' },
  ],
}

export function fakeAppleNative(omit: readonly string[] = [], protocolVersion: unknown = 1): FakeAppleNative {
  const calls: FakeCall[] = []
  const answers = new Map<string, unknown>()
  const listeners = new Map<string, Set<(body: unknown) => void>>()
  const call = (fn: string, args: readonly unknown[]): Promise<unknown> => {
    if (answers.has(fn)) {
      calls.push({ fn, args, resolve: () => undefined, reject: () => undefined })
      return Promise.resolve(answers.get(fn))
    }
    return new Promise((resolve, reject) => {
      calls.push({ fn, args, resolve, reject })
    })
  }
  const all: Required<Omit<DominevoAppleAiNative, 'protocolVersion'>> = {
    modelStatus: () => call('modelStatus', []),
    translatorStatus: () => call('translatorStatus', []),
    translatorPairState: (from, to) => call('translatorPairState', [from, to]),
    runModel: (runId, request) => call('runModel', [runId, request]),
    translate: (runId, request) => call('translate', [runId, request]),
    cancelRun: (runId) => call('cancelRun', [runId]),
    addListener(event, listener) {
      const set = listeners.get(event) ?? new Set()
      listeners.set(event, set)
      set.add(listener)
      return { remove: () => void set.delete(listener) }
    },
  }
  const native: DominevoAppleAiNative = { protocolVersion, ...Object.fromEntries(Object.entries(all).filter(([name]) => !omit.includes(name))) }
  return {
    native,
    calls,
    of: (fn) => calls.filter((entry) => entry.fn === fn),
    emit: (event, body) => {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(body)
    },
    listeners: (event) => listeners.get(event)?.size ?? 0,
    answer: (fn, value) => void answers.set(fn, value),
  }
}

/** Lets every settled promise run its callbacks. */
export const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve()
}
