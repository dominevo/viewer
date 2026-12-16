/**
 * Receiver diagnostics for one `auto` tile or player: reads its
 * PeerConnection's stats and logs a line on a change of the served profile or a
 * distress sample (`src/live/receiver-diagnostics`). Decides nothing.
 */
import { useCallback, useEffect, useRef } from 'react'
import {
  RECEIVER_POLL_MS,
  startReceiverDiagnostics,
  type ReceiverStats,
  type ServedProfile,
} from '../../../src/live/receiver-diagnostics'
import { emitDeviceLog } from './device-log'

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

async function readStats(pc: RTCPeerConnection): Promise<ReceiverStats> {
  let framesDecoded: number | null = null
  let framesDropped: number | null = null
  let freezeCount: number | null = null
  let pliCount: number | null = null
  let availableKbps: number | null = null
  const report = await pc.getStats()
  report.forEach((raw: Record<string, unknown>) => {
    if (raw.type === 'inbound-rtp' && (raw.kind ?? raw.mediaType) === 'video') {
      framesDecoded = num(raw.framesDecoded)
      framesDropped = num(raw.framesDropped)
      freezeCount = num(raw.freezeCount)
      pliCount = num(raw.pliCount)
    } else if (raw.type === 'candidate-pair' && raw.nominated === true) {
      const bps = num(raw.availableIncomingBitrate)
      if (bps !== null) availableKbps = bps / 1000
    }
  })
  return { framesDecoded, framesDropped, freezeCount, pliCount, availableKbps }
}

export interface AutoReceiverDiagnosticsOptions {
  readonly deviceId: number
  /** Only an `auto` session is observed. */
  readonly enabled: boolean
  /** The tile is meant to be playing (connected, not paused). */
  readonly connected: boolean
  /** The profile the hub says it serves, when known. */
  readonly servedProfile: ServedProfile | null
}

/** Returns the `onPeerConnection` handler to give the player. */
export function useAutoReceiverDiagnostics(
  opts: AutoReceiverDiagnosticsOptions,
): (pc: RTCPeerConnection) => void {
  const { deviceId, enabled } = opts
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const epochRef = useRef(0)
  const connectedRef = useRef(opts.connected)
  connectedRef.current = opts.connected
  const servedRef = useRef(opts.servedProfile)
  servedRef.current = opts.servedProfile

  const onPeerConnection = useCallback((pc: RTCPeerConnection): void => {
    if (pcRef.current !== pc) epochRef.current += 1
    pcRef.current = pc
  }, [])

  useEffect(() => {
    if (!enabled) return undefined
    return startReceiverDiagnostics({
      intervalMs: RECEIVER_POLL_MS,
      now: () => Date.now(),
      setInterval: (fn, ms) => window.setInterval(fn, ms),
      clearInterval: (h) => window.clearInterval(typeof h === 'number' ? h : undefined),
      read: async () => {
        const pc = pcRef.current
        if (pc === null) return null
        return { epoch: epochRef.current, stats: await readStats(pc) }
      },
      servedProfile: () => servedRef.current,
      connected: () => connectedRef.current,
      emit: (line) => emitDeviceLog('receiver', line.msg, deviceId, line.data),
      // Not a promoted scope: reaches the log at debug level only.
      onReadError: (error) =>
        emitDeviceLog('receiver-debug', 'stats read failed', deviceId, {
          error: error instanceof Error ? error.message : String(error),
        }),
    })
  }, [enabled, deviceId])

  return onPeerConnection
}
