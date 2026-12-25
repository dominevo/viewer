/**
 * A command whose outcome is not known tells the person to check, so what they check must be the hub's: the `onError`
 * of a mutation that reads its view again only then. A command that was not sent, or was refused, changed nothing.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'

import { isCommandOutcomeUnknown } from '../lib/command-error-text.js'

export function rereadWhenUnknown(queryClient: QueryClient, ...queryKeys: readonly QueryKey[]): (error: Error) => void {
  return (error) => {
    if (!isCommandOutcomeUnknown(error)) return
    for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey })
  }
}
