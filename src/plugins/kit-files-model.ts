/**
 * kit-files-model — the text file store behind `useKitFiles(namespace)` (host API 22, planning#1468).
 * Pure over a `KitFilesFs` port: names, limits, scoping, the write protocol and every outcome live
 * here; `kit-files.ts` only maps the port onto `expo-file-system`.
 *
 * Layout: `<root>/<hub>/<user>/<namespace>/<file>`, every part written by `diskName` (lower-case
 * letters, digits, `_`, `-` as they are; anything else, upper case included, as `$` + two lower-case
 * hex digits). The mapping is one-to-one and has no case-folding collisions, so a case-insensitive
 * file system never merges two names, and no part can be `.`, `..` or contain a separator.
 *
 * A write is `tmp` -> (`final` -> `bak`) -> `final`, because the move of the platform's file system
 * is not an overwrite everywhere (iOS removes the destination first). A crash leaves, at worst, a
 * `~`-prefixed leftover: never listed, never counted, and `sweep` restores a `bak` whose final is
 * gone and deletes the rest. Everything for one HUB runs one at a time (`KeyedMutex`), so two writes
 * of one name end with one whole content, two writes cannot pass the quota together, and the removal
 * of a person's folder (`kit-files-keeper.ts`) never runs in the middle of a write.
 */

/** One file, in UTF-8 bytes. */
export const KIT_FILE_MAX_BYTES = 1024 * 1024
/** One app's (hub, user, namespace) files together, in UTF-8 bytes. */
export const KIT_FILES_MAX_TOTAL_BYTES = 20 * 1024 * 1024
/** How many files one app may keep. */
export const KIT_FILES_MAX_COUNT = 1000
/** A file name from the app, in UTF-8 bytes. */
export const KIT_FILE_NAME_MAX_BYTES = 80
/** This viewer deletes a person's files when another person signs in on that hub, and a hub's when it is removed. */
export const KIT_FILES_END_WITH_PERSON = true
const NAMESPACE_MAX_BYTES = 40
const SCOPE_ID_MAX_BYTES = 64
const TEMP_PREFIX = '~'
const BACKUP_PREFIX = '~bak.'

/** Who the files belong to — the same two ids `useKitStorage` scopes by. */
export interface KitFilesScope {
  readonly serverId: string
  readonly userId: string
}

/** What the port reports about one path. */
export type KitFilesStat = { readonly exists: false } | { readonly exists: true; readonly bytes: number }

/** The file system, as little of it as the store needs. Every method rejects on an I/O failure. */
export interface KitFilesFs {
  makeDir: (dir: string) => Promise<void>
  /** Entry names of a directory; `null` when the directory does not exist. */
  list: (dir: string) => Promise<readonly string[] | null>
  stat: (path: string) => Promise<KitFilesStat>
  writeText: (path: string, text: string) => Promise<void>
  readText: (path: string) => Promise<string>
  /** Moves a file; the destination may or may not be replaced, the model never relies on it. */
  move: (from: string, to: string) => Promise<void>
  /** Deletes a file, or a folder with all it holds; one that is not there is not an error. */
  remove: (path: string) => Promise<void>
  /** Free space on the device, in bytes. */
  freeBytes: () => Promise<number>
}

export type KitFilesUnavailableWhy = 'no-scope' | 'no-file-system' | 'invalid-namespace'
export type KitFileInvalidNameWhy = 'empty' | 'too-long' | 'separator' | 'control-character' | 'reserved-prefix' | 'not-text'

export type KitFilesAvailability =
  | { readonly available: true; readonly maxFileBytes: number; readonly maxTotalBytes: number }
  | { readonly available: false; readonly why: KitFilesUnavailableWhy }

/** An expected refusal or failure; the store never throws for one. */
export type KitFileFailure =
  | { readonly ok: false; readonly reason: 'unavailable'; readonly why: KitFilesUnavailableWhy }
  | { readonly ok: false; readonly reason: 'invalid-name'; readonly why: KitFileInvalidNameWhy }
  | { readonly ok: false; readonly reason: 'too-large'; readonly bytes: number; readonly limitBytes: number }
  | { readonly ok: false; readonly reason: 'quota-exceeded'; readonly bytes: number; readonly usedBytes: number; readonly limitBytes: number }
  | { readonly ok: false; readonly reason: 'invalid-text' }
  | { readonly ok: false; readonly reason: 'too-many-files'; readonly count: number; readonly limit: number }
  | { readonly ok: false; readonly reason: 'disk-full' }
  | { readonly ok: false; readonly reason: 'io-error'; readonly message: string }

export type KitFileNotFound = { readonly ok: false; readonly reason: 'not-found' }

export type KitFileWriteResult = { readonly ok: true; readonly bytes: number } | KitFileFailure
export type KitFileReadResult = { readonly ok: true; readonly text: string; readonly bytes: number } | KitFileNotFound | KitFileFailure
/** `existed` is false when there was nothing to delete: that is a success, the file is gone. */
export type KitFileRemoveResult = { readonly ok: true; readonly existed: boolean } | KitFileFailure
export interface KitFileEntry {
  readonly name: string
  readonly bytes: number
}
export type KitFileListResult = { readonly ok: true; readonly files: readonly KitFileEntry[] } | KitFileFailure
export type KitFilesUsageResult = { readonly ok: true; readonly usedBytes: number; readonly limitBytes: number } | KitFileFailure

/** What a plugin gets. `availability` first; every call on an unavailable store answers `unavailable`. */
export interface KitFiles {
  readonly availability: KitFilesAvailability
  write: (name: string, text: string) => Promise<KitFileWriteResult>
  read: (name: string) => Promise<KitFileReadResult>
  remove: (name: string) => Promise<KitFileRemoveResult>
  list: () => Promise<KitFileListResult>
  usage: () => Promise<KitFilesUsageResult>
}

/** UTF-8 length of a string; a lone surrogate counts as the three bytes of U+FFFD it is written as. */
export function utf8ByteLength(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i)
    if (unit < 0x80) bytes += 1
    else if (unit < 0x800) bytes += 2
    else if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4
      i += 1
    } else bytes += 3
  }
  return bytes
}

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i)
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) i += 1
      else return true
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return true
  }
  return false
}

const HEX = '0123456789abcdef'
const hexByte = (code: number): string => `${HEX[code >> 4]}${HEX[code & 15]}`

/** A string as one file-system-safe name part; see the module header. `keepDot` is for file names only. */
export function diskName(text: string, keepDot: boolean): string {
  let out = ''
  for (const unit of encodeURIComponent(text).match(/%[0-9A-F]{2}|./g) ?? []) {
    if (unit.length === 3) out += `$${unit.slice(1).toLowerCase()}`
    else if (/[a-z0-9_-]/.test(unit) || (keepDot && unit === '.')) out += unit
    else out += `$${hexByte(unit.charCodeAt(0))}`
  }
  return out
}

/** The text a `diskName` stands for; `null` for an entry this store did not write. */
export function fromDiskName(name: string): string | null {
  if (!/^(?:[a-z0-9._-]|\$[0-9a-f]{2})+$/.test(name)) return null
  try {
    return decodeURIComponent(name.replace(/\$([0-9a-f]{2})/g, '%$1'))
  } catch {
    return null
  }
}

/** `null` when the app's file name is acceptable. Refused, never sanitised. */
export function invalidNameReason(name: string): KitFileInvalidNameWhy | null {
  if (name === '') return 'empty'
  if (hasLoneSurrogate(name)) return 'not-text'
  if (utf8ByteLength(name) > KIT_FILE_NAME_MAX_BYTES) return 'too-long'
  if (/[/\\]/.test(name)) return 'separator'
  // eslint-disable-next-line no-control-regex -- control characters are what this refuses
  if (/[\u0000-\u001f\u007f]/.test(name)) return 'control-character'
  if (name.startsWith('.') || name.startsWith(TEMP_PREFIX)) return 'reserved-prefix'
  return null
}

/** Runs the tasks of one key one after the other; a task that fails never blocks the next. */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<unknown>>()
  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve()
    const result = previous.then(task, task)
    const tail = result.then(
      () => undefined,
      () => undefined,
    )
    this.tails.set(key, tail)
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key)
    })
    return result
  }
}

const DISK_FULL = /ENOSPC|no space left|disk full|out of space|not enough space|insufficient storage|NSFileWriteOutOfSpace/i

/** An I/O error as the typed answer: out of space is its own kind when the error says so. */
export function classifyIoError(error: unknown): KitFileFailure {
  const message = error instanceof Error ? error.message : String(error)
  return DISK_FULL.test(message) ? { ok: false, reason: 'disk-full' } : { ok: false, reason: 'io-error', message }
}

/**
 * A failed write. The iOS module words every failed write "File … is not writable", whatever the cause,
 * so when the error does not say out of space the free space decides: below what the write needed is
 * `disk-full`. A free-space read that fails leaves the I/O error as it was.
 */
async function classifyWriteError(error: unknown, neededBytes: number, fs: KitFilesFs): Promise<KitFileFailure> {
  const first = classifyIoError(error)
  if (first.reason === 'disk-full') return first
  try {
    if ((await fs.freeBytes()) < neededBytes) return { ok: false, reason: 'disk-full' }
  } catch {
    // the cause stays unknown: the original error is the answer
  }
  return first
}

export interface KitFilesDeps {
  /** `null` where there is no file system (the web build). */
  readonly fs: KitFilesFs | null
  /** The directory every store lives under, with a trailing `/`; `null` where there is none. */
  readonly root: string | null
  readonly mutex: KeyedMutex
  /** Whose files each hub's folder may hold now. */
  readonly holders: KitFilesHolders
}

/**
 * Who is signed in on each hub, as far as the files go. A hub nobody was judged on yet lets everyone through: the
 * app's own scope decides there. Read inside the hub's turn, so a call that waited behind a removal is refused.
 */
export class KitFilesHolders {
  private readonly holders = new Map<string, string | null>()
  /** `null`: the hub was removed, nobody may write there. */
  set(serverId: string, userId: string | null): void {
    this.holders.set(serverId, userId)
  }
  of(serverId: string): string | null | undefined {
    return this.holders.get(serverId)
  }
  lets(scope: KitFilesScope): boolean {
    const holder = this.holders.get(scope.serverId)
    return holder === undefined || holder === scope.userId
  }
}

/** The folder of one hub, with a trailing `/`. */
export const kitFilesHubDir = (root: string, serverId: string): string => `${root}${diskName(serverId, false)}/`

let tempCounter = 0
const nextTempName = (): string => {
  tempCounter += 1
  return `${TEMP_PREFIX}tmp.${tempCounter.toString(36)}.${Math.random().toString(36).slice(2, 10)}`
}

function unavailableWhy(deps: KitFilesDeps, scope: KitFilesScope | null, namespace: string): KitFilesUnavailableWhy | null {
  if (deps.fs === null || deps.root === null) return 'no-file-system'
  if (scope === null || scope.serverId === '' || scope.userId === '') return 'no-scope'
  if (hasLoneSurrogate(namespace) || hasLoneSurrogate(scope.serverId) || hasLoneSurrogate(scope.userId)) return 'invalid-namespace'
  if (namespace === '' || utf8ByteLength(namespace) > NAMESPACE_MAX_BYTES) return 'invalid-namespace'
  if (utf8ByteLength(scope.serverId) > SCOPE_ID_MAX_BYTES || utf8ByteLength(scope.userId) > SCOPE_ID_MAX_BYTES) return 'no-scope'
  return null
}

export function createKitFiles(deps: KitFilesDeps, scope: KitFilesScope | null, namespace: string): KitFiles {
  const why = unavailableWhy(deps, scope, namespace)
  const fs = deps.fs
  if (why !== null || fs === null || deps.root === null || scope === null) {
    const reason: KitFilesUnavailableWhy = why ?? 'no-file-system'
    const refused = async (): Promise<KitFileFailure> => ({ ok: false, reason: 'unavailable', why: reason })
    return { availability: { available: false, why: reason }, write: refused, read: async () => refused(), remove: refused, list: refused, usage: refused }
  }
  const hubDir = kitFilesHubDir(deps.root, scope.serverId)
  const dir = `${hubDir}${diskName(scope.userId, false)}/${diskName(namespace, false)}/`
  const pathOf = (name: string): string => `${dir}${diskName(name, true)}`
  /** One at a time on this hub, and not at all once somebody else is signed in there or the hub is gone. */
  const serial = <T>(task: () => Promise<T>): Promise<T | KitFileFailure> =>
    deps.mutex.run(hubDir, async () => (deps.holders.lets(scope) ? task() : { ok: false, reason: 'unavailable', why: 'no-scope' }))

  /** Deletes the leftovers of a crash and restores a backup whose file is gone. Best effort: a leftover is never listed or counted. */
  const sweep = async (): Promise<void> => {
    const entries = await fs.list(dir)
    if (entries === null) return
    const present = new Set(entries)
    for (const entry of entries) {
      if (!entry.startsWith(TEMP_PREFIX)) continue
      try {
        if (entry.startsWith(BACKUP_PREFIX)) {
          const finalName = entry.slice(BACKUP_PREFIX.length)
          // the listing alone is not proof the file is gone: ask, and leave the backup when that cannot be answered
          const finalInfo = present.has(finalName) ? { exists: true } : await fs.stat(`${dir}${finalName}`)
          if (finalInfo.exists) await fs.remove(`${dir}${entry}`)
          else await fs.move(`${dir}${entry}`, `${dir}${finalName}`)
        } else await fs.remove(`${dir}${entry}`)
      } catch {
        // kept for the next operation to retry; it is invisible until then
      }
    }
  }

  const scan = async (): Promise<readonly KitFileEntry[]> => {
    await sweep()
    const entries = (await fs.list(dir)) ?? []
    const files: KitFileEntry[] = []
    for (const entry of entries) {
      const name = entry.startsWith(TEMP_PREFIX) ? null : fromDiskName(entry)
      // only what `write` could have written: an entry another tool left is not ours to list or count
      if (name === null || diskName(name, true) !== entry || invalidNameReason(name) !== null) continue
      const info = await fs.stat(`${dir}${entry}`)
      if (info.exists) files.push({ name, bytes: info.bytes })
    }
    return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }

  const guarded = async <T>(task: () => Promise<T>, classify: (error: unknown) => Promise<KitFileFailure> = async (error) => classifyIoError(error)): Promise<T | KitFileFailure> => {
    try {
      return await task()
    } catch (error) {
      return classify(error)
    }
  }

  const write = async (name: string, text: string): Promise<KitFileWriteResult> => {
    const invalid = invalidNameReason(name)
    if (invalid !== null) return { ok: false, reason: 'invalid-name', why: invalid }
    if (hasLoneSurrogate(text)) return { ok: false, reason: 'invalid-text' }
    const bytes = utf8ByteLength(text)
    if (bytes > KIT_FILE_MAX_BYTES) return { ok: false, reason: 'too-large', bytes, limitBytes: KIT_FILE_MAX_BYTES }
    return serial(() =>
      guarded(async (): Promise<KitFileWriteResult> => {
        const files = await scan()
        if (!files.some((f) => f.name === name) && files.length >= KIT_FILES_MAX_COUNT) return { ok: false, reason: 'too-many-files', count: files.length, limit: KIT_FILES_MAX_COUNT }
        const usedBytes = files.filter((f) => f.name !== name).reduce((sum, f) => sum + f.bytes, 0)
        if (usedBytes + bytes > KIT_FILES_MAX_TOTAL_BYTES) {
          return { ok: false, reason: 'quota-exceeded', bytes, usedBytes, limitBytes: KIT_FILES_MAX_TOTAL_BYTES }
        }
        await fs.makeDir(dir)
        const finalPath = pathOf(name)
        const tempPath = `${dir}${nextTempName()}`
        const backupPath = `${dir}${BACKUP_PREFIX}${diskName(name, true)}`
        try {
          await fs.writeText(tempPath, text)
          const existing = await fs.stat(finalPath)
          if (existing.exists) await fs.move(finalPath, backupPath)
          try {
            await fs.move(tempPath, finalPath)
          } catch (error) {
            if (existing.exists) await fs.move(backupPath, finalPath).catch(() => undefined)
            throw error
          }
        } catch (error) {
          await fs.remove(tempPath).catch(() => undefined)
          throw error
        }
        await fs.remove(backupPath).catch(() => undefined)
        return { ok: true, bytes }
      }, (error) => classifyWriteError(error, bytes, fs)),
    )
  }

  const read = async (name: string): Promise<KitFileReadResult> => {
    const invalid = invalidNameReason(name)
    if (invalid !== null) return { ok: false, reason: 'invalid-name', why: invalid }
    return serial(() =>
      guarded(async (): Promise<KitFileReadResult> => {
        let info = await fs.stat(pathOf(name))
        if (!info.exists) {
          await sweep()
          info = await fs.stat(pathOf(name))
        }
        if (!info.exists) {
          // a backup the sweep could not restore still holds the content: the file is unreadable, not absent
          const backup = await fs.stat(`${dir}${BACKUP_PREFIX}${diskName(name, true)}`)
          if (backup.exists) throw new Error('the file is waiting to be restored from its backup')
          return { ok: false, reason: 'not-found' }
        }
        return { ok: true, text: await fs.readText(pathOf(name)), bytes: info.bytes }
      }),
    )
  }

  const remove = async (name: string): Promise<KitFileRemoveResult> => {
    const invalid = invalidNameReason(name)
    if (invalid !== null) return { ok: false, reason: 'invalid-name', why: invalid }
    return serial(() =>
      guarded(async (): Promise<KitFileRemoveResult> => {
        await sweep()
        const info = await fs.stat(pathOf(name))
        // the backup first: were it left and the final deleted, the next call would restore the old content
        await fs.remove(`${dir}${BACKUP_PREFIX}${diskName(name, true)}`)
        if (info.exists) await fs.remove(pathOf(name))
        return { ok: true, existed: info.exists }
      }),
    )
  }

  const list = async (): Promise<KitFileListResult> => serial(() => guarded(async (): Promise<KitFileListResult> => ({ ok: true, files: await scan() })))

  const usage = async (): Promise<KitFilesUsageResult> =>
    serial(() =>
      guarded(async (): Promise<KitFilesUsageResult> => ({ ok: true, usedBytes: (await scan()).reduce((sum, f) => sum + f.bytes, 0), limitBytes: KIT_FILES_MAX_TOTAL_BYTES })),
    )

  return { availability: { available: true, maxFileBytes: KIT_FILE_MAX_BYTES, maxTotalBytes: KIT_FILES_MAX_TOTAL_BYTES }, write, read, remove, list, usage }
}
