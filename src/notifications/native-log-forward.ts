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

let running: Promise<number> | null = null

async function readCursor(): Promise<number> {
  const raw = await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)
  const value = raw === null ? 0 : Number(raw)
  return Number.isFinite(value) ? value : 0
}

async function forwardOnce(): Promise<number> {
  try {
    const kit = await import('dominevo-push-kit')
    if (!kit.isPushKitAvailable) return 0
    const entries = await kit.readLogs(await readCursor(), undefined, BATCH)
    if (entries.length === 0) return 0
    for (const e of entries) {
      log[e.level](PUSH_KIT_LOG_SCOPE, `[${e.source}:${e.tag}] ${e.message}`, {
        at: e.ts,
        ...(e.metadata !== undefined ? { metadata: e.metadata } : {}),
      })
    }
    const last = entries[entries.length - 1]
    if (last !== undefined) await AsyncStorage.setItem(NATIVE_LOG_CURSOR_KEY, String(last.ts))
    return entries.length
  } catch (e: unknown) {
    log.warn(PUSH_KIT_LOG_SCOPE, 'native log forward failed', { error: e instanceof Error ? e.message : String(e) })
    return 0
  }
}

/** Forwards the native lines written since the last call. Concurrent calls share one run. */
export function forwardNativeLogs(): Promise<number> {
  running ??= forwardOnce().finally(() => {
    running = null
  })
  return running
}
