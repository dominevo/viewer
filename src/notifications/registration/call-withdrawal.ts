/**
 * Calls stop for a hub nobody is signed in on (planning#1756): the call token is taken back from the relay, and the
 * phone owes that until the relay answers. Signing in wins over a debt, and no revoke lands before the send it would
 * otherwise undo.
 */
import { z } from 'zod'

export const CALL_DEBTS_STORAGE_KEY = 'dominevo.v2.call-token-debts'
export const CALL_WITHDRAWN_STORAGE_KEY = 'dominevo.v2.call-token-withdrawn'
const MAX_DEBTS = 16

/** What it takes to reach the relay device of one hub's registration. No secret. */
export interface RelayCallRef {
  readonly relayBaseUrl: string
  readonly relayDeviceId: string
  readonly appAttestKeyId: string
}

export interface CallDebt extends RelayCallRef {
  readonly hubKey: string
}

export interface CallWithdrawalDeps {
  readonly storage: {
    getItem(key: string): Promise<string | null>
    setItem(key: string, value: string): Promise<void>
    removeItem(key: string): Promise<void>
  }
  readonly isSignedIn: (hubKey: string) => Promise<boolean>
  /** Takes the call token back at the relay; the HTTP status, or null when the relay cannot be asked. */
  readonly revoke: (debt: CallDebt) => Promise<number | null>
  readonly onWarn: (message: string, detail: unknown) => void
}

export interface CallWithdrawal {
  /** Nobody is signed in on this hub: what is owed is stored before this returns, and sent in the background. */
  withdraw(hubKey: string, ref: RelayCallRef | null): Promise<void>
  /** The token was taken back since the last send: send it again, whatever the registration says it holds. */
  owesResend(hubKey: string): Promise<boolean>
  /** One send of the call token. A token goes only while somebody is signed in; null: not sent. */
  send<T extends { readonly ok: boolean }>(hubKey: string, voipToken: string | null, run: () => Promise<T>): Promise<T | null>
  /** Pays what is owed; a debt of a hub somebody is signed in on again is dropped. */
  settle(): Promise<void>
}

const DebtsSchema = z.array(
  z.object({
    hubKey: z.string().min(1),
    relayBaseUrl: z.string().startsWith('https://'),
    relayDeviceId: z.string().min(1),
    appAttestKeyId: z.string().min(1),
  }),
)
/** Per hub, a number that moves with every withdrawal. */
const WithdrawnSchema = z.record(z.string(), z.number())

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
  const readWithdrawn = (): Promise<Record<string, number>> => read(CALL_WITHDRAWN_STORAGE_KEY, WithdrawnSchema, {})

  async function writeDebts(debts: readonly CallDebt[]): Promise<void> {
    if (debts.length === 0) await deps.storage.removeItem(CALL_DEBTS_STORAGE_KEY)
    else await deps.storage.setItem(CALL_DEBTS_STORAGE_KEY, JSON.stringify(debts))
  }

  const dropDebt = (hubKey: string): Promise<void> =>
    perStore('store', async () => writeDebts((await readDebts()).filter((debt) => debt.hubKey !== hubKey)))

  const markOf = async (hubKey: string): Promise<number | undefined> => (await readWithdrawn())[hubKey]

  function pay(hubKey: string): Promise<void> {
    return perHub(hubKey, async () => {
      const debt = (await readDebts()).find((entry) => entry.hubKey === hubKey)
      if (debt === undefined) return
      if (await deps.isSignedIn(hubKey)) return dropDebt(hubKey)
      const status = await deps.revoke(debt)
      if (isPaid(status)) await dropDebt(hubKey)
      else deps.onWarn('call token not taken back yet', status ?? 'relay not reached')
    })
  }

  const payLogged = (hubKey: string): Promise<void> =>
    pay(hubKey).catch((error: unknown) => deps.onWarn('call token not taken back yet', error))

  return {
    async withdraw(hubKey, ref) {
      if (await deps.isSignedIn(hubKey)) return
      await perStore('store', async () => {
        const marks = await readWithdrawn()
        await deps.storage.setItem(CALL_WITHDRAWN_STORAGE_KEY, JSON.stringify({ ...marks, [hubKey]: (marks[hubKey] ?? 0) + 1 }))
        if (ref === null) return
        const others = (await readDebts()).filter((debt) => debt.hubKey !== hubKey)
        await writeDebts([...others, { hubKey, ...ref }].slice(-MAX_DEBTS))
      })
      void payLogged(hubKey)
    },

    owesResend: async (hubKey) => (await markOf(hubKey)) !== undefined,

    send: (hubKey, voipToken, run) =>
      perHub(hubKey, async () => {
        if (voipToken !== null && !(await deps.isSignedIn(hubKey))) return null
        const before = await markOf(hubKey)
        const result = await run()
        if (!result.ok || !(await deps.isSignedIn(hubKey))) return result
        await perStore('store', async () => {
          const { [hubKey]: now, ...others } = await readWithdrawn()
          if (now === undefined || now !== before) return
          await deps.storage.setItem(CALL_WITHDRAWN_STORAGE_KEY, JSON.stringify(others))
        })
        await dropDebt(hubKey)
        return result
      }),

    async settle() {
      await Promise.all((await readDebts()).map((debt) => payLogged(debt.hubKey)))
    },
  }
}
