/**
 * use-my-device-stop — whether this person stopped one camera's notifications for themselves, and the
 * switch that does it. One hook for the two places that show it (the camera's Alerts page and the
 * round button of the camera controls), so they can never disagree.
 */
import { useCallback, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'

import { useConnection } from '../connection/ConnectionProvider.js'
import { readMyDeviceStops, writeMyDeviceStop, type MyDeviceStops } from './my-device-stops.js'
import { ncNotConnectedError } from './nc-errors.js'

const MY_STOPS_KEY = ['v2', 'nc', 'my-device-stops'] as const

/** What the screen may say of one camera. A read that failed is neither on nor off. */
export type MyDeviceStopState =
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'known'; readonly stopped: boolean; readonly mutedForAll: boolean }

export function useMyDeviceStops(enabled = true): UseQueryResult<MyDeviceStops> {
  const { controller, state } = useConnection()
  const query = useQuery<MyDeviceStops>({
    queryKey: MY_STOPS_KEY,
    enabled: enabled && state === 'connected',
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return readMyDeviceStops(system.trpcClient)
    },
  })
  // Another phone of the same person, or an administrator, may have changed it meanwhile.
  const { refetch } = query
  const seen = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (seen.current && enabled) void refetch()
      seen.current = true
    }, [refetch, enabled]),
  )
  return query
}

export function myDeviceStopState(query: Pick<UseQueryResult<MyDeviceStops>, 'data' | 'isError'>, deviceId: number): MyDeviceStopState {
  if (query.isError) return { kind: 'failed' }
  if (query.data === undefined) return { kind: 'pending' }
  if (!query.data.supported) return { kind: 'unsupported' }
  return { kind: 'known', stopped: query.data.stopped.has(deviceId), mutedForAll: query.data.mutedForAll.has(deviceId) }
}

export interface MyDeviceStopSwitch {
  readonly state: MyDeviceStopState
  /** What was asked and not answered yet. */
  readonly asked: boolean | undefined
  /** Why the last write did not go through. */
  readonly error: Error | null
  readonly setStopped: (stopped: boolean) => void
  readonly retry: () => void
}

export function useMyDeviceStopSwitch(deviceId: number, enabled = true): MyDeviceStopSwitch {
  const { controller } = useConnection()
  const queryClient = useQueryClient()
  const query = useMyDeviceStops(enabled)
  const [asked, setAsked] = useState<boolean | undefined>(undefined)
  const { mutate, error } = useMutation<void, Error, boolean>({
    mutationFn: async (stopped) => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      await writeMyDeviceStop(system.trpcClient, { deviceId, stopped })
    },
    // Read again whatever the answer: the switch ends on what the hub holds, never on what was asked.
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: MY_STOPS_KEY })
      setAsked(undefined)
    },
  })
  const setStopped = (stopped: boolean): void => {
    setAsked(stopped)
    mutate(stopped)
  }
  return { state: myDeviceStopState(query, deviceId), asked, error, setStopped, retry: () => void query.refetch() }
}
