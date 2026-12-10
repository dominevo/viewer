/**
 * log-file-native — the log file sink on iOS / Android, and the share action.
 *
 * `log-file-sink.ts` owns the rules (segments, the two bounds); this file gives
 * it the device's document directory and hands the result to the share sheet.
 * The file-system module is loaded lazily, as everywhere else in this app, so
 * the web bundle never resolves it and an OTA onto an older binary fails SOFT:
 * a failed load is a counted write failure, never a crash at launch.
 *
 * Web has no sink — the browser has no file of its own to share — so both
 * entry points answer "nothing" there and the caller keeps what it did before.
 */
import { AppState, Platform } from 'react-native'
import { createLogFileSink, type LogFileSink, type LogFileStore } from './log-file-sink.js'
import { log, setLogSink } from './logger.js'
import { shareFile } from './share-file.js'

const LOG_DIRECTORY = 'logs/'
const EXPORT_FILE_NAME = 'dominevo-logs.txt'
export const LOG_FILE_SCOPE = 'log-file'

type FileSystemModule = typeof import('expo-file-system/legacy')

/** The module and the (created) log directory, resolved once. */
interface LogDirectory {
  readonly fs: FileSystemModule
  readonly uri: string
}

let directory: Promise<LogDirectory> | null = null

async function openDirectory(): Promise<LogDirectory> {
  const fs = await import('expo-file-system/legacy')
  if (fs.documentDirectory === null) throw new Error('no document directory')
  const uri = `${fs.documentDirectory}${LOG_DIRECTORY}`
  await fs.makeDirectoryAsync(uri, { intermediates: true })
  return { fs, uri }
}

function logDirectory(): Promise<LogDirectory> {
  directory ??= openDirectory().catch((error: unknown) => {
    // Not cached: the next write tries again.
    directory = null
    throw error
  })
  return directory
}

const nativeStore: LogFileStore = {
  list: async () => {
    const { fs, uri } = await logDirectory()
    return fs.readDirectoryAsync(uri)
  },
  size: async (name) => {
    const { fs, uri } = await logDirectory()
    const info = await fs.getInfoAsync(`${uri}${name}`)
    return info.exists ? info.size : null
  },
  read: async (name) => {
    const { fs, uri } = await logDirectory()
    return fs.readAsStringAsync(`${uri}${name}`)
  },
  write: async (name, contents) => {
    const { fs, uri } = await logDirectory()
    await fs.writeAsStringAsync(`${uri}${name}`, contents)
  },
  remove: async (name) => {
    const { fs, uri } = await logDirectory()
    await fs.deleteAsync(`${uri}${name}`, { idempotent: true })
  },
}

let sink: LogFileSink | null = null

/**
 * Start writing the log to files. Native only, once per process. Lines logged
 * before this call are in the ring buffer and are handed over by `setLogSink`.
 * The sink is also written out whenever the app leaves the foreground: a
 * process the OS kills in the background gets no later chance.
 */
export function installNativeLogFile(): boolean {
  if (Platform.OS === 'web' || sink !== null) return false
  const created = createLogFileSink({
    store: nativeStore,
    launchAt: Date.now(),
    onFailure: (error: unknown): void => {
      log.warn(LOG_FILE_SCOPE, 'log file write failed; later failures are counted, not logged', {
        error: error instanceof Error ? error.message : String(error),
      })
    },
  })
  sink = created
  setLogSink(created)
  AppState.addEventListener('change', (next: string): void => {
    if (next !== 'active') void created.flush()
  })
  return true
}

/**
 * Share the log files as one text file through the system share sheet.
 * Resolves `false` when there is nothing to hand over (web, no sink, an empty
 * or unreadable log, no share sheet) — the caller then falls back to its own
 * export. Never throws.
 */
export async function shareLogFiles(): Promise<boolean> {
  const active = sink
  if (Platform.OS === 'web' || active === null) return false
  try {
    const text = await active.readAll()
    if (text === '') return false
    const { fs } = await logDirectory()
    if (fs.cacheDirectory === null) return false
    const uri = `${fs.cacheDirectory}${EXPORT_FILE_NAME}`
    await fs.writeAsStringAsync(uri, text)
    const stats = active.stats()
    if (stats.droppedLines > 0 || stats.writeFailures > 0) {
      log.info(LOG_FILE_SCOPE, 'log file lines lost before this export (totals since launch)', stats)
    }
    return await shareFile({ uri, mime: 'text/plain', fileName: EXPORT_FILE_NAME })
  } catch (error: unknown) {
    log.warn(LOG_FILE_SCOPE, 'log file export failed', { error: error instanceof Error ? error.message : String(error) })
    return false
  }
}

/**
 * Delete the log files — the "Clear" of Settings → Logs, which would otherwise
 * empty the list on screen and still hand the same lines over on the next
 * share. Nothing to do on the web. Never throws.
 */
export async function clearLogFiles(): Promise<void> {
  const active = sink
  if (Platform.OS === 'web' || active === null) return
  try {
    await active.clear()
    const { fs } = await logDirectory()
    // The last export is a copy of what was just cleared.
    if (fs.cacheDirectory !== null) await fs.deleteAsync(`${fs.cacheDirectory}${EXPORT_FILE_NAME}`, { idempotent: true })
  } catch (error: unknown) {
    log.warn(LOG_FILE_SCOPE, 'log file clear failed', { error: error instanceof Error ? error.message : String(error) })
  }
}
