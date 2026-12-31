/**
 * Calls stop for a hub nobody is signed in on (planning#1756): the call token is taken back from the relay, and the
 * phone owes that until the relay answers. Until somebody signs in again the phone itself does not ring for that hub,
 * whatever still reaches it. Signing in wins over a debt, and no revoke lands before the send it would otherwise undo.
 */
import { z } from 'zod'

export const CALL_DEBTS_STORAGE_KEY = 'dominevo.v2.call-token-debts'
export const CALL_WITHDRAWN_STORAGE_KEY = 'dominevo.v2.call-token-withdrawn'
const MAX_DEBTS = 16
/** The pause after a relay that answered and did not take it: 1 minute, doubling, at most an hour. */
const FIRST_PAUSE_MS = 60_000
const LONGEST_PAUSE_MS = 60 * FIRST_PAUSE_MS
/** A relay asking for less traffic counts as this many failures. */
const TOO_MANY_REQUESTS_WEIGHT = 3

/** What it takes to reach the relay device of one hub's registration. No secret. */
export interface RelayCallRef {
  readonly relayBaseUrl: string
  readonly relayDeviceId: string
  readonly appAttestKeyId: string
}

export interface CallDebt extends RelayCallRef {
  readonly hubKey: string
  readonly tries?: number
  readonly notBefore?: number
}

export interface CallWithdrawalDeps {
  readonly storage: {
    getItem(key: string): Promise<string | null>
    setItem(key: string, value: string): Promise<void>
    removeItem(key: string): Promise<void>
  }
  /** Somebody is signed in, and is not on the way out. */
  readonly isSignedIn: (hubKey: string) => Promise<boolean>
  /** A sign-out is under way and the session is still stored. */
  readonly isLeaving: (hubKey: string) => Promise<boolean>
  /** Takes the call token back at the relay; the HTTP status, or null when the relay cannot be asked. */
  readonly revoke: (debt: CallDebt) => Promise<number | null>
  /** The key slot native opens this hub's pushes with; null: the slot of an earlier build. */
  readonly slotOf: (hubKey: string) => Promise<string | null>
  /** Native's own record of which slot may ring; the call push handler reads it before any JavaScript. */
  readonly setRingAllowed: (slot: string | null, allowed: boolean) => Promise<void>
  /** Every saved hub. */
  readonly savedHubKeys: () => Promise<readonly string[]>
  /** Whether pushes of this hub may open with the one slot of an earlier build; true when it cannot be told. */
  readonly mayUseOldSlot: (hubKey: string) => Promise<boolean>
  readonly onWarn: (message: string, detail: unknown) => void
  /** Epoch ms; tests pin it. */
  readonly now?: () => number
}

export interface CallWithdrawal {
  /** Nobody is signed in on this hub: what is owed is stored before this returns, and sent in the background. */
  withdraw(hubKey: string, ref: RelayCallRef | null): Promise<void>
  /** The token was taken back since the last send: send it again, whatever the registration says it holds. */
  owesResend(hubKey: string): Promise<boolean>
  /** One send of the call token. A token goes only while somebody is signed in; null: not sent. */
  send<T extends { readonly ok: boolean }>(hubKey: string, voipToken: string | null, run: () => Promise<T>): Promise<T | null>
  /** Somebody signed in on this hub: it rings from now, whatever the next registration pass does. */
  signedIn(hubKey: string): Promise<void>
  /** Pays what is owed and due; a hub somebody is signed in on again rings again, and its debt is dropped. */
  settle(): Promise<void>
}

const DebtsSchema = z.array(
  z.object({
    hubKey: z.string().min(1),
    relayBaseUrl: z.string().startsWith('https://'),
    relayDeviceId: z.string().min(1),
    appAttestKeyId: z.string().min(1),
    /** Failed tries the relay answered, and until when the next one waits (epoch ms). */
    tries: z.number().optional(),
    notBefore: z.number().optional(),
  }),
)
/**
 * Per hub: a number that moves with every withdrawal, the slot silenced with it, and `paid` once the relay took the
 * token back: nothing more is owed for it until somebody signs in again.
 */
const WithdrawnSchema = z.record(z.string(), z.object({ seq: z.number(), slot: z.string().nullable(), paid: z.boolean().optional() }))

/** One after another, per key. */
function createQueue(): <T>(key: string, step: () => Promise<T>) => Promise<T> {
  const tails = new Map<string, Promise<unknown>>()
  return (key, step) => {
    const next = (tails.get(key) ?? Promise.resolve()).then(step, step)
    tails.set(key, next.then(() => undefined, () => undefined))
    return next
  }
}

const isPaid = (status: number | null): boolean =>
  status !== null && ((status >= 200 && status < 300) || status === 404 || status === 410)

export function createCallWithdrawal(deps: CallWithdrawalDeps): CallWithdrawal {
  const perHub = createQueue()
  const perStore = createQueue()

  async function read<T>(key: string, schema: z.ZodType<T>, empty: T): Promise<T> {
    const raw = await deps.storage.getItem(key)
    if (raw === null) return empty
    try {
      return schema.parse(JSON.parse(raw))
    } catch (error: unknown) {
      deps.onWarn('stored call withdrawals could not be read', error)
      return empty
    }
  }

  const readDebts = (): Promise<CallDebt[]> => read(CALL_DEBTS_STORAGE_KEY, DebtsSchema, [])
  const readWithdrawn = (): Promise<z.infer<typeof WithdrawnSchema>> => read(CALL_WITHDRAWN_STORAGE_KEY, WithdrawnSchema, {})

  async function writeDebts(debts: readonly CallDebt[]): Promise<void> {
    if (debts.length === 0) await deps.storage.removeItem(CALL_DEBTS_STORAGE_KEY)
    else await deps.storage.setItem(CALL_DEBTS_STORAGE_KEY, JSON.stringify(debts))
  }

  const writeWithdrawn = (marks: z.infer<typeof WithdrawnSchema>): Promise<void> =>
    deps.storage.setItem(CALL_WITHDRAWN_STORAGE_KEY, JSON.stringify(marks))

  const dropDebt = (hubKey: string): Promise<void> =>
    perStore('store', async () => writeDebts((await readDebts()).filter((debt) => debt.hubKey !== hubKey)))

  const markOf = async (hubKey: string): Promise<number | undefined> => (await readWithdrawn())[hubKey]?.seq

  /** Never throws: a sign-out and a send go on when native cannot be told. */
  async function setRinging(slot: string | null, allowed: boolean): Promise<boolean> {
    try {
      await deps.setRingAllowed(slot, allowed)
      return true
    } catch (error: unknown) {
      deps.onWarn(allowed ? 'calls could not be allowed again' : 'calls could not be silenced', error)
      return false
    }
  }

  /**
   * Somebody is signed in: the hub rings again. In the store's queue, where a sign-out cannot come between the look and
   * the lift. False: nobody is, or native could not be told.
   */
  const allow = (hubKey: string): Promise<boolean> =>
    perStore('store', async () => {
      if (!(await deps.isSignedIn(hubKey))) return false
      const marks = await readWithdrawn()
      const mark = marks[hubKey]
      if (mark === undefined) return true
      // The next send puts a token at the relay again: the next withdrawal has to take it back.
      if (mark.paid === true) await writeWithdrawn({ ...marks, [hubKey]: { seq: mark.seq, slot: mark.slot } })
      return setRinging(mark.slot, true)
    })

  const markPaid = (hubKey: string): Promise<void> =>
    perStore('store', async () => {
      const marks = await readWithdrawn()
      const mark = marks[hubKey]
      if (mark !== undefined) await writeWithdrawn({ ...marks, [hubKey]: { ...mark, paid: true } })
    })

  /** Whether a signed-in hub other than `hubKey` may be opened by the one slot of an earlier build. */
  async function oldSlotShared(hubKey: string): Promise<boolean> {
    for (const other of await deps.savedHubKeys()) {
      if (other !== hubKey && (await deps.isSignedIn(other)) && (await deps.mayUseOldSlot(other))) return true
    }
    return false
  }

  /** The one slot of an earlier build opens a signed-in hub's pushes too: silenced for another, it is lifted here. */
  const liftOldSlot = (hubKey: string): Promise<void> =>
    perStore('store', async () => {
      if ((await deps.isSignedIn(hubKey)) && (await deps.mayUseOldSlot(hubKey))) await setRinging(null, true)
    })

  const now = (): number => (deps.now ?? Date.now)()

  /** A clock moved back must not hold a debt for longer than the longest pause. */
  const isWaiting = (debt: CallDebt): boolean => {
    const left = (debt.notBefore ?? 0) - now()
    return left > 0 && left <= LONGEST_PAUSE_MS
  }

  const postpone = (hubKey: string, status: number): Promise<void> =>
    perStore('store', async () => {
      await writeDebts(
        (await readDebts()).map((debt) => {
          if (debt.hubKey !== hubKey) return debt
          const tries = (debt.tries ?? 0) + (status === 429 ? TOO_MANY_REQUESTS_WEIGHT : 1)
          return { ...debt, tries, notBefore: now() + Math.min(FIRST_PAUSE_MS * 2 ** (tries - 1), LONGEST_PAUSE_MS) }
        }),
      )
    })

  function pay(hubKey: string): Promise<void> {
    return perHub(hubKey, async () => {
      const debt = (await readDebts()).find((entry) => entry.hubKey === hubKey)
      if (debt === undefined) return
      // A sign-out that has not ended yet may still fail: the relay is asked once it has.
      if (await deps.isLeaving(hubKey)) return
      if (await deps.isSignedIn(hubKey)) {
        await allow(hubKey)
        return dropDebt(hubKey)
      }
      if (isWaiting(debt)) return
      const status = await deps.revoke(debt)
      if (isPaid(status)) {
        await markPaid(hubKey)
        return dropDebt(hubKey)
      }
      deps.onWarn('call token not taken back yet', status ?? 'relay not reached')
      // A relay that was never reached carried no load: the next start, return or network asks again.
      if (status !== null) await postpone(hubKey, status)
    })
  }

  const payLogged = (hubKey: string): Promise<void> =>
    pay(hubKey).catch((error: unknown) => deps.onWarn('call token not taken back yet', error))

  return {
    async withdraw(hubKey, ref) {
      const slot = await deps.slotOf(hubKey)
      const owed = await perStore('store', async () => {
        if (await deps.isSignedIn(hubKey)) return false
        const marks = await readWithdrawn()
        const held = marks[hubKey]
        const paid = held?.paid === true
        await writeWithdrawn({ ...marks, [hubKey]: { seq: (held?.seq ?? 0) + 1, slot, ...(paid ? { paid } : {}) } })
        if (ref !== null && !paid) {
          const debts = await readDebts()
          const { tries, notBefore } = debts.find((debt) => debt.hubKey === hubKey) ?? {}
          const others = debts.filter((debt) => debt.hubKey !== hubKey)
          // What was already owed keeps its pause: asking again is no reason to ask sooner.
          await writeDebts([...others, { hubKey, ...ref, tries, notBefore }].slice(-MAX_DEBTS))
        }
        // The old slot opens the pushes of every hub that still uses it: ringing is preferred to silencing one of them.
        await setRinging(slot, slot === null && (await oldSlotShared(hubKey)))
        return true
      })
      if (owed) void payLogged(hubKey)
    },

    async signedIn(hubKey) {
      if (!(await allow(hubKey))) return
      await dropDebt(hubKey)
      await liftOldSlot(hubKey)
    },

    owesResend: async (hubKey) => (await markOf(hubKey)) !== undefined,

    send: (hubKey, voipToken, run) =>
      perHub(hubKey, async () => {
        if (voipToken !== null && !(await deps.isSignedIn(hubKey))) return null
        const before = await markOf(hubKey)
        // Before the send: a relay that cannot be told may still hold the token, and the person is back.
        const lifted = await allow(hubKey)
        // An app killed between storing the session and `signedIn` comes here first.
        await liftOldSlot(hubKey)
        const result = await run()
        if (!lifted || !result.ok || !(await deps.isSignedIn(hubKey))) return result
        await perStore('store', async () => {
          const { [hubKey]: now, ...others } = await readWithdrawn()
          if (now === undefined || now.seq !== before) return
          await writeWithdrawn(others)
        })
        await dropDebt(hubKey)
        return result
      }),

    async settle() {
      await Promise.all(Object.keys(await readWithdrawn()).map((hubKey) => allow(hubKey)))
      await Promise.all((await readDebts()).map((debt) => payLogged(debt.hubKey)))
    },
  }
}
