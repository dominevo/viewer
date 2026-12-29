/**
 * `useKitFileUpload` — let a plugin app upload a file the person picks on the phone (host API 11).
 *
 * `pickFiles` opens the system document picker (a hidden file input on the web) and hands back
 * descriptors with an opaque `handle`; `uploadFile(handle, request)` streams that file to a hub URL
 * with the app's own headers. On the phone the bytes go from disk to the socket through
 * `expo-file-system`'s upload task (a binary body, never a base64 string in JS); on the web the
 * browser streams the `File` through `XMLHttpRequest`, which is the only fetch that reports progress.
 * Built over libraries the viewer already ships: no new native module.
 */
import { useMemo } from 'react'
import { Platform } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'

import { log } from '../lib/logger.js'

export type KitPickKind = 'documents' | 'media' | 'any'

export interface KitPickOptions {
  /** `documents`: PDFs, text, office files, archives. `media`: images, video, audio. `any`: everything. Default `any`. */
  readonly kinds?: KitPickKind
  /** Default false. */
  readonly multiple?: boolean
}

export interface KitPickedFile {
  readonly name: string
  /** Bytes, or `null` when the platform could not say. */
  readonly size: number | null
  readonly mimeType: string | null
  /** Opaque: give it to `uploadFile` or `release`. Valid until released or the app closes. */
  readonly handle: string
}

export interface KitUploadRequest {
  /** Absolute URL (`useHubUrl()`). */
  readonly url: string
  /** Default `PUT`. */
  readonly method?: 'PUT' | 'POST'
  /** The plane's auth headers (`useAuthHeaders()`). */
  readonly headers?: Record<string, string>
}

export interface KitUploadProgress {
  readonly sent: number
  /** 0 when unknown. */
  readonly total: number
}

export interface KitUploadOptions {
  readonly onProgress?: (progress: KitUploadProgress) => void
  /** Aborting it cancels the transfer: the result is `cancelled`. */
  readonly signal?: AbortSignal
}

export type KitUploadFailure = 'http' | 'network' | 'cancelled' | 'unknown-handle'

/** `ok` is true for a 2xx answer. `body` is the answer's text (a refusal's `{ reason }` JSON lives there). Never a throw. */
export type KitUploadResult =
  | { readonly ok: true; readonly status: number; readonly body: string }
  | { readonly ok: false; readonly failure: KitUploadFailure; readonly status: number | null; readonly body: string }

export interface KitFileUpload {
  readonly pickFiles: (options?: KitPickOptions) => Promise<KitPickedFile[]>
  readonly uploadFile: (handle: string, request: KitUploadRequest, options?: KitUploadOptions) => Promise<KitUploadResult>
  /** Forget a picked file (and delete the phone's cache copy). Safe to call twice. */
  readonly release: (handle: string) => Promise<void>
  /** Web and Electron: register files dropped on the page; same descriptors as `pickFiles`. */
  readonly adoptFiles: (files: readonly File[]) => KitPickedFile[]
}

/** What each kind lets through: MIME types for the phone's picker, and the web input's `accept`. */
export const PICK_MIME_TYPES: Readonly<Record<KitPickKind, readonly string[]>> = {
  documents: ['application/*', 'text/*'],
  media: ['image/*', 'video/*', 'audio/*'],
  any: ['*/*'],
}

type Source = { readonly kind: 'native'; readonly uri: string } | { readonly kind: 'web'; readonly file: File }

const sources = new Map<string, Source>()
let counter = 0

function register(source: Source): string {
  counter += 1
  const handle = `kit-file-${String(counter)}`
  sources.set(handle, source)
  return handle
}

/** A file already on the phone's disk (the share inbox's copy) as a handle `uploadFile` and `release` accept. */
export function adoptNativeFile(file: { readonly uri: string; readonly name: string; readonly size: number | null; readonly mimeType: string | null }): KitPickedFile {
  return { name: file.name, size: file.size, mimeType: file.mimeType, handle: register({ kind: 'native', uri: file.uri }) }
}

const releaseListeners = new Set<(handle: string) => void>()

/** Told after every release, with the handle. The shared inbox uses it to delete its folder with the last file. */
export function onKitFileReleased(listener: (handle: string) => void): () => void {
  releaseListeners.add(listener)
  return () => releaseListeners.delete(listener)
}

/** Test seam: forget every handle. */
export function resetKitFileHandles(): void {
  sources.clear()
  counter = 0
}

function describeWeb(file: File): KitPickedFile {
  return { name: file.name, size: file.size, mimeType: file.type === '' ? null : file.type, handle: register({ kind: 'web', file }) }
}

export function adoptWebFiles(files: readonly File[]): KitPickedFile[] {
  return files.map(describeWeb)
}

/** How long after the window regains focus a picker with no `cancel` event is given to deliver `change`. */
const FOCUS_GRACE_MS = 1000

export interface WebFileChoice {
  /** As the input's `accept` takes it. */
  readonly accept: string
  readonly multiple: boolean
  /** A phone's browser opens the camera instead of the files. */
  readonly camera?: boolean
}

/** The browser's own chooser. Only from a tap. Empty: the person took none. */
export function chooseWebFiles({ accept, multiple, camera = false }: WebFileChoice): Promise<readonly File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    input.accept = accept
    if (camera) input.setAttribute('capture', 'environment')
    input.style.display = 'none'
    // Some browsers drop the events of an input that is not in the document.
    document.body.appendChild(input)
    let settled = false
    const settle = (files: readonly File[]): void => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', onFocus)
      input.remove()
      resolve(files)
    }
    // A browser with no `cancel` event gives no other sign: the window regaining focus ends the wait.
    const onFocus = (): void => {
      setTimeout(() => settle(Array.from(input.files ?? [])), FOCUS_GRACE_MS)
    }
    input.addEventListener('change', () => settle(Array.from(input.files ?? [])))
    input.addEventListener('cancel', () => settle([]))
    window.addEventListener('focus', onFocus, { once: true })
    input.click()
  })
}

const pickOnWeb = async ({ kinds = 'any', multiple = false }: KitPickOptions): Promise<KitPickedFile[]> =>
  adoptWebFiles(await chooseWebFiles({ accept: PICK_MIME_TYPES[kinds].join(','), multiple }))

async function pickOnNative({ kinds = 'any', multiple = false }: KitPickOptions): Promise<KitPickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [...PICK_MIME_TYPES[kinds]],
    multiple,
    // The picker's own copy lives in the cache; the upload streams from it and `release` deletes it.
    copyToCacheDirectory: true,
  })
  if (result.canceled) return []
  return result.assets.map((asset) => ({
    name: asset.name,
    size: asset.size ?? null,
    mimeType: asset.mimeType ?? null,
    handle: register({ kind: 'native', uri: asset.uri }),
  }))
}

/** Never throws: a picker that failed is an empty pick, logged. */
export async function pickKitFiles(options: KitPickOptions = {}): Promise<KitPickedFile[]> {
  try {
    return Platform.OS === 'web' ? await pickOnWeb(options) : await pickOnNative(options)
  } catch (error) {
    log.warn('kit-file-upload', 'pick failed', { error: error instanceof Error ? error.message : String(error) })
    return []
  }
}

const FAILED: KitUploadResult = { ok: false, failure: 'network', status: null, body: '' }

function resultOf(status: number, body: string): KitUploadResult {
  return status >= 200 && status < 300 ? { ok: true, status, body } : { ok: false, failure: 'http', status, body }
}

const CANCELLED: KitUploadResult = { ok: false, failure: 'cancelled', status: null, body: '' }

function uploadOnWeb(file: File, request: KitUploadRequest, options: KitUploadOptions): Promise<KitUploadResult> {
  return new Promise((resolve) => {
    if (options.signal?.aborted === true) return resolve(CANCELLED)
    const xhr = new XMLHttpRequest()
    const onAbort = (): void => xhr.abort()
    const finish = (result: KitUploadResult): void => {
      options.signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }
    xhr.open(request.method ?? 'PUT', request.url)
    for (const [name, value] of Object.entries(request.headers ?? {})) xhr.setRequestHeader(name, value)
    xhr.upload.onprogress = (event) => options.onProgress?.({ sent: event.loaded, total: event.lengthComputable ? event.total : 0 })
    xhr.onload = () => finish(resultOf(xhr.status, xhr.responseText))
    xhr.onerror = () => finish(FAILED)
    xhr.onabort = () => finish(CANCELLED)
    options.signal?.addEventListener('abort', onAbort, { once: true })
    xhr.send(file)
  })
}

/** A function, so the check after an `await` is not narrowed by the one before it. */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

async function uploadOnNative(uri: string, request: KitUploadRequest, options: KitUploadOptions): Promise<KitUploadResult> {
  // An aborted signal never creates a task.
  if (options.signal?.aborted === true) return CANCELLED
  const task = FileSystem.createUploadTask(
    request.url,
    uri,
    {
      httpMethod: request.method ?? 'PUT',
      headers: request.headers ?? {},
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      // FOREGROUND: the default background session aborts the app on iOS 27 (as the download path).
      sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
    },
    (progress) => options.onProgress?.({ sent: progress.totalBytesSent, total: progress.totalBytesExpectedToSend }),
  )
  const onAbort = (): void => {
    void task.cancelAsync()
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const answer = await task.uploadAsync()
    if (isAborted(options.signal)) return CANCELLED
    return answer === undefined || answer === null ? FAILED : resultOf(answer.status, answer.body)
  } finally {
    options.signal?.removeEventListener('abort', onAbort)
  }
}

/** Never throws: every failure is a result. */
export async function uploadKitFile(handle: string, request: KitUploadRequest, options: KitUploadOptions = {}): Promise<KitUploadResult> {
  const source = sources.get(handle)
  if (source === undefined) return { ok: false, failure: 'unknown-handle', status: null, body: '' }
  try {
    return source.kind === 'web' ? await uploadOnWeb(source.file, request, options) : await uploadOnNative(source.uri, request, options)
  } catch (error) {
    // A cancelled native task rejects its upload: that is the person's cancel, not a network failure.
    if (options.signal?.aborted === true) return CANCELLED
    log.warn('kit-file-upload', 'upload failed', { error: error instanceof Error ? error.message : String(error) })
    return FAILED
  }
}

export async function releaseKitFile(handle: string): Promise<void> {
  const source = sources.get(handle)
  sources.delete(handle)
  try {
    if (source?.kind === 'native') await FileSystem.deleteAsync(source.uri, { idempotent: true })
  } catch (error) {
    log.warn('kit-file-upload', 'release failed', { error: error instanceof Error ? error.message : String(error) })
  }
  for (const listener of releaseListeners) listener(handle)
}

const KIT_FILE_UPLOAD: KitFileUpload = {
  pickFiles: pickKitFiles,
  uploadFile: uploadKitFile,
  release: releaseKitFile,
  adoptFiles: adoptWebFiles,
}

export function useKitFileUpload(): KitFileUpload {
  return useMemo(() => KIT_FILE_UPLOAD, [])
}
