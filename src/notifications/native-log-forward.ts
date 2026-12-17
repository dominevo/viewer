/**
 * The notification extensions and the native delegate cannot reach `log`; they
 * keep their (already redacted) lines in files of the shared container. This
 * reads what is newer than the last forwarded timestamp and feeds it to the
 * normal logger, scope `push-kit`, so it ships with the rest.
 *
 * The cursor advances only after every line of a batch was handed over, and a
 * batch is read strictly after the cursor, so a line is never forwarded twice.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'

export const PUSH_KIT_LOG_SCOPE = 'push-kit'
export const NATIVE_LOG_CURSOR_KEY = 'dominevo.v2.push-kit-log-cursor'
const BATCH = 500

const SOURCES = ['app', 'nse', 'nce'] as const
type Source = (typeof SOURCES)[number]
type Cursors = Readonly<Record<Source, number>>

let running: Promise<number> | null = null

async function readCursors(): Promise<Cursors> {
  const empty: Cursors = { app: 0, nse: 0, nce: 0 }
  const raw = await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)
  if (raw === null) return empty
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return empty
    const value = (key: Source): number => {
      const n: unknown = key in parsed ? Reflect.get(parsed, key) : undefined
      return typeof n === 'number' && Number.isFinite(n) ? n : 0
    }
    return { app: value('app'), nse: value('nse'), nce: value('nce') }
  } catch {
    return empty
  }
}

function numericDeviceId(metadata: Readonly<Record<string, unknown>> | undefined): number | null {
  const raw = metadata?.deviceId
  const n = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null
}

/** One source: hand its new lines over, then (only then) move ITS cursor. */
async function forwardSource(kit: typeof import('dominevo-push-kit'), source: Source, cursors: Cursors): Promise<number> {
  const entries = await kit.readLogs(source, cursors[source], BATCH)
  if (entries.length === 0) return 0
  for (const e of entries) {
    const deviceId = numericDeviceId(e.metadata)
    log[e.level](PUSH_KIT_LOG_SCOPE, `[${e.source}:${e.tag}] ${e.message}`, {
      at: e.ts,
      // The hub lifts only a top-level numeric `deviceId` into `tags.deviceId`; the store keeps metadata as strings.
      ...(deviceId !== null ? { deviceId } : {}),
      ...(e.metadata !== undefined ? { metadata: e.metadata } : {}),
    })
  }
  const last = entries[entries.length - 1]
  if (last === undefined) return 0
  // Re-read before writing: the other sources advance independently.
  const latest = await readCursors()
  await AsyncStorage.setItem(NATIVE_LOG_CURSOR_KEY, JSON.stringify({ ...latest, [source]: last.seq }))
  return entries.length
}

async function forwardOnce(): Promise<number> {
  let total = 0
  try {
    const kit = await import('dominevo-push-kit')
    if (!kit.isPushKitAvailable) return 0
    const cursors = await readCursors()
    for (const source of SOURCES) total += await forwardSource(kit, source, cursors)
  } catch (e: unknown) {
    log.warn(PUSH_KIT_LOG_SCOPE, 'native log forward failed', { error: e instanceof Error ? e.message : String(e) })
  }
  return total
}

/** Forwards the native lines written since the last call. Concurrent calls share one run. */
export function forwardNativeLogs(): Promise<number> {
  running ??= forwardOnce().finally(() => {
    running = null
  })
  return running
}

let startForwarded = false

/**
 * Once per process, at start, whatever the app state: a launch in the background (a push woke
 * the app) never reaches the foreground effect, so the extensions' lines would stay stranded.
 * Later calls are no-ops; the foreground forward still runs on every return.
 */
export function forwardNativeLogsOnce(): Promise<number> {
  if (startForwarded) return Promise.resolve(0)
  startForwarded = true
  return forwardNativeLogs()
}
