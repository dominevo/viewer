/**
 * use-unit-preference — the units this person reads values in, from their own account preferences on the hub (the row the
 * admin site writes). The hub cannot apply them itself: it does not know who a hero model is for. Until the row has
 * answered, and when it cannot be read, a value reads in the hub's default units.
 */
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { RECONCILE_MS } from '../data/reconcile.js'
import type { PreferencesClient } from './hub-account-port.js'

const NAMESPACE = 'admin.units'

const UnitPreferenceSchema = z.object({ system: z.enum(['metric', 'imperial']), temperature: z.enum(['celsius', 'fahrenheit']) })
export type UnitPreference = Readonly<z.infer<typeof UnitPreferenceSchema>>

export const DEFAULT_UNITS: UnitPreference = { system: 'metric', temperature: 'celsius' }

const AnswerSchema = z.object({ rows: z.array(z.object({ namespace: z.string(), value: z.unknown() })) })

export function readUnitPreference(answer: unknown): UnitPreference {
  const parsed = AnswerSchema.safeParse(answer)
  const row = parsed.success ? parsed.data.rows.find((r) => r.namespace === NAMESPACE) : undefined
  const units = UnitPreferenceSchema.safeParse(row?.value)
  return units.success ? units.data : DEFAULT_UNITS
}

export function unitPreferenceKey(serverUrl: string | null, session: string | null): readonly unknown[] {
  return ['v2', 'account', 'units', serverUrl, session]
}

/** Asked only by a page that has a value with a unit to choose. */
export function useUnitPreference(wanted: boolean): UnitPreference {
  const { controller, state } = useConnection()
  const { server, sessionToken } = useServer()
  const query = useQuery<UnitPreference>({
    queryKey: unitPreferenceKey(server?.serverUrl ?? null, sessionToken),
    enabled: wanted && state === 'connected',
    staleTime: RECONCILE_MS,
    queryFn: async () => {
      // Documented type boundary: see `PreferencesClient`.
      const client = controller.getSystem()?.trpcClient as unknown as PreferencesClient | undefined
      if (client === undefined) throw new Error('not connected')
      return readUnitPreference(await client.preferences.get.query({ namespaces: [NAMESPACE] }))
    },
  })
  return query.data ?? DEFAULT_UNITS
}
