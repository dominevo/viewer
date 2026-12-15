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

function pickOnWeb({ kinds = 'any', multiple = false }: KitPickOptions): Promise<KitPickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    input.accept = PICK_MIME_TYPES[kinds].join(',')
    input.style.display = 'none'
    input.addEventListener('change', () => resolve(adoptWebFiles(Array.from(input.files ?? []))))
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}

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

function uploadOnWeb(file: File, request: KitUploadRequest, options: KitUploadOptions): Promise<KitUploadResult> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    const cancelled: KitUploadResult = { ok: false, failure: 'cancelled', status: null, body: '' }
    xhr.open(request.method ?? 'PUT', request.url)
    for (const [name, value] of Object.entries(request.headers ?? {})) xhr.setRequestHeader(name, value)
    xhr.upload.onprogress = (event) => options.onProgress?.({ sent: event.loaded, total: event.lengthComputable ? event.total : 0 })
    xhr.onload = () => resolve(resultOf(xhr.status, xhr.responseText))
    xhr.onerror = () => resolve(FAILED)
    xhr.onabort = () => resolve(cancelled)
    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    if (options.signal?.aborted === true) return resolve(cancelled)
    xhr.send(file)
  })
}

async function uploadOnNative(uri: string, request: KitUploadRequest, options: KitUploadOptions): Promise<KitUploadResult> {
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
  let cancelled = false
  options.signal?.addEventListener(
    'abort',
    () => {
      cancelled = true
      void task.cancelAsync()
    },
    { once: true },
  )
  if (options.signal?.aborted === true) return { ok: false, failure: 'cancelled', status: null, body: '' }
  const answer = await task.uploadAsync()
  if (cancelled) return { ok: false, failure: 'cancelled', status: null, body: '' }
  return answer === undefined || answer === null ? FAILED : resultOf(answer.status, answer.body)
}

/** Never throws: every failure is a result. */
export async function uploadKitFile(handle: string, request: KitUploadRequest, options: KitUploadOptions = {}): Promise<KitUploadResult> {
  const source = sources.get(handle)
  if (source === undefined) return { ok: false, failure: 'unknown-handle', status: null, body: '' }
  try {
    return source.kind === 'web' ? await uploadOnWeb(source.file, request, options) : await uploadOnNative(source.uri, request, options)
  } catch (error) {
    log.warn('kit-file-upload', 'upload failed', { error: error instanceof Error ? error.message : String(error) })
    return FAILED
  }
}

export async function releaseKitFile(handle: string): Promise<void> {
  const source = sources.get(handle)
  sources.delete(handle)
  if (source?.kind !== 'native') return
  try {
    await FileSystem.deleteAsync(source.uri, { idempotent: true })
  } catch (error) {
    log.warn('kit-file-upload', 'release failed', { error: error instanceof Error ? error.message : String(error) })
  }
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
