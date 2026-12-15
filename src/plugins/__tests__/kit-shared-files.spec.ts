/**
 * @vitest-environment jsdom
 *
 * `useKitSharedFiles`: the inbox's files become the SAME handles `useKitFileUpload` hands out, so `uploadFile` and
 * `release` take them unchanged; the last release deletes the inbox folder.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctl = vi.hoisted(() => ({
  inboxes: new Map<string, { file: string; name: string; size: number | null; mimeType: string | null; uri: string }[]>(),
  reads: [] as string[],
  deletedInboxes: [] as string[],
  uploads: [] as { uri: string }[],
  deletedFiles: [] as string[],
}))

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ canceled: true, assets: [] }) }))
vi.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  FileSystemSessionType: { FOREGROUND: 1 },
  deleteAsync: async (uri: string) => void ctl.deletedFiles.push(uri),
  createUploadTask: (_url: string, uri: string) => ({
    uploadAsync: async () => {
      ctl.uploads.push({ uri })
      return { status: 201, body: '{}' }
    },
    cancelAsync: async () => undefined,
  }),
}))
vi.mock('../../share/share-inbox.js', () => ({
  readInbox: async (id: string) => {
    ctl.reads.push(id)
    return ctl.inboxes.get(id) ?? null
  },
  deleteInbox: async (id: string) => void ctl.deletedInboxes.push(id),
}))

import { releaseKitFile, resetKitFileHandles, uploadKitFile } from '../kit-file-upload.js'
import { resetKitSharedFiles, useKitSharedFiles } from '../kit-shared-files.js'

const DIR = 'file:///group/shared-inbox/inbox-aaaa-1111/'

beforeEach(() => {
  ctl.inboxes.set('inbox-aaaa-1111', [
    { file: '0.jpg', name: 'IMG_1.jpg', size: 10, mimeType: 'image/jpeg', uri: `${DIR}0.jpg` },
    { file: '1.pdf', name: 'plan.pdf', size: 20, mimeType: 'application/pdf', uri: `${DIR}1.pdf` },
  ])
})

afterEach(() => {
  ctl.inboxes.clear()
  ctl.reads.length = 0
  ctl.deletedInboxes.length = 0
  ctl.uploads.length = 0
  ctl.deletedFiles.length = 0
  resetKitFileHandles()
  resetKitSharedFiles()
})

describe('useKitSharedFiles', () => {
  it('is gone, with no files, when there is no inbox id', () => {
    const { result } = renderHook(() => useKitSharedFiles(null))
    expect(result.current).toEqual({ files: [], status: 'gone' })
    expect(ctl.reads).toEqual([])
  })

  it('is loading, then ready with the descriptors in the order they were shared', async () => {
    const { result } = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    expect(result.current).toEqual({ files: [], status: 'loading' })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.files.map(({ name, size, mimeType }) => ({ name, size, mimeType }))).toEqual([
      { name: 'IMG_1.jpg', size: 10, mimeType: 'image/jpeg' },
      { name: 'plan.pdf', size: 20, mimeType: 'application/pdf' },
    ])
  })

  it('is gone for an inbox that does not exist (released, swept, never written)', async () => {
    const { result } = renderHook(() => useKitSharedFiles('inbox-zzzz-9999'))
    await waitFor(() => expect(result.current.status).toBe('gone'))
    expect(result.current.files).toEqual([])
  })

  it('answers the same handles to a second mount instead of adopting the files twice', async () => {
    const first = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    const second = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(second.result.current.status).toBe('ready'))
    expect(second.result.current.files.map((f) => f.handle)).toEqual(first.result.current.files.map((f) => f.handle))
    expect(ctl.reads).toEqual(['inbox-aaaa-1111'])
  })

  it('hands out handles uploadFile takes unchanged: the upload streams the inbox copy', async () => {
    const { result } = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const handle = result.current.files[1]!.handle
    const answer = await uploadKitFile(handle, { url: 'https://hub/api/up' })
    expect(answer).toMatchObject({ ok: true, status: 201 })
    expect(ctl.uploads).toEqual([{ uri: `${DIR}1.pdf` }])
  })

  it('releases a file with the plugin\'s own release, and deletes the inbox only after the LAST one', async () => {
    const { result } = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const [a, b] = result.current.files
    await act(async () => releaseKitFile(a!.handle))
    expect(ctl.deletedFiles).toEqual([`${DIR}0.jpg`])
    expect(ctl.deletedInboxes).toEqual([])
    await act(async () => releaseKitFile(b!.handle))
    expect(ctl.deletedInboxes).toEqual(['inbox-aaaa-1111'])
  })

  it('a second mount after a partial release sees only the files still held', async () => {
    const first = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    const [a, b] = first.result.current.files
    await act(async () => releaseKitFile(a!.handle))
    const second = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(second.result.current.status).toBe('ready'))
    expect(second.result.current.files.map((f) => f.handle)).toEqual([b!.handle])
  })

  it('a handle that did not come from an inbox never deletes one', async () => {
    const { result } = renderHook(() => useKitSharedFiles('inbox-aaaa-1111'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await releaseKitFile('kit-file-999')
    expect(ctl.deletedInboxes).toEqual([])
  })
})
