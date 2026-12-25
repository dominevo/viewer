/**
 * Which of the values people chose for their own rows the devices offer now (planning#1543). The hub draws a key it no
 * longer has as if nothing was chosen, and the tile does not say so, so the rows with a chosen value ask. A list with no
 * chosen value asks nothing.
 */
import { useMemo } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { TileChoiceOptions } from '@dominevo/types/client'

import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { ownOptionsQuery } from '../device-tile-choice/own-options-query.js'
import { heroLocale } from '../hero/hero-view.js'
import { useLevelClient } from './level-client.js'
import type { OwnChoices } from './stand-in.js'

/** Device ids whose chosen value the hub said it does not offer. */
export type NotOffered = ReadonlySet<number>

const isDropped = (query: UseQueryResult<TileChoiceOptions | null>, key: string | undefined): boolean =>
  query.data === undefined
    ? // Not known yet, or not readable just now: the choice stands. A hub without the method applies none.
      query.isError && isMissingProcedureError(query.error)
    : query.data === null || !query.data.values.some((value) => value.key === key)

export function useNotOffered(ids: readonly number[], own: OwnChoices, refreshMs: number): NotOffered {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const asked = useMemo(() => ids.filter((id) => own.get(id)?.primaryValue !== undefined), [ids, own])
  const dropped = useQueries({
    queries: asked.map((id) => ({
      ...ownOptionsQuery(client, locale, id),
      enabled: connected,
      staleTime: refreshMs,
      refetchInterval: refreshMs,
    })),
    combine: (queries) => queries.flatMap((query, i) => (isDropped(query, own.get(asked[i] ?? -1)?.primaryValue) ? [asked[i] ?? -1] : [])).join(','),
  })
  return useMemo(() => new Set(dropped === '' ? [] : dropped.split(',').map(Number)), [dropped])
}
