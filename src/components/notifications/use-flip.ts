/**
 * use-flip — one switch that ends on what the hub HOLDS: while the call is in flight it shows what was
 * asked and cannot be flipped again; when it settles it goes back to the stored state, which the
 * mutation has already read again, and a failure is handed over to be said.
 */
import { useState } from 'react'

import { ncCommandErrorKey } from '../../data/nc-errors.js'
import { commandErrorText } from '../../lib/command-error-text.js'

export interface Flip {
  /** The state asked for, while its call is in flight. */
  readonly asked: boolean | undefined
  readonly flip: (next: boolean, send: (next: boolean) => Promise<unknown>) => void
}

export function useFlip(on: { readonly start: () => void; readonly failure: (error: unknown, asked: boolean) => void }): Flip {
  const [asked, setAsked] = useState<boolean | undefined>(undefined)
  const flip: Flip['flip'] = (next, send) => {
    on.start()
    setAsked(next)
    send(next).then(
      () => setAsked(undefined),
      (error: unknown) => {
        setAsked(undefined)
        on.failure(error, next)
      },
    )
  }
  return { asked, flip }
}

export type FlipFailureKey = 'v2.nc.rules.enableFailed' | 'v2.nc.rules.snoozeFailed'

/** Why a flip did not go through. With no answer the sentence stands alone: "could not be switched" is not known. */
export function flipFailureText(t: (key: string, params?: Readonly<Record<string, string>>) => string, error: unknown, failedKey: FlipFailureKey, asked: boolean): string {
  const key = ncCommandErrorKey(error)
  const reason = key !== undefined ? t(key) : error instanceof Error ? error.message : String(error)
  const state = t(asked ? 'v2.nc.rules.enableStateOn' : 'v2.nc.rules.enableStateOff')
  return commandErrorText(t, error, t(failedKey, { state, error: reason }))
}
