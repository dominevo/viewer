/**
 * use-nc-alarm — TanStack Query hooks over the Notification Center's ALARM
 * bridge actions (`nc-alarm.ts`, D630).
 *
 * A sibling of `use-notification-center.ts` (like `use-nc-rule-test.ts`)
 * rather than more of it: that file is past the size this repo allows.
 *
 * Every action here is ADMIN-ONLY on the hub, so every read is asked only by a
 * CONFIRMED admin — a request the hub will refuse is not worth making, and a
 * refused read must never be taken for "no panel" by anyone but the control,
 * which falls back to the device cap for exactly that case (an older hub
 * refuses `nc.getAlarmStatus` by name).
 *
 * Every write invalidates the status in `onSettled`, not `onSuccess`: a REFUSED
 * arm is a success on the wire and still changes what the panel reports
 * (its openings were just read), and a failed one may have moved it anyway.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import type { SystemController } from '../connection/system-controller.js'
import {
  NC_ALARM_SLOW_POLL_MS,
  ncAlarmPanelFrom,
  ncAlarmStatusIntervalMs,
  ncAlarmStatusShouldRetry,
  type AlarmArmMode,
  type NcAlarmArmOutcome,
  type NcAlarmConfig,
  type NcAlarmLive,
  type NcAlarmPanelSource,
  type NcAlarmSettingsPatch,
  type NcAlarmStatus,
  type NcPanelLookup,
} from './nc-alarm.js'
import { RECONCILE_MS } from './reconcile.js'
import { ncNotConnectedError } from './nc-errors.js'
import { useAdminVerdict } from './use-me.js'
import { ncClientForTrpc } from './use-notification-center.js'

export const ALARM_STATUS_KEY = ['v2', 'nc', 'alarm-status'] as const
export const ALARM_CONFIG_KEY = ['v2', 'nc', 'alarm-config'] as const

/** A status query's state, as the pure lookup reads it (the failure reason counts while retrying). */
function sourceOf(query: Query<NcAlarmStatus, Error>): NcAlarmPanelSource {
  return { data: query.state.data, error: query.state.error ?? query.state.fetchFailureReason }
}

/**
 * `nc.getAlarmStatus` — asked only by a confirmed admin, for the alarm row of
 * `deviceId`.
 *
 * Only the NC panel's own row polls it (`ncAlarmStatusIntervalMs`); any other
 * alarm row reads it once for the panel id. A refusal BY NAME (older hub, no
 * panel) is final; any other failure is retried with react-query's backoff,
 * and keeps being asked while it stays unknown.
 */
export function useNcAlarmStatus(deviceId: number): UseQueryResult<NcAlarmStatus> {
  const { controller, state } = useConnection()
  const verdict = useAdminVerdict()
  return useQuery<NcAlarmStatus>({
    queryKey: ALARM_STATUS_KEY,
    enabled: state === 'connected' && verdict === 'admin',
    // Paired with the interval (reconcile.ts); a row that does not poll holds
    // its answer for the reconcile window rather than re-asking on remount.
    staleTime: (query) => ncAlarmStatusIntervalMs(deviceId, sourceOf(query)) || RECONCILE_MS,
    refetchInterval: (query) => ncAlarmStatusIntervalMs(deviceId, sourceOf(query)),
    retry: ncAlarmStatusShouldRetry,
    queryFn: async (): Promise<NcAlarmStatus> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return ncClientForTrpc(system.trpcClient).getAlarmStatus()
    },
  })
}

/** What the alarm row of `deviceId` knows about the NC panel. */
export interface NcAlarmRowView {
  readonly lookup: NcPanelLookup
  /** The NC panel's live view — only when this row IS that panel. */
  readonly live: NcAlarmLive | null
  /** When that view was fetched (`dataUpdatedAt`); null without one. */
  readonly liveAt: number | null
}

export function useNcAlarmRow(deviceId: number): NcAlarmRowView {
  const { data, error, failureReason, dataUpdatedAt } = useNcAlarmStatus(deviceId)
  const lookup = ncAlarmPanelFrom({ data, error: error ?? failureReason })
  const isPanel = lookup.kind === 'known' && lookup.panelId === deviceId
  const live = isPanel ? (data?.live ?? null) : null
  return { lookup, live, liveAt: live !== null ? dataUpdatedAt : null }
}

/** One `nc.getAlarmConfig` read over the controller's live system. */
function readAlarmConfig(controller: SystemController): Promise<NcAlarmConfig> {
  const system = controller.getSystem()
  if (!system) return Promise.reject(ncNotConnectedError())
  return ncClientForTrpc(system.trpcClient).getAlarmConfig()
}

/** `nc.getAlarmConfig` — the admin's delays, recipients and non-blocking lists. */
export function useNcAlarmConfig(): UseQueryResult<NcAlarmConfig> {
  const { controller, state } = useConnection()
  const verdict = useAdminVerdict()
  return useQuery<NcAlarmConfig>({
    queryKey: ALARM_CONFIG_KEY,
    enabled: state === 'connected' && verdict === 'admin',
    staleTime: NC_ALARM_SLOW_POLL_MS,
    retry: false,
    queryFn: () => readAlarmConfig(controller),
  })
}

/**
 * Ask the hub for the config NOW — never the cache. A Save merges its draft
 * onto this answer: nothing refetches the cached config while the screen is
 * open (no interval, no focus refetch), so a merge onto the cache would
 * revert whatever another admin changed meanwhile. The answer also lands in
 * the cache, so the screen shows it.
 */
export function useFetchFreshAlarmConfig(): () => Promise<NcAlarmConfig> {
  const { controller } = useConnection()
  const queryClient = useQueryClient()
  return () =>
    queryClient.fetchQuery<NcAlarmConfig>({
      queryKey: ALARM_CONFIG_KEY,
      staleTime: 0,
      retry: false,
      queryFn: () => readAlarmConfig(controller),
    })
}

/** Re-read everything an alarm write can change, whatever it came to. */
export function useInvalidateAlarm(): () => Promise<void> {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ALARM_STATUS_KEY }),
      queryClient.invalidateQueries({ queryKey: ALARM_CONFIG_KEY }),
    ])
  }
}

/** Arm the NC panel into a mode. A refusal RESOLVES (`outcome: 'refused'`). */
export function useNcArmAlarm(): UseMutationResult<NcAlarmArmOutcome, Error, AlarmArmMode> {
  const { controller } = useConnection()
  const invalidate = useInvalidateAlarm()
  return useMutation<NcAlarmArmOutcome, Error, AlarmArmMode>({
    mutationFn: async (mode): Promise<NcAlarmArmOutcome> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return ncClientForTrpc(system.trpcClient).armAlarm(mode)
    },
    onSettled: invalidate,
  })
}

/**
 * Arm anyway, bound to ONE refusal. The hub holds that id in RAM, one-shot, for
 * `ARM_ANYWAY_TTL_MS`: a stale, expired, used or forgotten id RESOLVES as
 * `outcome: 'rejected'`, and a device that opened since is a NEW refusal.
 */
export function useNcArmAlarmAnyway(): UseMutationResult<NcAlarmArmOutcome, Error, string> {
  const { controller } = useConnection()
  const invalidate = useInvalidateAlarm()
  return useMutation<NcAlarmArmOutcome, Error, string>({
    mutationFn: async (refusalId): Promise<NcAlarmArmOutcome> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return ncClientForTrpc(system.trpcClient).armAlarmAnyway(refusalId)
    },
    onSettled: invalidate,
  })
}

/** Disarm the NC panel. */
export function useNcDisarmAlarm(): UseMutationResult<void, Error, void> {
  const { controller } = useConnection()
  const invalidate = useInvalidateAlarm()
  return useMutation<void, Error, void>({
    mutationFn: async (): Promise<void> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      await ncClientForTrpc(system.trpcClient).disarmAlarm()
    },
    onSettled: invalidate,
  })
}

/** Patch the alarm settings; the hub's answer is what the screen then shows. */
export function useNcSetAlarmConfig(): UseMutationResult<NcAlarmConfig, Error, NcAlarmSettingsPatch> {
  const { controller } = useConnection()
  const queryClient = useQueryClient()
  const invalidate = useInvalidateAlarm()
  return useMutation<NcAlarmConfig, Error, NcAlarmSettingsPatch>({
    mutationFn: async (patch): Promise<NcAlarmConfig> => {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      return ncClientForTrpc(system.trpcClient).setAlarmConfig(patch)
    },
    onSuccess: (config) => {
      queryClient.setQueryData(ALARM_CONFIG_KEY, config)
    },
    onSettled: invalidate,
  })
}
