/**
 * kit-ai-consent — the person's agreement to where the text of a run goes (planning#1520).
 *
 * - Asked once per person and reach. Agreeing to a reach covers every narrower one; a wider reach asks again.
 * - Stored on the device behind an injected port. The stored value is parsed here: it is never trusted.
 * - Until the stored answer has been read, the state is "not loaded" and the availability is `unknown`. A failed
 *   read is never taken for "the person has not agreed".
 * - A refusal is not stored: the next tap may ask again.
 * - Nothing here opens a sheet on its own. `request` is called from a tap, with the function that asks.
 */
import { aiConsentLogLine, type AiLogSink } from './kit-ai-log.js'
import type { AiAvailability, AiConsentAnswer, AiReach } from './kit-ai-types.js'

/** How far the text travels. A higher number is a wider reach. */
export const AI_REACH_WIDTH: Readonly<Record<AiReach, number>> = { device: 0, 'hub-local': 1, 'hub-cloud': 2 }

const REACHES: readonly AiReach[] = ['device', 'hub-local', 'hub-cloud']

export interface AiConsentNotLoaded {
  readonly loaded: false
}
export interface AiConsentLoaded {
  readonly loaded: true
  readonly granted: readonly AiReach[]
}
export type AiConsentState = AiConsentNotLoaded | AiConsentLoaded

export function consentCovers(granted: readonly AiReach[], reach: AiReach): boolean {
  return granted.some((held) => AI_REACH_WIDTH[held] >= AI_REACH_WIDTH[reach])
}

/** The same list when `reach` was already covered, so a caller can see that nothing changed. */
export function withAiConsent(granted: readonly AiReach[], reach: AiReach): readonly AiReach[] {
  return consentCovers(granted, reach) ? granted : [...granted, reach]
}

export interface AiConsentRecord {
  readonly version: 1
  readonly granted: readonly AiReach[]
}

/** What the store gave back, reduced to the reaches this build knows. Anything else is "nothing agreed". */
export function parseAiConsent(stored: unknown): readonly AiReach[] {
  if (typeof stored !== 'object' || stored === null || !('granted' in stored)) return []
  const granted: unknown = stored.granted
  if (!Array.isArray(granted)) return []
  const held: readonly unknown[] = granted
  return REACHES.filter((reach) => held.includes(reach))
}

/** The storage of one device. `person` is an opaque id of the signed-in person on their hub. */
export interface AiConsentStore {
  read(person: string): Promise<unknown>
  write(person: string, record: AiConsentRecord): Promise<void>
}

/** Shows the shell's sheet for one reach. */
export type AiConsentAsk = (reach: AiReach) => Promise<AiConsentAnswer>

export interface AiConsent {
  state(): AiConsentState
  /** Reads the stored answer. Safe to call again after a failed read. */
  load(): Promise<void>
  /** Answers `granted` without asking when the reach is already covered. Never throws. */
  request(reach: AiReach, ask: AiConsentAsk): Promise<AiConsentAnswer>
}

export interface AiConsentDeps {
  readonly store: AiConsentStore
  readonly person: string
  /** Called when the state changed, and only then. */
  readonly onChange: () => void
  readonly log: AiLogSink
}

interface PendingAsk {
  readonly reach: AiReach
  readonly answer: Promise<AiConsentAnswer>
}

export function createAiConsent(deps: AiConsentDeps): AiConsent {
  let loaded = false
  let granted: readonly AiReach[] = []
  let pending: PendingAsk | null = null

  const say = (reach: AiReach, outcome: 'granted' | 'declined' | 'covered', stored: boolean | null): void => {
    const line = aiConsentLogLine({ reach, outcome, stored })
    deps.log(line.message, line.data)
  }

  const load = async (): Promise<void> => {
    let stored: unknown
    try {
      stored = await deps.store.read(deps.person)
    } catch {
      return
    }
    // An answer given while the read was in flight is kept.
    const merged = parseAiConsent(stored).reduce(withAiConsent, granted)
    if (loaded && merged === granted) return
    loaded = true
    granted = merged
    deps.onChange()
  }

  const askOnce = async (reach: AiReach, ask: AiConsentAsk): Promise<AiConsentAnswer> => {
    let answer: AiConsentAnswer
    try {
      answer = await ask(reach)
    } catch {
      answer = 'declined'
    }
    if (answer !== 'granted') {
      say(reach, 'declined', null)
      return 'declined'
    }
    loaded = true
    granted = withAiConsent(granted, reach)
    let stored = true
    try {
      await deps.store.write(deps.person, { version: 1, granted })
    } catch {
      // The answer holds for this session; the next launch asks again.
      stored = false
    }
    say(reach, 'granted', stored)
    deps.onChange()
    return 'granted'
  }

  return {
    state: () => (loaded ? { loaded: true, granted } : { loaded: false }),
    load,
    async request(reach, ask) {
      if (!loaded) await load()
      if (consentCovers(granted, reach)) {
        say(reach, 'covered', null)
        return 'granted'
      }
      // One sheet at a time: a second tap for the same reach joins it, one for another reach is not asked.
      if (pending !== null) return pending.reach === reach ? pending.answer : 'declined'
      const answer = askOnce(reach, ask).finally(() => {
        pending = null
      })
      pending = { reach, answer }
      return answer
    },
  }
}

/** `requestConsent` of the hook: what to do for the availability a requirement has right now. */
export function requestAiConsent(availability: AiAvailability, consent: AiConsent, ask: AiConsentAsk): Promise<AiConsentAnswer> {
  if (availability.state === 'available') return Promise.resolve('granted')
  if (availability.state === 'consent-needed') return consent.request(availability.reach, ask)
  return Promise.resolve('declined')
}
