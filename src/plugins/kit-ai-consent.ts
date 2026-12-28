/**
 * kit-ai-consent — the person's agreement to where the text of a run goes (planning#1520).
 *
 * - What a person can agree to, and what covers what, is `kit-ai-consent-items.ts`. A text that stays on the device
 *   asks nothing, is granted without a sheet and is never stored.
 * - The kit is the one that asks and the one that keeps: an app names its conversation and its photos, and has no way
 *   to say that something was agreed to. The one thing recorded without a sheet is WHERE a conversation has been
 *   (`place`): away when its first message goes to the hub and nothing is known of it, and not away once this device
 *   answered in it. From there only a yes of the person takes it away again: a run on the hub never does.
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
 * - A person whose record is deleted (somebody else signed in, or the hub was removed) is forgotten here too: what was
 *   held in memory goes, and nothing of it is written any more (`forget`).
 * - The log sink and the change listener are not the shell's: what they throw ends there.
 *
 * THERE MUST BE EXACTLY ONE CONSENT PER PERSON AND SHELL. A write is not preceded by a fresh read: it sends what
 * this instance holds. Two instances for one person would each write their own list, and the second write would
 * drop what the first one stored. Take them from ONE `createAiConsentRegistry` per shell, never from
 * `createAiConsent` directly (it is exported for the registry and the specs).
 */
import type { AiChoice } from './kit-ai-choice.js'
import { consentCovers, consentItemsOf, consentKeepable, consentReach, itemHeld, parseAiConsent, withAiConsent, withOneYes, withStoredConsent, type AiConsentItem, type AiConsentNeed } from './kit-ai-consent-items.js'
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
import type { AiConsentAnswer } from './kit-ai-types.js'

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

export interface AiConsentRecord {
  readonly version: 2
  readonly granted: readonly AiConsentItem[]
}

/** The storage of one device. `person` is an opaque id of the signed-in person on their hub. */
export interface AiConsentStore {
  read(person: string): Promise<unknown>
  write(person: string, record: AiConsentRecord): Promise<void>
  /** Told before the records of some people are deleted: what is held of them in memory must go with them. */
  onForgotten(listener: (gone: (person: string) => boolean) => void): void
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
  /**
   * Where that conversation is being answered now. `away`: on the hub, and everything said in it so far goes there.
   * Called by the runner for a run that starts, never for an app.
   */
  place(conversation: string, away: boolean): void
  /** The person's record is being deleted: nothing is held or written from here on. Final. */
  forget(): void
}

/** Where that conversation is known to have been; `null`: nothing is known of it. */
function placeOf(granted: readonly AiConsentItem[], conversation: string): boolean | null {
  const known = granted.find((item) => typeof item !== 'string' && item.kind === 'conversation' && item.conversation === conversation)
  return typeof known === 'object' && known.kind === 'conversation' ? known.away : null
}
const withPlaceAway = (granted: readonly AiConsentItem[], conversation: string): readonly AiConsentItem[] => withAiConsent(granted, { kind: 'conversation', conversation, away: true })

const always: AiConsentStillWanted = () => true

/** The words of a log line. The destination is left out: it is the hub's, not a word of the contract. */
const logged = (need: AiConsentNeed): Pick<AiConsentLogFacts, 'reach' | 'chat'> => ({
  reach: consentReach(need),
  chat: typeof need === 'string' ? null : need.photos === null ? 'text' : 'photos',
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
  /** Conversations the hub answered while the store was unread: they are away unless the store knows them. */
  let assumedAway: readonly string[] = []
  let forgotten = false

  const timers = safeAiTimers(deps.timers)
  const write = aiLogWriter(deps.log)
  const say = (facts: AiConsentLogFacts): void => write(aiConsentLogLine(facts))
  const changed = (): void => quietly(deps.onChange)
  const isRead = (): boolean => read === 'ok'
  const needsSave = (): boolean => granted.some((item) => !itemHeld(saved, item))

  /**
   * Sends what is held and not stored. One write at a time; the answer does not say whether it landed.
   * `afterLateFailure`: this write is the one new attempt made after a write failed past its bound.
   */
  const save = (afterLateFailure = false): Promise<void> => {
    // A grant made while a write is on its way is written after it, with everything held by then.
    if (saving !== null) return saving.then(() => save())
    // Never into a store that was not read (it may hold a wider grant), and never past a write that is still out.
    if (forgotten || !isRead() || writeOut || !needsSave()) return Promise.resolve()
    const writing = granted
    writeOut = true
    /** The bound passed before this write answered: nobody is waiting for it, so what it leaves owed is its own. */
    let late = false
    const isLate = (): boolean => late
    const landed = promised(() => deps.store.write(deps.person, { version: 2, granted: writing })).then(
      () => {
        writeOut = false
        saved = writing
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
    if (forgotten) return
    const held = parseAiConsent(stored)
    // An answer given while the store could not be read is kept, on top of what the store holds.
    const known = withStoredConsent(granted, held)
    const merged = assumedAway.filter((conversation) => placeOf(known, conversation) === null).reduce(withPlaceAway, known)
    assumedAway = []
    if (read === 'failed') write(aiConsentReadLogLine('recovered', null))
    const again = isRead()
    const same = again && merged === granted
    read = 'ok'
    granted = merged
    // A read that answers after another one did says nothing newer than what was written since.
    if (!again) saved = held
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

  const withdrawn = (need: AiConsentNeed): AiConsentAnswer => {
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
    if (forgotten || !wanted()) return withdrawn(need)
    const given = consentItemsOf(need)
    granted = withOneYes(granted, given)
    changed()
    await save()
    say({ ...logged(need), outcome: 'granted', stored: given.every((item) => itemHeld(saved, item)) })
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
    if (!consentKeepable(need)) {
      say({ ...logged(need), outcome: 'not-keepable', stored: null })
      return 'declined'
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

  const place = (conversation: string, away: boolean): void => {
    const was = placeOf(granted, conversation)
    // What this device said in it leaves only with a yes of the person, never because the hub answered a message.
    if (forgotten || was === away || (away && was === false)) return
    if (away && !isRead()) {
      // The store may know that this device answered in it: that would win.
      if (!assumedAway.includes(conversation)) assumedAway = [...assumedAway, conversation]
      return
    }
    granted = withAiConsent(granted, { kind: 'conversation', conversation, away })
    changed()
    void save()
  }

  return {
    state: () => (isRead() ? { loaded: true, granted } : { loaded: false, read: read === 'failed' ? 'failed' : 'pending', granted }),
    load,
    place,
    forget() {
      forgotten = true
      read = 'pending'
      granted = []
      assumedAway = []
    },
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
  deps.store.onForgotten((gone) => {
    const leaving = made.filter(({ person }) => gone(person))
    if (leaving.length === 0) return
    // Whoever comes back is asked and read anew.
    made = made.filter((entry) => !leaving.includes(entry))
    for (const { consent } of leaving) consent.forget()
    quietly(deps.onChange)
  })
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
