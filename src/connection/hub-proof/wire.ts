/**
 * The proof of a hub as it travels (planning#1711). The hub's side declares the same in `@dominevo/types`; this copy
 * goes when the installed version has it.
 */
import { z } from 'zod'

export const HUB_PROOF_PATH = '/api/hub-proof'

const TEXT_VERSION = 'dominevo-hub-proof-v1'

/** How the caller reached the hub, as the hub saw it. */
export const HubProofViaSchema = z.enum(['lan', 'vpn', 'proxy', 'other'])
export type HubProofVia = z.infer<typeof HubProofViaSchema>

export const HubProofSchema = z.object({
  v: z.literal(1),
  keyId: z.string().regex(/^[0-9a-f]{16}$/),
  alg: z.literal('ES256'),
  /** Milliseconds since 1970 on the hub's clock. */
  ts: z.number().int().positive(),
  via: HubProofViaSchema,
  /** 64 bytes, `r || s`. */
  sig: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
})

/** Why a hub gives no proof. */
export const HubProofRefusalWordSchema = z.enum([
  'bad-request',
  'not-my-address',
  'wrong-way-in',
  'rate-limited',
  'not-ready',
  'identity-unavailable',
])
export type HubProofRefusalWord = z.infer<typeof HubProofRefusalWordSchema>

export const HubProofRefusalSchema = z.object({ v: z.literal(1), error: HubProofRefusalWordSchema })

export interface HubProofTextInput {
  readonly origin: string
  readonly nonce: string
  readonly keyId: string
  readonly ts: number
  readonly via: HubProofVia
}

/** The text a hub signs: six lines, no line feed at the end. */
export function hubProofText({ origin, nonce, keyId, ts, via }: HubProofTextInput): string {
  return [TEXT_VERSION, origin, nonce, keyId, String(ts), via].join('\n')
}
