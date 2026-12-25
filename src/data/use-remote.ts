import { useCallback, useState } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import { isRecord, capQuery, capMutateOrThrowUntyped } from './cap-query.js'
import { useHasFeature } from './use-me.js'
import {
  parseRemoteDescription,
  parseRemoteLayout,
  type RemoteDescription,
  type RemoteLayout,
} from '../components/camera/remote/remote-layout.js'
import { commandErrorKey, type CommandErrorKey } from '../lib/command-error-text.js'

/**
 * The `remote` extension of a media player (an infrared TV): which roles a press
 * can reach, the layout to draw, and the press itself. Reads
 * `mediaPlayerCommands.describe` and `remote.getLayout` and sends `remote.sendCommand`, all of the
 * `device.remote` feature (on for every viewer unless revoked; planning#921), each also checked
 * against the person's devices by the hub. A device that is not a media player answers `null` — the control
 * shows no Remote button, it does not claim the device has none.
 */

const REMOTE_STALE_MS = 60_000

/**
 * Where each role of a device's remote comes from, and its sources (asked only by a session holding `device.remote`; any other never asks and sees no remote); `null` while unanswered or when the device is no media player.
 * `rethrow` keeps a failed read as an error (the full-screen route). The sheet and the hero leave it
 * off, so a miss stays `null` and the row simply shows no Remote button.
 */
export function useRemoteDescription(
  deviceId: number,
  enabled: boolean,
  rethrow = false,
): UseQueryResult<RemoteDescription | null> {
  const { controller, state } = useConnection()
  const hasRemote = useHasFeature('device.remote')
  return useQuery<RemoteDescription | null>({
    queryKey: rethrow ? ['v2', 'remote-description', deviceId, 'strict'] : ['v2', 'remote-description', deviceId],
    enabled: enabled && hasRemote && state === 'connected',
    staleTime: REMOTE_STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) return null
      // typed is not validated: the answer is still parsed at the boundary below.
      const raw = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'mediaPlayerCommands',
        'describe',
        { deviceId },
        rethrow ? { rethrow: true } : undefined,
      )
      return parseRemoteDescription(raw)
    },
  })
}

/**
 * The layout of a device's remote: the linked template, else the one the hub derives from the resolved
 * roles (`null` while unanswered, or when no role resolves). `rethrow` matches {@link useRemoteDescription}.
 */
export function useRemoteLayout(
  deviceId: number,
  enabled: boolean,
  rethrow = false,
): UseQueryResult<RemoteLayout | null> {
  const { controller, state } = useConnection()
  const hasRemote = useHasFeature('device.remote')
  return useQuery<RemoteLayout | null>({
    queryKey: rethrow ? ['v2', 'remote-layout', deviceId, 'strict'] : ['v2', 'remote-layout', deviceId],
    enabled: enabled && hasRemote && state === 'connected',
    staleTime: REMOTE_STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) return null
      const raw = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'remote',
        'getLayout',
        { deviceId },
        rethrow ? { rethrow: true } : undefined,
      )
      return parseRemoteLayout(raw)
    },
  })
}

/** A press that went nowhere, as the hub typed it. */
export type RemotePressFailure =
  | 'no-remote'
  | 'unbound-role'
  | 'action-failed'
  | 'unknown-source'
  | 'unbound-step'
  | 'undeclared-channel'
  | 'press-timeout'
  | 'not-routed'
  | 'unreachable'

const REFUSALS: readonly RemotePressFailure[] = [
  'no-remote',
  'unbound-role',
  'action-failed',
  'unknown-source',
  'unbound-step',
  'undeclared-channel',
  'press-timeout',
]

/** The failure of a `remote.sendCommand` answer, or `null` when it was sent or skipped. */
export function pressFailureOf(raw: unknown): RemotePressFailure | null {
  if (!isRecord(raw)) return 'unreachable'
  if (raw.status === 'sent' || raw.status === 'skipped') return null
  if (raw.status === 'not-routed') return 'not-routed'
  if (raw.status === 'refused') return REFUSALS.find((r) => r === raw.reason) ?? 'action-failed'
  return 'unreachable'
}

export interface RemotePress {
  /** Resolves `true` when the hub took the key; a refusal or an unreachable hub is `false` (and sets `failure`). */
  readonly press: (role: string) => Promise<boolean>
  /** Pick a declared source by its name (`remote.sendMediaCommand` `selectSource`). */
  readonly selectSource: (name: string) => Promise<void>
  readonly failure: RemotePressFailure | null
  /** The hub's own words for this failure, when it sent any. */
  readonly detail: string | null
  /** The press was not sent, or nobody knows whether it ran: the sentence that stands for `failure` and `detail`. */
  readonly unanswered: CommandErrorKey | null
}

function detailOf(raw: unknown): string | null {
  if (!isRecord(raw) || typeof raw.detail !== 'string' || raw.detail === '') return null
  return raw.detail
}

function thrownMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** The typed sentence, then the hub's own words when it sent any. A line with no detail stays exact. */
export function remoteFailureText(line: string, detail: string | null): string {
  return detail === null || detail === '' ? line : `${line} ${detail}`
}

/** Press one role (`repeat: 1`); the typed refusal is kept for the sheet and the full-screen route to say. */
export function useRemotePress(deviceId: number): RemotePress {
  const { controller } = useConnection()
  const [failure, setFailure] = useState<RemotePressFailure | null>(null)
  const [detail, setDetail] = useState<string | null>(null)
  const [unanswered, setUnanswered] = useState<CommandErrorKey | null>(null)
  const send = useCallback(
    async (method: 'sendCommand' | 'sendMediaCommand', input: Record<string, unknown>): Promise<boolean> => {
      const system = controller.getSystem()
      setUnanswered(null)
      if (!system) {
        setFailure('unreachable')
        setDetail(null)
        return false
      }
      try {
        // untyped: `method` is a runtime union of two procedures and `input` a free record; the cap inputs are a discriminated union.
        const raw = await capMutateOrThrowUntyped(
          system.trpcClient as unknown as Record<string, unknown>,
          'remote',
          method,
          { deviceId, ...input },
        )
        const next = pressFailureOf(raw)
        setFailure(next)
        setDetail(next === null ? null : detailOf(raw))
        return next === null
      } catch (e: unknown) {
        setFailure('unreachable')
        setDetail(thrownMessage(e))
        setUnanswered(commandErrorKey(e) ?? null)
        return false
      }
    },
    [controller, deviceId],
  )
  const press = useCallback((role: string): Promise<boolean> => send('sendCommand', { role, repeat: 1 }), [send])
  const selectSource = useCallback(
    async (name: string): Promise<void> => {
      await send('sendMediaCommand', { command: 'selectSource', source: name, repeat: 1 })
    },
    [send],
  )
  return { press, selectSource, failure, detail, unanswered }
}
