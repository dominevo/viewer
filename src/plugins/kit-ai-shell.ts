/**
 * kit-ai-shell — the ONE owner of the shell's AI (planning#1520). Pure: no React, no native import, no storage of
 * its own. `kit-ai.ts` makes the single instance and the hook `useKitAi()` over it.
 *
 * What is one per shell, and never per app or per mount: the engine reader, the engine slots (two apps share the
 * device's one model: the second is told `busy`), the consent registry (one consent per person) and the engines.
 *
 * LIFETIMES
 * - The owner lives as long as the JS runtime. Making it loads nothing.
 * - NOTHING HAPPENS BEFORE `start()`. The hook calls it from an effect, the Assistant page from its own, and every
 *   verb calls it first. Until then nothing native is touched, no store is read, no timer is armed and no line is
 *   written: `setPerson` only remembers who is signed in, and `availability` answers `unknown`. `start()` loads
 *   the engines and reads the choice and the consent of the remembered person.
 * - `stop()` (the shell host unmounting: sign out, hub switch) cancels every run, closes the sheet as declined,
 *   stops listening and disposes the engines; the shell is then as quiet as before its first start. It raises
 *   the revision, and a hook that is still mounted answers that by calling `start()` again (`kit-ai.ts`): the
 *   engines are loaded anew and each app rebuilds its runner over them. `availability` itself never starts
 *   anything, because it is read during a render.
 * - An APP (`attach()`, one per mounted hook) has its own runner over the shared parts. Its runs are cancelled
 *   when it is hidden or in the background (`setActive(false)`), when its frame unmounts (`detach()`), and when
 *   the person or the hub changes. While inactive or detached it starts nothing: a run answers `cancelled`.
 * - The PERSON is an opaque key of hub AND user, so a hub switch is a person change. A change cancels every run,
 *   declines an open consent sheet and, in a started shell, reads the new person's choice and consent. Nothing is
 *   carried over: the
 *   consent comes from the registry by person, and the choice is unread (`unknown`) until its own read answers.
 *   A failed read is never the defaults; the next thing an app does reads again.
 *
 * CONSENT. A text that stays on the device asks nothing; that rule lives in ONE place, `consentCovers` of
 * `kit-ai-consent-items.ts`, and nothing here repeats it. Only the hub reaches open the sheet, and what it says is
 * `kit-ai-sheet.ts`. It opens from `requestConsent`, and in the middle of a chat when the hub stops before somebody new, or before
 * it hands over the data of the house: that answer is the hub's to keep, so it is handed on and nothing is stored here.
 * A sheet belongs to the request that opened it: the end of another run, of the same app too, does not close it.
 * A conversation is kept under the app that named it: two apps with the same name for one never share a yes. One request at a time: `sheet()` is what the single host draws, and every way of
 * closing it other than the agree button is `declined`. Where modals are native, a sheet is not presented while
 * the previous one of this host is still being dismissed (`MODAL_DISMISS_SETTLE_MS`).
 *
 * The lines written here carry counts and closed words only: never a person, a prompt, an answer or a language.
 */
import { MODAL_DISMISS_SETTLE_MS, remainingDismissMs } from '../activity/present-after-dismiss.js'
import type { AiAbilityChoiceFacts } from './kit-ai-chat-choices.js'
import { aiPlacesInUse, type AiShellSettings } from './kit-ai-choice.js'
import type { AiAsked, AiChatConsentPort } from './kit-ai-chat.js'
import { createAiConsentRegistry, requestAiConsent, type AiConsentAsk, type AiConsentStore } from './kit-ai-consent.js'
import type { AiConsentItem } from './kit-ai-consent-items.js'
import { createAiEngineReader, type AiEngineSnapshot, type AiHomeAnswer } from './kit-ai-engine.js'
import type { AiShellEngines } from './kit-ai-engines.js'
import { aiLogWriter, quietly, type AiLogData, type AiLogSink } from './kit-ai-log.js'
import { field } from './kit-ai-parse.js'
import { aiFactsSignature } from './kit-ai-revision.js'
import { createAiRunner, type AiRunner, type AiSchemaValidator } from './kit-ai-run.js'
import { aiHomeSheetOf, aiSheetOf, type AiSheetFacts } from './kit-ai-sheet.js'
import { createAiEngineSlots } from './kit-ai-slots.js'
import { AI_CONSENT_STORE_TIMEOUT_MS, promised, safeAiTimers, settledWithin, type AiTimerClear, type AiTimers } from './kit-ai-timers.js'
import type { AiAvailability, AiChatInput, AiChatRequirement, AiConsentAnswer, AiDone, AiFailure, AiRequirement, AiRun, KitAi } from './kit-ai-types.js'

/** What the person set on the Assistant page: the two fields `assistant-settings.ts` stores. */
export type AiShellChoice = Pick<AiShellSettings, 'enabled' | 'engineChoice'>

/** The stored choice of each person. `read` rejects when the storage does. */
export interface AiShellSettingsPort {
  read(person: string): Promise<AiShellChoice>
  write(person: string, choice: AiShellChoice): Promise<void>
}

/** The consent sheet the host draws now. */
export interface AiSheetRequest extends AiSheetFacts {
  readonly id: number
}

export interface AiShellDeps<TSchema> {
  /** Called by `start()`, never before. May throw: the shell then has no engine. */
  readonly loadEngines: () => AiShellEngines<TSchema>
  readonly consentStore: AiConsentStore
  readonly settings: AiShellSettingsPort
  readonly validate: AiSchemaValidator<TSchema>
  readonly now: () => number
  readonly log: AiLogSink
  readonly timers: AiTimers
  /** The platform presents modals natively (not the web): a closing sheet must be waited out. */
  readonly nativeModals: boolean
}

/** One mounted `useKitAi()`: the verbs of the contract, and what its frame tells the shell. */
export interface AiShellApp<TSchema> extends Omit<KitAi<TSchema>, 'revision' | 'openSettings' | 'chatChoices'> {
  /** Who may answer a chat; `kit-ai.ts` names this device and the hub in the person's language. Empty before `start()`. */
  chatChoices(requirement: AiChatRequirement): readonly AiAbilityChoiceFacts[]
  /** Visible and in the foreground. `false` cancels its runs. */
  setActive(active: boolean): void
  /** The frame unmounted. Final. */
  detach(): void
}

export interface AiShell<TSchema> {
  start(): void
  stop(): void
  /** `null`: nobody is signed in, or it is not known yet who. */
  setPerson(person: string | null): void
  /** `appId`: whose conversations these are. */
  attach(appId: string | null): AiShellApp<TSchema>
  revision(): number
  /** Told after the revision rose. */
  subscribe(listener: () => void): () => void
  /** The choice of the person, or `null` while it is unread. */
  choice(): AiShellChoice | null
  /** `false`: nothing was stored (unread choice, or the storage refused) and the choice is what it was. */
  saveChoice(next: AiShellChoice): Promise<boolean>
  /** The engines as the Assistant page shows them; empty before `start()`. */
  snapshots(): readonly AiEngineSnapshot[]
  sheet(): AiSheetRequest | null
  subscribeSheet(listener: () => void): () => void
  /** The answer of the sheet with that id; of any other, nothing. */
  answerSheet(id: number, answer: AiConsentAnswer): void
  /** Whether a host is mounted to draw the sheet. Without one, a request is declined. */
  setSheetHost(present: boolean): void
}

interface LoadedEngines<TSchema> {
  readonly made: AiShellEngines<TSchema>
  readonly generation: number
  readonly stop: () => void
}

interface BuiltRunner<TSchema> {
  readonly generation: number
  readonly runner: AiRunner<TSchema>
}

interface StoredChoice {
  readonly state: 'pending' | 'failed' | 'read'
  readonly value: AiShellChoice | null
}

interface AppEntry {
  cancel(): void
}

/** `closed`: the sheet went without an answer of the person. */
type SheetEnd = AiConsentAnswer | 'closed'

/** Who opened a sheet: one per request, so that nobody closes another's. */
interface SheetTicket {
  readonly owner: AppEntry
}

interface PendingSheet {
  readonly ticket: SheetTicket
  readonly resolve: (end: SheetEnd) => void
  /** Stops the wait for the previous sheet to finish closing. */
  readonly clear: AiTimerClear
  /** `null` while that wait goes on. */
  readonly request: AiSheetRequest | null
}

const noop = (): void => undefined
const UNKNOWN: AiAvailability = { state: 'unknown' }
const UNREAD: StoredChoice = { state: 'pending', value: null }
const ended = <T>(status: 'cancelled' | 'error'): AiRun<T> => ({ result: Promise.resolve<AiDone<T> | AiFailure>({ status }), cancel: noop })

/** The longest name an app may give a conversation. */
const CONVERSATION_CHARS = 200

/** The conversation under the app that named it. A name that is not one is empty: the runner refuses it. */
function own<T extends AiChatInput | AiChatRequirement>(appId: string | null, asked: T): T {
  const name = field(asked, 'conversation')
  if (name === undefined) return asked
  const usable = typeof name === 'string' && name !== '' && name.length <= CONVERSATION_CHARS
  return { ...asked, conversation: usable ? JSON.stringify([appId, name]) : '' }
}
const ownRequirement = (appId: string | null, requirement: AiRequirement): AiRequirement => (field(requirement, 'task') === 'chat' && requirement.task === 'chat' ? own(appId, requirement) : requirement)

export function createAiShell<TSchema>(deps: AiShellDeps<TSchema>): AiShell<TSchema> {
  const timers = safeAiTimers(deps.timers)
  const write = aiLogWriter(deps.log)
  // i18n-ok: diagnostic log lines, never shown to a person
  const note = (event: string, data: AiLogData = {}): void => write({ message: `ai-shell event=${event}`, data: { event, ...data } })
  const reader = createAiEngineReader()
  const slots = createAiEngineSlots()

  let loaded: LoadedEngines<TSchema> | null = null
  let generation = 0
  let person: string | null = null
  let stored: StoredChoice = UNREAD
  let reads = 0
  let reading = false
  let apps: readonly AppEntry[] = []
  let revision = 0
  let signature = ''
  /** The places last told to the engines; `null`: these engines were told nothing yet. */
  let placesTold: string | null = null
  let listeners: readonly (() => void)[] = []
  let sheetListeners: readonly (() => void)[] = []
  let hostPresent = false
  let pending: PendingSheet | null = null
  let sheetClosedAt: number | null = null
  let sheetIds = 0

  /** Throws while the person or their choice is not known: the runner turns that into `unknown`, never a default. */
  const settings = (): AiShellSettings => {
    if (person === null || stored.value === null) throw new Error('the assistant choice is not read')
    return { ...stored.value, consent: consents.of(person).state() }
  }

  const snapshots = (): readonly AiEngineSnapshot[] => (loaded === null ? [] : loaded.made.engines.map((engine) => reader.read(engine).snapshot))

  const factsNow = (): string => {
    const head = JSON.stringify([person, stored.state, loaded?.generation ?? 0])
    try {
      return `${head}${aiFactsSignature({ ...settings(), engines: snapshots() })}`
    } catch {
      return head
    }
  }

  /** Tells the engines where this person's runs may go, when that changed: the hub is asked nothing otherwise. */
  const tellPlaces = (): void => {
    const engines = loaded?.made
    if (engines === undefined) return
    const places = aiPlacesInUse(person === null ? null : stored.value)
    const key = places.join(' ')
    if (key === placesTold) return
    // Set first: an engine that answers by saying its status changed lands in `refresh` again.
    placesTold = key
    quietly(() => engines.use(places))
  }

  /** Raises the revision when an answer of `availability` may have changed, and only then. */
  const refresh = (): void => {
    tellPlaces()
    const next = factsNow()
    if (next === signature) return
    signature = next
    revision += 1
    for (const listener of listeners) quietly(listener)
  }

  const consents = createAiConsentRegistry({ store: deps.consentStore, onChange: refresh, log: deps.log, timers })

  const grantedNow = (): readonly AiConsentItem[] => (person === null ? [] : consents.of(person).state().granted)

  const tellSheet = (): void => {
    for (const listener of sheetListeners) quietly(listener)
  }

  const closeSheet = (end: SheetEnd): void => {
    const open = pending
    if (open === null) return
    pending = null
    quietly(open.clear)
    if (open.request !== null) sheetClosedAt = deps.now()
    open.resolve(end)
    if (open.request !== null) tellSheet()
  }

  const cancelEveryRun = (): void => {
    for (const app of apps) app.cancel()
  }

  const readChoice = (reader_: string): void => {
    reads += 1
    const mine = reads
    reading = true
    const current = (): boolean => reads === mine && person === reader_
    const failed = (cause: 'error' | 'timeout'): void => {
      if (!current() || stored.state === 'read') return
      reading = false
      stored = { state: 'failed', value: null }
      note('choice-read-failed', { cause })
      refresh()
    }
    const work = promised(() => deps.settings.read(reader_))
    work.then(
      (value) => {
        if (!current()) return
        reading = false
        stored = { state: 'read', value: { enabled: value.enabled, engineChoice: value.engineChoice } }
        refresh()
      },
      () => failed('error'),
    )
    void settledWithin(timers, AI_CONSENT_STORE_TIMEOUT_MS, work).then((inTime) => {
      if (!inTime) failed('timeout')
    })
  }

  /** A choice whose read failed is read again by the next thing an app does. */
  const readAgain = (): void => {
    if (person !== null && stored.state === 'failed' && !reading) readChoice(person)
  }

  /**
   * Reads the stores of the person, and only in a shell that was started: a launch or a sign-in costs a person
   * who never opens the assistant no read, no timer and no line.
   */
  const readPerson = (): void => {
    if (loaded === null || person === null) return
    if (stored.state === 'pending' && !reading) readChoice(person)
    void consents.of(person).load()
  }

  const start = (): void => {
    if (loaded !== null) return
    let made: AiShellEngines<TSchema> = { engines: [], subscribe: () => noop, use: noop, dispose: noop }
    try {
      made = deps.loadEngines()
    } catch {
      note('engines-failed')
    }
    generation += 1
    let stop = noop
    quietly(() => {
      stop = made.subscribe(refresh)
    })
    loaded = { made, generation, stop }
    placesTold = null
    note('start', { engines: made.engines.length })
    readPerson()
    refresh()
  }

  const stop = (): void => {
    const was = loaded
    if (was === null) return
    cancelEveryRun()
    closeSheet('closed')
    quietly(was.stop)
    quietly(() => was.made.dispose())
    loaded = null
    note('stop')
    refresh()
  }

  /**
   * Opens the sheet. Whether the request is still wanted (same person, app still shown) is NOT judged here: the
   * consent model checks that right before it asks and again before it records, with the check `requestConsent`
   * gives it. `null` facts: there is nothing to show.
   */
  const open = (ticket: SheetTicket, facts: AiSheetFacts | null): Promise<SheetEnd> =>
    new Promise<SheetEnd>((resolve) => {
      if (facts === null || !hostPresent || pending !== null) return resolve('closed')
      const show = (): void => {
        if (pending?.resolve !== resolve) return
        sheetIds += 1
        pending = { ticket, resolve, clear: noop, request: { id: sheetIds, ...facts } }
        tellSheet()
      }
      // iOS drops a sheet presented while another is still being dismissed: wait out the rest of ours.
      const wait = deps.nativeModals ? remainingDismissMs(sheetClosedAt, deps.now()) : 0
      pending = { ticket, resolve, clear: noop, request: null }
      if (wait <= 0) return show()
      pending = { ticket, resolve, clear: timers.set(show, Math.min(wait, MODAL_DISMISS_SETTLE_MS)), request: null }
    })

  /** The `device` reach never arrives here; the type cannot say so, so `aiSheetOf` has nothing to show for it. */
  const ask =
    (ticket: SheetTicket): AiConsentAsk =>
    async (need) => {
      const engineChoice = stored.value?.engineChoice
      const end = await open(ticket, engineChoice === undefined ? null : aiSheetOf(need, grantedNow(), engineChoice))
      return end === 'granted' ? 'granted' : 'declined'
    }

  const attach = (appId: string | null): AiShellApp<TSchema> => {
    let attached = true
    let active = true
    let built: BuiltRunner<TSchema> | null = null
    const entry: AppEntry = { cancel: () => built?.runner.cancelAll() }
    apps = [...apps, entry]

    const runner = (): AiRunner<TSchema> | null => {
      if (loaded === null) return null
      if (built === null || built.generation !== loaded.generation) {
        const fresh = createAiRunner<TSchema>({ engines: loaded.made.engines, settings, chatConsent, validate: deps.validate, now: deps.now, log: deps.log, timers, slots, reader })
        built = { generation: loaded.generation, runner: fresh }
      }
      return built.runner
    }
    const usable = (): boolean => attached && active
    const quiet = (): void => {
      entry.cancel()
      closeOwnSheet()
    }
    const closeOwnSheet = (): void => {
      if (pending?.ticket.owner === entry) closeSheet('closed')
    }
    /** `put` opens the sheet of this one request, and `stillWanted` says whether anybody still wants its answer. */
    const asked = <T>(wanted: () => boolean, nobody: T, put: (asker: string, ticket: SheetTicket, stillWanted: () => boolean) => Promise<T>): AiAsked<T> => {
      const asker = person
      const ticket: SheetTicket = { owner: entry }
      return {
        answer: asker === null ? Promise.resolve(nobody) : put(asker, ticket, () => person === asker && usable() && wanted()),
        withdraw() {
          if (pending?.ticket === ticket) closeSheet('closed')
        },
      }
    }
    const chatConsent: AiChatConsentPort = {
      ask: (need, wanted) => asked<AiConsentAnswer>(wanted, 'declined', (asker, ticket, still) => consents.of(asker).request(need, ask(ticket), still)),
      askHome: (destinations, wanted) =>
        asked<AiHomeAnswer | 'not-asked'>(wanted, 'not-asked', async (_asker, ticket, still) => {
          const end = still() ? await open(ticket, aiHomeSheetOf(destinations)) : 'closed'
          const answer = end === 'closed' || !still() ? 'not-asked' : end === 'granted' ? 'allow' : 'not-this-time'
          note('home-asked', { answer })
          return answer
        }),
      granted: grantedNow,
      place(conversation, away) {
        if (person !== null) consents.of(person).place(conversation, away)
      },
    }
    const run = <T>(launch: (from: AiRunner<TSchema>) => AiRun<T>): AiRun<T> => {
      if (!usable()) return ended('cancelled')
      try {
        start()
        readAgain()
        const from = runner()
        return from === null ? ended('error') : launch(from)
      } catch {
        return ended('error')
      }
    }

    return {
      availability(requirement) {
        try {
          return runner()?.availability(ownRequirement(appId, requirement)) ?? UNKNOWN
        } catch {
          return UNKNOWN
        }
      },
      chatChoices(requirement) {
        try {
          return runner()?.chatChoices(own(appId, requirement)) ?? []
        } catch {
          return []
        }
      },
      async requestConsent(requirement) {
        try {
          if (!usable()) return 'declined'
          start()
          readAgain()
          const asker = person
          const from = runner()
          if (asker === null || from === null) return 'declined'
          return await requestAiConsent(() => from.choice(ownRequirement(appId, requirement)), consents.of(asker), ask({ owner: entry }), () => person === asker && usable())
        } catch {
          return 'declined'
        }
      },
      generate: (input) => run((from) => from.generate(input)),
      structured: (input) => run((from) => from.structured(input)),
      stream: (input) => run((from) => from.stream(input)),
      translate: (input) => run((from) => from.translate(input)),
      chat: (input) => run((from) => from.chat(own(appId, input))),
      setActive(next) {
        if (!attached || next === active) return
        active = next
        if (!next) quiet()
      },
      detach() {
        if (!attached) return
        quiet()
        attached = false
        apps = apps.filter((other) => other !== entry)
      },
    }
  }

  return {
    start,
    stop,
    attach,
    setPerson(next) {
      if (next === person) return
      cancelEveryRun()
      closeSheet('closed')
      person = next
      stored = UNREAD
      reads += 1
      reading = false
      // Before `start()` the person is only remembered: `start()` reads.
      if (loaded !== null) note('person-changed', { signedIn: next !== null })
      readPerson()
      refresh()
    },
    revision: () => revision,
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((other) => other !== listener)
      }
    },
    choice: () => stored.value,
    async saveChoice(next) {
      const owner = person
      const before = stored
      if (owner === null || before.value === null) return false
      const kept: StoredChoice = { state: 'read', value: { enabled: next.enabled, engineChoice: next.engineChoice } }
      stored = kept
      if (!next.enabled) cancelEveryRun()
      refresh()
      try {
        await deps.settings.write(owner, next)
        return true
      } catch {
        note('choice-write-failed')
        if (person === owner && stored === kept) {
          stored = before
          refresh()
        }
        return false
      }
    },
    snapshots,
    sheet: () => pending?.request ?? null,
    subscribeSheet(listener) {
      sheetListeners = [...sheetListeners, listener]
      return () => {
        sheetListeners = sheetListeners.filter((other) => other !== listener)
      }
    },
    answerSheet(id, answer) {
      if (pending?.request?.id === id) closeSheet(answer)
    },
    setSheetHost(present) {
      hostPresent = present
      if (!present) closeSheet('closed')
    },
  }
}
