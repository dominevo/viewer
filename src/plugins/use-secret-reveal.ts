/**
 * The eye of one secret field (D789): it asks `keychainAdmin.reveal` on the press, for an administrator only, and holds
 * the answer in this component's state. No query or mutation cache sees it, nothing logs it, and it is forgotten when
 * the field stops being looked at: another page, a closed sheet, the app out of the front, another session or hub,
 * another reference. An answer that comes after any of those is thrown away. That holds for the revealed value while it
 * is left alone: once a person edits it, what is in the box is what they typed, and a draft like any other.
 *
 * The stored view says which value it is by its reference only, so a value replaced under the same reference is not
 * noticed here. The form reads its view again after a Save and shuts every eye then.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { useSheetOpen } from '../components/ui/sheet-open.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, isCapClient } from '../data/cap-query.js'
import { useIsAdmin } from '../data/use-me.js'
import { isForbiddenError } from '../auth/forbidden.js'
import { log } from '../lib/logger.js'
import { useKitSessionKey } from './kit-session-key.js'
import { usePageSeen } from './kit-on-screen.js'

export type SecretRefusal = 'forbidden' | 'failed'

export interface SecretReveal {
  /** An administrator, and a stored value with a reference: the eye is drawn. */
  readonly available: boolean
  /** The eye is open: what the field holds is drawn in clear. */
  readonly shown: boolean
  /** The stored value, while it was asked for and the eye is open. */
  readonly value: string | null
  readonly busy: boolean
  readonly refused: SecretRefusal | null
  /** The eye's press. `ownText`: the field holds text the person typed, which the eye only unmasks. */
  readonly press: (ownText: boolean) => void
  /** The person typed: an answer still on its way no longer concerns the field. */
  readonly typed: () => void
}

interface Held {
  readonly key: string | null
  readonly shown: boolean
  readonly value: string | null
  readonly busy: boolean
  readonly refused: SecretRefusal | null
}

const SHUT: Held = { key: null, shown: false, value: null, busy: false, refused: null }

/** `ref`: what the stored value is asked for by, `null` when there is nothing that can be asked for. */
export function useSecretReveal(ref: string | null): SecretReveal {
  const { controller } = useConnection()
  const isAdmin = useIsAdmin()
  const session = useKitSessionKey()
  const pageSeen = usePageSeen()
  const sheetOpen = useSheetOpen()
  const key = ref === null ? null : `${session}|${ref}`
  const available = isAdmin && key !== null
  const looked = pageSeen && sheetOpen
  const [held, setHeld] = useState<Held>(SHUT)
  /** Bumped by everything that makes an answer on its way worthless. */
  const turn = useRef(0)
  /** The key a field looked at right now would show; `null` while nothing may be shown. */
  const now = available && looked ? key : null
  // Nothing is kept for a key that is not the one looked at, so it cannot come back with it.
  if (held.key !== null && held.key !== now) setHeld(SHUT)
  useLayoutEffect(() => {
    turn.current += 1
  }, [now])

  const shut = useCallback(() => {
    turn.current += 1
    setHeld(SHUT)
  }, [])
  useEffect(() => {
    const states = AppState.addEventListener('change', (state) => {
      if (state !== 'active') shut()
    })
    return () => {
      states.remove()
      turn.current += 1
    }
  }, [shut])

  // Read at render, so a field that stopped being looked at is masked in the same frame.
  const mine = now !== null && held.key === now ? held : SHUT

  const ask = async (asked: string, ref: string): Promise<void> => {
    turn.current += 1
    const mineTurn = turn.current
    const still = (): boolean => turn.current === mineTurn
    setHeld({ ...SHUT, key: asked, busy: true })
    try {
      const client = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      const answer = await capMutateOrThrow(client, 'keychainAdmin', 'reveal', { ref })
      if (still()) setHeld({ ...SHUT, key: asked, shown: true, value: answer.value })
    } catch (error) {
      const refused: SecretRefusal = isForbiddenError(error) ? 'forbidden' : 'failed'
      // The kind only: an error's text is the hub's, and nothing of a secret goes to a log.
      log.warn('plugin:settings-form', 'secret not shown', { refused })
      if (still()) setHeld({ ...SHUT, key: asked, refused })
    }
  }

  return {
    available,
    shown: mine.shown,
    value: mine.value,
    busy: mine.busy,
    refused: mine.refused,
    press: (ownText) => {
      if (!available || key === null || ref === null) return
      if (mine.shown) return shut()
      if (ownText) return setHeld({ ...SHUT, key, shown: true })
      if (!mine.busy) void ask(key, ref)
    },
    typed: () => {
      if (!mine.busy && mine.refused === null) return
      turn.current += 1
      setHeld(SHUT)
    },
  }
}
