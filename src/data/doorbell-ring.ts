/**
 * doorbell-ring — what a doorbell press does on each phone of the signed-in person (`doorbellCall.getMine` /
 * `setMine`): the reading of the hub's answer and what each choice may be. Pure, no I/O.
 *
 * An unknown `canBeCalled` is not "cannot": only an answered `false` makes a call choice inert.
 */
import { z } from 'zod'

export const RING_CHOICES = ['off', 'notification', 'call', 'both'] as const
export type RingChoice = (typeof RING_CHOICES)[number]

const PhoneSchema = z.object({
  deviceId: z.number().int(),
  label: z.string(),
  canBeCalled: z.boolean().optional(),
  callsOnly: z.boolean().optional(),
  mode: z.enum(RING_CHOICES),
  setByUser: z.enum(['own', 'person']),
})
const ListSchema = z.object({ supported: z.boolean(), phones: z.array(PhoneSchema) })
const RefusalSchema = z.object({ status: z.literal('refused'), reason: z.string() })

export type RingPhone = z.infer<typeof PhoneSchema>
export type RingList = z.infer<typeof ListSchema>
export type RingSetAnswer =
  | { readonly refused: false; readonly list: RingList }
  | { readonly refused: true; readonly reason: string }

export function parseRingList(raw: unknown): RingList | null {
  const read = ListSchema.safeParse(raw)
  return read.success ? read.data : null
}

export function parseRingSetAnswer(raw: unknown): RingSetAnswer | null {
  const refusal = RefusalSchema.safeParse(raw)
  if (refusal.success) return { refused: true, reason: refusal.data.reason }
  const list = parseRingList(raw)
  return list === null ? null : { refused: false, list }
}

const ChangeSchema = z.object({ phoneId: z.number(), label: z.string() })
const RefusedSchema = z.object({ refused: z.literal(true), reason: z.string() })

interface RingWriteRead {
  readonly phoneId: number
  readonly label: string
  readonly refusal: string | null
}

/** A change as the mutation cache holds it (untyped there): which phone, and the hub's refusal if it gave one. */
export function ringWriteOf(variables: unknown, answer: unknown): RingWriteRead | null {
  const change = ChangeSchema.safeParse(variables)
  if (!change.success) return null
  const refused = RefusedSchema.safeParse(answer)
  return { phoneId: change.data.phoneId, label: change.data.label, refusal: refused.success ? refused.data.reason : null }
}

export type RingBlock = 'cannot-be-called' | 'calls-only'

export interface RingOption {
  readonly choice: RingChoice
  readonly selected: boolean
  /** Why it cannot be taken; the one in force stays marked. */
  readonly blocked: RingBlock | null
  /** "Call and notification" on a calls-only phone: only the call arrives. */
  readonly callOnly: boolean
}

function blockOf(phone: RingPhone, choice: RingChoice): RingBlock | null {
  if (choice === 'notification') return phone.callsOnly === true ? 'calls-only' : null
  if (choice === 'off') return null
  return phone.canBeCalled === false ? 'cannot-be-called' : null
}

export function ringOptions(phone: RingPhone): readonly RingOption[] {
  return RING_CHOICES.map((choice) => ({
    choice,
    selected: phone.mode === choice,
    blocked: blockOf(phone, choice),
    callOnly: choice === 'both' && phone.callsOnly === true,
  }))
}

/** What the choice in force does not do on this phone; `null` when it does what it says. */
export function ringShortfall(phone: RingPhone): RingBlock | 'no-notification' | null {
  const block = blockOf(phone, phone.mode)
  if (block !== null) return block
  return phone.mode === 'both' && phone.callsOnly === true ? 'no-notification' : null
}

const REFUSAL_KEYS: Readonly<Record<string, string>> = {
  'not-yours': 'v2.doorbellRing.refused.notYours',
  'no-doorbell': 'v2.doorbellRing.refused.noDoorbell',
  'cannot-be-called': 'v2.doorbellRing.refused.cannotBeCalled',
  'list-full': 'v2.doorbellRing.refused.listFull',
}

export function ringRefusalKey(reason: string): string {
  return REFUSAL_KEYS[reason] ?? 'v2.doorbellRing.refused.generic'
}
