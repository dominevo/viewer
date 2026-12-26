/** Asks the hub for today's minimum and maximum of a gauge's own value: whether it can answer them, and what they are. */
import { useQuery } from '@tanstack/react-query'

import { capQuery } from '../../data/cap-query.js'
import { useLevelClient } from '../../device-levels/level-client.js'
import { TODAY_UNKNOWN, todayAnswerOf, type TodayAnswer } from './today-ends.js'
import { pickedOf, type DraftBinding } from './widget-draft.js'

/** The hub keeps a day's extremes for minutes: asking more often gives the same answer. */
const TODAY_STALE_MS = 60_000

/** `binding` undefined: nothing to ask. A failed read is `unknown`, so nothing is offered on a guess. */
export function useTodayExtremes(binding: DraftBinding | undefined): TodayAnswer {
  const { client, connected } = useLevelClient()
  const query = useQuery<TodayAnswer>({
    queryKey: ['v2', 'widgets', 'today', binding?.deviceId, binding?.cap, binding?.path],
    enabled: connected && client !== null && binding !== undefined,
    staleTime: TODAY_STALE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null || binding === undefined) return TODAY_UNKNOWN
      const item = { ...pickedOf(binding), today: true }
      const answer = await capQuery(client, 'deviceTiles', 'readValues', { items: [item] }, { rethrow: true })
      return todayAnswerOf(answer?.items[0])
    },
  })
  return query.data ?? TODAY_UNKNOWN
}
