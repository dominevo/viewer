/**
 * kit-ai-consent — the person's agreement to where the text of a run goes (planning#1520).
 *
 * - A text that stays on the device asks nothing: the `device` reach is always covered (`consentCovers`, the one
 *   place for that rule), is granted without a sheet and is never stored. The question is about the hub reaches.
 * - Asked once per person and hub reach. Agreeing to a reach covers every narrower one; a wider reach asks again.
 * - A CHAT is asked about apart: per destination, the model the hub would hand it to, and for photos apart from text.
 *   A yes to photos covers the text at that destination, never the reverse; a yes to a reach covers no chat, and a
 *   yes to a chat covers no other text. A destination that has become wider asks again.
 * - Stored on the device behind an injected port. The stored value is parsed here: it is never trusted.
 * - Until the stored answer has been read the state is "not loaded", and it says which: still reading, or the read
 *   FAILED. Neither is ever taken for "the person has not agreed": a reach the session does not hold is `unknown`,
 *   not `consent-needed`, because the unread store may hold it. What was agreed in this session holds meanwhile.
 * - A read that fails, or that has not answered within `AI_CONSENT_STORE_TIMEOUT_MS`, is logged and read again by
 *   the next request (a tap re-reads before it decides). A good answer that arrives late is still taken. If the
 *   read fails again the person is asked, the answer holds for this session, and NOTHING is written: a store that
 *   could not be read may hold a wider grant, and a write would replace it. It is written once a read succeeds.
 * - Writes go out one at a time, and what the store holds is tracked by what a write CONFIRMED. A write that fails
 *   or does not answer in time is logged and made again at the next grant or load; none is started while an
 *   earlier one is still out, so an older record never lands over a newer one.
 * - A refusal is not stored: the next tap may ask again.
 * - One sheet at a time. A request that arrives while a sheet is open waits for its answer and is not asked itself:
 *   it is granted when that answer covers what it asked for.
 * - Nothing here opens a sheet on its own. `request` is called from a tap, with the function that asks, and it
 *   always answers: every wait on the store is bounded (EXCEPT under a timer source that throws when a timer is
 *   set: then a wait ends only when the store itself answers). The caller may pass a "still wanted" check for the
 *   time those waits and the sheet take: a request nobody wants any more opens no sheet and records nothing.
 * - A write that answers after its bound has nobody waiting for it: when it lands, what was granted meanwhile is
 *   written at once; when it fails, ONE new attempt is made, and a second late failure waits for a grant or load.
 * - The log sink and the change listener are not the shell's: what they throw ends there.
 *
 * THERE MUST BE EXACTLY ONE CONSENT PER PERSON AND SHELL. A write is not preceded by a fresh read: it sends what
 * this instance holds. Two instances for one person would each write their own list, and the second write would
 * drop what the first one stored. Take them from ONE `createAiConsentRegistry` per shell, never from
 * `createAiConsent` directly (it is exported for the registry and the specs).
 */
import type { AiChoice } from './kit-ai-choice.js'
import type { AiHubReach } from './kit-ai-engine.js'
import {
  aiConsentLogLine,
  aiConsentReadLogLine,
  aiConsentSaveLogLine,
  aiLogWriter,
  quietly,
  type AiConsentLogFacts,
  type AiConsentStoreFault,
  type AiLogSink,
} from './kit-ai-log.js'
import { AI_CONSENT_STORE_TIMEOUT_MS, promised, safeAiTimers, settledWithin, type AiTimers } from './kit-ai-timers.js'
import { field } from './kit-ai-parse.js'
import type { AiConsentAnswer, AiReach } from './kit-ai-types.js'

/** How far the text travels. A higher number is a wider reach. */
export const AI_REACH_WIDTH: Readonly<Record<AiReach, number>> = { device: 0, 'hub-local': 1, 'hub-cloud': 2 }

const REACHES: readonly AiReach[] = ['device', 'hub-local', 'hub-cloud']

/** One destination a chat on the hub may go to. */
export interface AiChatGrant {
  /** The hub's own name for the model a chat goes to. Opaque: compared, never shown and never logged. */
  readonly destinationId: string
  readonly reach: AiHubReach
  /** Photos may go there too. A yes to text alone never covers a photo. */
  readonly images: boolean
}

/** A destination as the hub offers it and as the sheet shows it. */
export interface AiChatDestination extends AiChatGrant {
  /** The kind of provider behind it, in the hub's words. For the sheet only: not compared, not stored, not logged. */
  readonly provider: string | null
}

/** What a person agreed to: a reach, for a text or a translation; a destination, for a chat on the hub. */
export type AiConsentItem = AiReach | AiChatGrant
/** What a person is asked about. */
export type AiConsentNeed = AiReach | AiChatDestination

const isReach = (item: AiConsentItem): item is AiReach => typeof item === 'string'
export const consentReach = (item: AiConsentItem): AiReach => (isReach(item) ? item : item.reach)
export const consentHasPhotos = (item: AiConsentItem): boolean => !isReach(item) && item.images
export const consentProvider = (need: AiConsentNeed): string | null => (typeof need === 'string' ? null : need.provider)
/** What a yes to this destination is: the destination without what was only shown. */
export const grantOf = ({ destinationId, reach, images }: AiChatGrant): AiChatGrant => ({ destinationId, reach, images })

export interface AiConsentNotLoaded {
  readonly loaded: false
  /** `pending`: the stored answer is not read yet. `failed`: the read failed; the next request reads again. */
  readonly read: 'pending' | 'failed'
  /** What was agreed in this session. The store may hold more. */
  readonly granted: readonly AiConsentItem[]
}
export interface AiConsentLoaded {
  readonly loaded: true
  readonly granted: readonly AiConsentItem[]
}
export type AiConsentState = AiConsentNotLoaded | AiConsentLoaded

/**
 * Whether `reach` needs no question. THE one place that says a text staying on the device is never asked about:
 * `device` is covered whatever was granted, so the choice never answers `consent-needed` for it, a request for it
 * is granted without a sheet, and it is never added to the stored list.
 */
export function consentCovers(granted: readonly AiConsentItem[], need: AiConsentItem): boolean {
  if (need === 'device') return true
  return granted.some((held) => {
    // Agreeing that texts go to the hub says nothing about a chat, and the reverse.
    if (isReach(held) !== isReach(need)) return false
    if (AI_REACH_WIDTH[consentReach(held)] < AI_REACH_WIDTH[consentReach(need)]) return false
    if (isReach(held) || isReach(need)) return true
    return held.destinationId === need.destinationId && (held.images || !need.images)
  })
}

/** The same list when `item` was already covered, so a caller can see that nothing changed. */
export function withAiConsent(granted: readonly AiConsentItem[], item: AiConsentItem): readonly AiConsentItem[] {
  return consentCovers(granted, item) ? granted : [...granted, isReach(item) ? item : grantOf(item)]
}

export interface AiConsentRecord {
  readonly version: 1
  readonly granted: readonly AiConsentItem[]
}

function parseGrant(value: unknown): AiChatGrant | null {
  const destinationId = field(value, 'destinationId')
  const reach = field(value, 'reach')
  const images = field(value, 'images')
  if (typeof destinationId !== 'string' || destinationId === '' || typeof images !== 'boolean') return null
  return reach === 'hub-local' || reach === 'hub-cloud' ? { destinationId, reach, images } : null
}

/** What the store gave back, reduced to what this build knows. Anything else is "nothing agreed". */
export function parseAiConsent(stored: unknown): readonly AiConsentItem[] {
  if (typeof stored !== 'object' || stored === null || !('granted' in stored)) return []
  const granted: unknown = stored.granted
  if (!Array.isArray(granted)) return []
  const held: readonly unknown[] = granted
  const grants = held.flatMap((item) => parseGrant(item) ?? [])
  return [...REACHES.filter((reach) => held.includes(reach)), ...grants]
}

/** The storage of one device. `person` is an opaque id of the signed-in person on their hub. */
export interface AiConsentStore {
  read(person: string): Promise<unknown>
  write(person: string, record: AiConsentRecord): Promise<void>
}

/** Shows the shell's sheet for one agreement. */
export type AiConsentAsk = (need: AiConsentNeed) => Promise<AiConsentAnswer>

/** Whether whoever asked is still there: the same person signed in, the app still mounted. */
export type AiConsentStillWanted = () => boolean

export interface AiConsent {
  state(): AiConsentState
  /** Reads the stored answer, unless it was read already. Never throws, and never waits longer than the bound. */
  load(): Promise<void>
  /**
   * Answers `granted` without asking when `need` is already covered. Never throws.
   * `stillWanted` is read after the wait for the stored answer and again before a grant is recorded: when it says
   * no (or throws), no sheet is opened, nothing is granted, and the answer is `declined`.
   */
  request(need: AiConsentNeed, ask: AiConsentAsk, stillWanted?: AiConsentStillWanted): Promise<AiConsentAnswer>
}

const always: AiConsentStillWanted = () => true

/** The words of a log line. The destination is left out: it is the hub's, not a word of the contract. */
const logged = (need: AiConsentItem): Pick<AiConsentLogFacts, 'reach' | 'chat'> => ({
  reach: consentReach(need),
  chat: isReach(need) ? null : need.images ? 'photos' : 'text',
})

/** What every consent of one shell shares. */
export interface AiConsentShellDeps {
  readonly store: AiConsentStore
  /** Called when the state changed, and only then. */
  readonly onChange: () => void
  readonly log: AiLogSink
  readonly timers: AiTimers
}

export interface AiConsentDeps extends AiConsentShellDeps {
  readonly person: string
}

export function createAiConsent(deps: AiConsentDeps): AiConsent {
  let read: 'pending' | 'failed' | 'ok' = 'pending'
  /** What the store holds, as far as it was read, plus what was agreed in this session. */
  let granted: readonly AiConsentItem[] = []
  /** What the store is KNOWN to hold: what a read gave back and what a write confirmed. */
  let saved: readonly AiConsentItem[] = []
  let reading: Promise<void> | null = null
  let saving: Promise<void> | null = null
  /** A write has been sent and has not answered, in time or not. */
  let writeOut = false
  let sheet: Promise<AiConsentAnswer> | null = null

  const timers = safeAiTimers(deps.timers)
  const write = aiLogWriter(deps.log)
  const say = (facts: AiConsentLogFacts): void => write(aiConsentLogLine(facts))
  const changed = (): void => quietly(deps.onChange)
  const isRead = (): boolean => read === 'ok'
  const needsSave = (): boolean => granted.some((item) => !consentCovers(saved, item))

  /**
   * Sends what is held and not stored. One write at a time; the answer does not say whether it landed.
   * `afterLateFailure`: this write is the one new attempt made after a write failed past its bound.
   */
  const save = (afterLateFailure = false): Promise<void> => {
    // A grant made while a write is on its way is written after it, with everything held by then.
    if (saving !== null) return saving.then(() => save())
    // Never into a store that was not read (it may hold a wider grant), and never past a write that is still out.
    if (!isRead() || writeOut || !needsSave()) return Promise.resolve()
    const writing = granted
    writeOut = true
    /** The bound passed before this write answered: nobody is waiting for it, so what it leaves owed is its own. */
    let late = false
    const isLate = (): boolean => late
    const landed = promised(() => deps.store.write(deps.person, { version: 1, granted: writing })).then(
      () => {
        writeOut = false
        saved = writing.reduce(withAiConsent, saved)
        // What was granted while this write was out is still owed: nothing else would send it before the next tap.
        if (isLate()) void save()
      },
      () => {
        writeOut = false
        write(aiConsentSaveLogLine('error'))
        // One new attempt, never a loop: if that one fails late too, the next grant or load writes.
        if (isLate() && !afterLateFailure) void save(true)
      },
    )
    const sent = settledWithin(timers, AI_CONSENT_STORE_TIMEOUT_MS, landed).then((inTime) => {
      saving = null
      if (inTime) return
      late = true
      write(aiConsentSaveLogLine('timeout'))
    })
    saving = sent
    return sent
  }

  const failRead = (cause: AiConsentStoreFault): void => {
    // A late failure of an old read changes nothing once another read has answered.
    if (read !== 'pending') return
    read = 'failed'
    write(aiConsentReadLogLine('failed', cause))
    changed()
  }

  /** Takes a stored answer, whenever it arrives: in time, or after its read was given up as failed. */
  const applyStored = (stored: unknown): void => {
    const held = parseAiConsent(stored)
    // An answer given while the store could not be read is kept, on top of what the store holds.
    const merged = held.reduce(withAiConsent, granted)
    if (read === 'failed') write(aiConsentReadLogLine('recovered', null))
    const same = isRead() && merged === granted
    read = 'ok'
    granted = merged
    saved = held.reduce(withAiConsent, saved)
    if (!same) changed()
    void save()
  }

  const readOnce = async (): Promise<void> => {
    const applied = promised(() => deps.store.read(deps.person)).then(applyStored, () => failRead('error'))
    if (!(await settledWithin(timers, AI_CONSENT_STORE_TIMEOUT_MS, applied))) failRead('timeout')
  }

  const load = (): Promise<void> => {
    if (isRead()) {
      // A grant that did not reach the store is sent again; the caller does not wait for it.
      void save()
      return Promise.resolve()
    }
    if (reading === null) {
      // Also after a read that failed or was given up: every load until a good answer reads again.
      reading = readOnce()
        .catch(() => undefined)
        .then(() => {
          reading = null
        })
    }
    return reading
  }

  const withdrawn = (need: AiConsentItem): AiConsentAnswer => {
    say({ ...logged(need), outcome: 'withdrawn', stored: null })
    return 'declined'
  }

  const askOnce = async (need: AiConsentNeed, ask: AiConsentAsk, wanted: () => boolean): Promise<AiConsentAnswer> => {
    let answer: AiConsentAnswer
    try {
      answer = await ask(need)
    } catch {
      answer = 'declined'
    }
    if (answer !== 'granted') {
      say({ ...logged(need), outcome: 'declined', stored: null })
      return 'declined'
    }
    // The sheet was open for as long as the person took: whoever asked may be gone. Nothing is recorded then.
    if (!wanted()) return withdrawn(need)
    granted = withAiConsent(granted, need)
    changed()
    await save()
    say({ ...logged(need), outcome: 'granted', stored: consentCovers(saved, need) })
    return 'granted'
  }

  const request = async (need: AiConsentNeed, ask: AiConsentAsk, stillWanted: AiConsentStillWanted): Promise<AiConsentAnswer> => {
    const wanted = (): boolean => {
      try {
        return stillWanted() === true
      } catch {
        return false
      }
    }
    if (!isRead()) await load()
    // The read may have taken up to its bound: no sheet opens for a person or an app that is no longer there.
    if (!wanted()) return withdrawn(need)
    if (consentCovers(granted, need)) {
      say({ ...logged(need), outcome: 'covered', stored: null })
      return 'granted'
    }
    if (sheet !== null) {
      await sheet
      const covered = consentCovers(granted, need)
      say({ ...logged(need), outcome: covered ? 'joined-granted' : 'joined-declined', stored: null })
      return covered ? 'granted' : 'declined'
    }
    const open = askOnce(need, ask, wanted)
      .catch((): AiConsentAnswer => 'declined')
      .then((answer) => {
        sheet = null
        return answer
      })
    sheet = open
    return open
  }

  return {
    state: () => (isRead() ? { loaded: true, granted } : { loaded: false, read: read === 'failed' ? 'failed' : 'pending', granted }),
    load,
    request: (need, ask, stillWanted = always) => request(need, ask, stillWanted).catch((): AiConsentAnswer => 'declined'),
  }
}

export interface AiConsentRegistry {
  /** The one consent of that person in this shell: the same object every time. */
  of(person: string): AiConsent
}

interface RegisteredConsent {
  readonly person: string
  readonly consent: AiConsent
}

/** One per shell. It is what makes "one consent per person" hold without anyone having to remember it. */
export function createAiConsentRegistry(deps: AiConsentShellDeps): AiConsentRegistry {
  let made: readonly RegisteredConsent[] = []
  return {
    of(person) {
      const known = made.find((entry) => entry.person === person)
      if (known !== undefined) return known.consent
      const consent = createAiConsent({ ...deps, person })
      made = [...made, { person, consent }]
      return consent
    },
  }
}

/**
 * `requestConsent` of the hook, called from a tap. `choose` reads the choice for the requirement as it is NOW.
 * `consent.request` reads the stored answer again when it was not read, so no read is made here.
 */
export async function requestAiConsent(
  choose: () => AiChoice,
  consent: AiConsent,
  ask: AiConsentAsk,
  stillWanted?: AiConsentStillWanted,
): Promise<AiConsentAnswer> {
  try {
    const { availability, chosen } = choose()
    if (availability.state === 'available') return 'granted'
    if (availability.state === 'consent-needed') return chosen === null ? 'declined' : await consent.request(chosen.consent, ask, stillWanted)
    // An engine is fixed and what is missing is the STORED answer (not read, or its read failed): read it again,
    // and ask, for this session, if it still cannot be read.
    if (availability.state === 'unknown' && chosen !== null) return await consent.request(chosen.consent, ask, stillWanted)
    return 'declined'
  } catch {
    return 'declined'
  }
}
