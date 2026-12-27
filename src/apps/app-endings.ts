/**
 * app-endings — whether an app may open by itself after runs that ended badly (planning#909).
 *
 * A bad ending is the WHOLE app going down in the foreground: a crash, but also a dead battery or a kill for memory
 * (`crash-record.ts` cannot tell them apart), and nothing says the app on screen caused it. So one is only remembered;
 * after {@link BAD_ENDINGS} in a row with the same app on screen that app waits for a person to open it, or a crash at
 * every start would keep the settings out of reach.
 *
 * On screen means drawn with nothing of the shell over it: not under the settings or a call, not kept behind the Viewer.
 * A run that ended well with the app on screen clears the count, and so does staying on screen for
 * {@link GOOD_AFTER_MS}: longer than the few seconds that prove a copy (`held-builds.ts`), because an app that goes down
 * after ten seconds would clear its own count every time.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

import { isRecord } from '../data/cap-query.js'
import { previousEnding, type PreviousEnding } from '../lib/crash-reporter.js'
import { log } from '../lib/logger.js'

export const APP_ENDINGS_STORAGE_KEY = 'dominevo.v2.app-endings'
/** Bad endings in a row that stop an app from opening by itself. */
export const BAD_ENDINGS = 2
export const GOOD_AFTER_MS = 60_000

interface BadEndings {
  readonly family: string
  readonly count: number
}

interface EndingsDoc {
  /** The app on screen now, or when the run ended. */
  readonly onScreen: string | null
  readonly bad: BadEndings | null
  /** The apps whose stepping aside was told, until they are on screen again. */
  readonly told: readonly string[]
  /** When the last ending that was looked at was written: a start that could not replace it finds it again. */
  readonly countedAt: number | null
}

export interface EndingsDeps {
  readonly read: () => Promise<string | null>
  readonly write: (text: string) => Promise<void>
  /** How the run before this one ended. */
  readonly previous: () => Promise<PreviousEnding | null>
}

export interface AppEndings {
  /** Look at how the last run ended. Once per run, and before anything else here. */
  begin(): Promise<void>
  /** The app is on screen. Answers what to call when it no longer is. */
  shown(family: string): () => void
  /** It stayed on screen for {@link GOOD_AFTER_MS}. */
  confirmed(family: string): Promise<void>
  /** It must not open by itself. */
  tooMany(family: string): Promise<boolean>
  /** Whether the person still has to be told that it did not open; asking counts as telling. */
  toTell(family: string): Promise<boolean>
}

const NOTHING: EndingsDoc = { onScreen: null, bad: null, told: [], countedAt: null }

function parseEndings(text: string | null): EndingsDoc {
  if (text === null) return NOTHING
  try {
    const raw: unknown = JSON.parse(text)
    if (!isRecord(raw)) return NOTHING
    const { onScreen, bad, told, countedAt } = raw
    return {
      onScreen: typeof onScreen === 'string' ? onScreen : null,
      bad: isRecord(bad) && typeof bad.family === 'string' && typeof bad.count === 'number' ? { family: bad.family, count: bad.count } : null,
      told: Array.isArray(told) ? told.filter((x): x is string => typeof x === 'string') : [],
      countedAt: typeof countedAt === 'number' ? countedAt : null,
    }
  } catch {
    return NOTHING
  }
}

/** What the last run left, once its ending is known. */
function afterRun(doc: EndingsDoc, ending: PreviousEnding | null): EndingsDoc {
  const { onScreen, bad, countedAt } = doc
  const closed = { ...doc, onScreen: null, countedAt: ending?.at ?? countedAt }
  if (onScreen === null || ending === null || ending.at === countedAt) return closed
  const same = bad?.family === onScreen ? bad : null
  if (ending.bad) return { ...closed, bad: { family: onScreen, count: (same?.count ?? 0) + 1 } }
  return { ...closed, bad: same === null ? bad : null }
}

export function createAppEndings({ read, write, previous }: EndingsDeps): AppEndings {
  let doc: EndingsDoc | null = null
  let tail: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const result = tail.then(step, step)
    tail = result.catch(() => undefined)
    return result
  }
  const save = async (next: EndingsDoc): Promise<void> => {
    doc = next
    try {
      await write(JSON.stringify(next))
    } catch (e) {
      log.warn('apps', 'how the last run ended could not be saved', { error: String(e) })
    }
  }
  const current = async (): Promise<EndingsDoc> => {
    if (doc !== null) return doc
    const text = await read().catch((e: unknown) => {
      log.warn('apps', 'how the last run ended could not be read', { error: String(e) })
      return null
    })
    const before = parseEndings(text)
    const now = afterRun(before, await previous())
    doc = now
    if (now.bad !== null && now.bad !== before.bad) log.info('apps', 'the last run ended badly with an app on screen', { family: now.bad.family, inARow: now.bad.count })
    if (text !== null || now.countedAt !== null) await save(now)
    return now
  }
  const without = (list: readonly string[], family: string): readonly string[] => list.filter((f) => f !== family)

  return {
    begin: () => inTurn(async () => void (await current())),
    shown: (family) => {
      void inTurn(async () => {
        const now = await current()
        await save({ ...now, onScreen: family, told: without(now.told, family) })
      })
      return () => {
        void inTurn(async () => {
          const now = await current()
          if (now.onScreen === family) await save({ ...now, onScreen: null })
        })
      }
    },
    confirmed: (family) =>
      inTurn(async () => {
        const now = await current()
        if (now.bad?.family === family) await save({ ...now, bad: null })
      }),
    tooMany: (family) => inTurn(async () => {
      const { bad } = await current()
      return bad?.family === family && bad.count >= BAD_ENDINGS
    }),
    toTell: (family) =>
      inTurn(async () => {
        const now = await current()
        if (now.told.includes(family)) return false
        await save({ ...now, told: [...now.told, family] })
        return true
      }),
  }
}

let shared: AppEndings | null = null

export function appEndings(): AppEndings {
  shared ??= createAppEndings({
    read: () => AsyncStorage.getItem(APP_ENDINGS_STORAGE_KEY),
    write: (text) => AsyncStorage.setItem(APP_ENDINGS_STORAGE_KEY, text),
    previous: previousEnding,
  })
  return shared
}
