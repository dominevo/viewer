/**
 * kit-ai-consent — the person's agreement to where the text of a run goes (planning#1520).
 *
 * - Asked once per person and reach. Agreeing to a reach covers every narrower one; a wider reach asks again.
 * - Stored on the device behind an injected port. The stored value is parsed here: it is never trusted.
 * - Until the stored answer has been read the state is "not loaded", and it says which: still reading, or the read
 *   FAILED. Neither is ever taken for "the person has not agreed"; the availability is `unknown` for both.
 * - A failed read is logged and read again by the next request (a tap re-reads before it decides). If it fails
 *   again the person is asked, the answer holds for this session, and NOTHING is written: a store that could not
 *   be read may hold a wider grant, and a write would replace it. The answer is written once a read succeeds.
 * - A refusal is not stored: the next tap may ask again.
 * - One sheet at a time. A request that arrives while a sheet is open waits for its answer and is not asked itself:
 *   it is granted when that answer covers its reach.
 * - Nothing here opens a sheet on its own. `request` is called from a tap, with the function that asks.
 * - The log sink and the change listener are not the shell's: what they throw ends there.
 */
import type { AiChoice } from './kit-ai-choice.js'
import { aiConsentLogLine, aiConsentReadLogLine, aiLogWriter, quietly, type AiConsentLogFacts, type AiLogSink } from './kit-ai-log.js'
import type { AiConsentAnswer, AiReach } from './kit-ai-types.js'

/** How far the text travels. A higher number is a wider reach. */
export const AI_REACH_WIDTH: Readonly<Record<AiReach, number>> = { device: 0, 'hub-local': 1, 'hub-cloud': 2 }

const REACHES: readonly AiReach[] = ['device', 'hub-local', 'hub-cloud']

export interface AiConsentNotLoaded {
  readonly loaded: false
  /** `pending`: the stored answer is not read yet. `failed`: the read failed; the next request reads again. */
  readonly read: 'pending' | 'failed'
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
  /** Reads the stored answer, unless it was read already. Never throws. */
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

export function createAiConsent(deps: AiConsentDeps): AiConsent {
  let read: 'pending' | 'failed' | 'ok' = 'pending'
  /** What the store holds, as far as it was read, plus what was agreed in this session. */
  let granted: readonly AiReach[] = []
  /** An answer of this session that the store does not hold yet. */
  let unsaved = false
  let reading: Promise<void> | null = null
  let sheet: Promise<AiConsentAnswer> | null = null

  const write = aiLogWriter(deps.log)
  const say = (facts: AiConsentLogFacts): void => write(aiConsentLogLine(facts))
  const changed = (): void => quietly(deps.onChange)
  const isLoaded = (): boolean => read === 'ok' || granted.length > 0
  const isRead = (): boolean => read === 'ok'

  const save = async (): Promise<boolean> => {
    try {
      await deps.store.write(deps.person, { version: 1, granted })
      unsaved = false
      return true
    } catch {
      return false
    }
  }

  const readOnce = async (): Promise<void> => {
    let stored: unknown
    try {
      stored = await deps.store.read(deps.person)
    } catch {
      if (read === 'failed') return
      read = 'failed'
      write(aiConsentReadLogLine('failed'))
      changed()
      return
    }
    const wasLoaded = isLoaded()
    // An answer given while the store could not be read is kept, on top of what the store holds.
    const merged = parseAiConsent(stored).reduce(withAiConsent, granted)
    if (read === 'failed') write(aiConsentReadLogLine('recovered'))
    const same = wasLoaded && merged === granted
    read = 'ok'
    granted = merged
    if (unsaved) await save()
    if (!same) changed()
  }

  const load = (): Promise<void> => {
    if (isRead()) return Promise.resolve()
    if (reading === null) {
      reading = readOnce()
        .catch(() => undefined)
        .then(() => {
          reading = null
        })
    }
    return reading
  }

  const askOnce = async (reach: AiReach, ask: AiConsentAsk): Promise<AiConsentAnswer> => {
    let answer: AiConsentAnswer
    try {
      answer = await ask(reach)
    } catch {
      answer = 'declined'
    }
    if (answer !== 'granted') {
      say({ reach, outcome: 'declined', stored: null })
      return 'declined'
    }
    granted = withAiConsent(granted, reach)
    unsaved = true
    // Never into a store that was not read: it may hold a wider grant.
    const stored = isRead() ? await save() : false
    say({ reach, outcome: 'granted', stored })
    changed()
    return 'granted'
  }

  const request = async (reach: AiReach, ask: AiConsentAsk): Promise<AiConsentAnswer> => {
    if (!isRead()) await load()
    if (consentCovers(granted, reach)) {
      say({ reach, outcome: 'covered', stored: null })
      return 'granted'
    }
    if (sheet !== null) {
      await sheet
      const covered = consentCovers(granted, reach)
      say({ reach, outcome: covered ? 'joined-granted' : 'joined-declined', stored: null })
      return covered ? 'granted' : 'declined'
    }
    const open = askOnce(reach, ask)
      .catch((): AiConsentAnswer => 'declined')
      .then((answer) => {
        sheet = null
        return answer
      })
    sheet = open
    return open
  }

  return {
    state: () => (isLoaded() ? { loaded: true, granted } : { loaded: false, read: read === 'failed' ? 'failed' : 'pending' }),
    load,
    request: (reach, ask) => request(reach, ask).catch((): AiConsentAnswer => 'declined'),
  }
}

/**
 * `requestConsent` of the hook, called from a tap. `choose` reads the choice for the requirement as it is NOW: the
 * stored consent is read again first when it was not read, so the decision is made on what the store holds.
 */
export async function requestAiConsent(choose: () => AiChoice, consent: AiConsent, ask: AiConsentAsk): Promise<AiConsentAnswer> {
  try {
    if (!consent.state().loaded) await consent.load()
    const { availability, chosen } = choose()
    if (availability.state === 'available') return 'granted'
    if (availability.state === 'consent-needed') return await consent.request(availability.reach, ask)
    // An engine is fixed and only the stored consent is missing (its read failed): ask, for this session.
    if (availability.state === 'unknown' && chosen !== null && !consent.state().loaded) return await consent.request(chosen.reach, ask)
    return 'declined'
  } catch {
    return 'declined'
  }
}
