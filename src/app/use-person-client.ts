/**
 * One query client per signed-in person (planning#1558).
 *
 * Emptying a shared client is not enough: a mutation's `onSuccess`, or any
 * `.then(() => client.setQueryData(…))` of the previous person, lands AFTER the
 * clear and would be served to the next one. So the next person gets a client
 * of his own, and whatever was still on its way lands in one nobody reads.
 *
 * `epoch` names the person and changes in the same commit as the client. What
 * holds a query observer must be keyed by it: an observer keeps the client it
 * was created with, whatever the provider serves afterwards.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { dropQueryAnswers } from '../connection/server-switch.js'
import { forgetPersonMemory } from './person-data.js'

interface PersonState {
  readonly epoch: number
  readonly client: QueryClient
}

export interface PersonClient extends PersonState {
  /** Another person, or nobody, from the next commit on. Call it beside the
   *  token change, so both land in one commit. */
  readonly startNext: () => void
}

export function usePersonClient(first: QueryClient, createClient: () => QueryClient): PersonClient {
  const [state, setState] = useState<PersonState>({ epoch: 0, client: first })
  const { epoch, client } = state

  const startNext = useCallback(() => {
    // Built outside the updater, which React may run twice.
    const next = createClient()
    setState((previous) => ({ epoch: previous.epoch + 1, client: next }))
  }, [createClient])

  // Before the first paint of the next person, and only once the previous
  // person's screens are gone: a mounted editor must not see its draft vanish.
  const rememberedEpoch = useRef(epoch)
  useLayoutEffect(() => {
    if (rememberedEpoch.current === epoch) return
    rememberedEpoch.current = epoch
    forgetPersonMemory()
  }, [epoch])

  // Cancelled, so a refused poll of the ended session signals nothing.
  const served = useRef(client)
  useEffect(() => {
    const previous = served.current
    if (previous === client) return
    served.current = client
    void dropQueryAnswers(previous)
  }, [client])

  return { epoch, client, startNext }
}
