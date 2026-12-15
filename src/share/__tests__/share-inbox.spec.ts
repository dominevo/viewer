/**
 * share-inbox over an in-memory file system (the Android layout: `<cache>/shared-inbox/<id>/`), so the real
 * reading, deleting and sweeping code runs; only the disk is fake.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fsys = vi.hoisted(() => ({
  files: new Map<string, string>(),
  /** Directory uri (with trailing slash) → modificationTime in SECONDS, as the platform reports it. */
  dirs: new Map<string, number>(),
}))

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('../share-native.js', () => ({ appGroupUrl: () => null }))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  readAsStringAsync: async (uri: string) => {
    const text = fsys.files.get(uri)
    if (text === undefined) throw new Error('ENOENT')
    return text
  },
  getInfoAsync: async (uri: string) => {
    if (fsys.files.has(uri)) return { exists: true, isDirectory: false, size: fsys.files.get(uri)!.length, uri }
    const mtime = fsys.dirs.get(uri)
    return mtime === undefined ? { exists: false, isDirectory: false, uri } : { exists: true, isDirectory: true, modificationTime: mtime, uri }
  },
  readDirectoryAsync: async (uri: string) => {
    if (![...fsys.dirs.keys()].some((d) => d.startsWith(uri)) && uri !== 'file:///cache/shared-inbox/') throw new Error('ENOENT')
    return [...fsys.dirs.keys()].filter((d) => d.startsWith(uri) && d !== uri).map((d) => d.slice(uri.length).replace(/\/$/, ''))
  },
  deleteAsync: async (uri: string) => {
    for (const key of [...fsys.files.keys()]) if (key.startsWith(uri)) fsys.files.delete(key)
    for (const key of [...fsys.dirs.keys()]) if (key.startsWith(uri)) fsys.dirs.delete(key)
  },
}))

import { deleteInbox, purgeExpiredInboxes, readInbox } from '../share-inbox.js'

const ROOT = 'file:///cache/shared-inbox/'
const ID = 'aaaa1111-bbbb'
const NOW_MS = 1_800_000_000_000

function seed(id: string, files: { file: string; name: string; size?: number }[], mtimeSeconds: number, present = files.map((f) => f.file)): void {
  const dir = `${ROOT}${id}/`
  fsys.dirs.set(dir, mtimeSeconds)
  fsys.files.set(`${dir}manifest.json`, JSON.stringify({ files }))
  for (const file of present) fsys.files.set(`${dir}${file}`, 'x'.repeat(5))
}

beforeEach(() => {
  fsys.files.clear()
  fsys.dirs.clear()
})

describe('readInbox', () => {
  it('returns the files that exist, with their uri, and fills a missing size from the disk', async () => {
    seed(ID, [{ file: '0.txt', name: 'a.txt' }, { file: '1.txt', name: 'b.txt', size: 9 }, { file: '2.txt', name: 'lost.txt' }], 1, ['0.txt', '1.txt'])
    const files = await readInbox(ID)
    expect(files?.map((f) => [f.name, f.size, f.uri])).toEqual([
      ['a.txt', 5, `${ROOT}${ID}/0.txt`],
      ['b.txt', 9, `${ROOT}${ID}/1.txt`],
    ])
  })

  it('is null for a missing inbox, an unreadable manifest, no surviving file, or an id that is a path', async () => {
    expect(await readInbox(ID)).toBeNull()
    seed(ID, [{ file: '0.txt', name: 'a' }], 1, [])
    expect(await readInbox(ID)).toBeNull()
    expect(await readInbox('../escape-1234')).toBeNull()
  })
})

describe('deleteInbox', () => {
  it('removes the folder with its files, and only that folder', async () => {
    seed(ID, [{ file: '0.txt', name: 'a' }], 1)
    seed('cccc3333-dddd', [{ file: '0.txt', name: 'b' }], 1)
    await deleteInbox(ID)
    expect(await readInbox(ID)).toBeNull()
    expect(await readInbox('cccc3333-dddd')).not.toBeNull()
  })
})

describe('purgeExpiredInboxes', () => {
  it('deletes inboxes older than 24 h and keeps newer ones: modificationTime is SECONDS', async () => {
    seed('old00000-1111', [{ file: '0.txt', name: 'a' }], NOW_MS / 1000 - 25 * 3600)
    seed('new00000-2222', [{ file: '0.txt', name: 'b' }], NOW_MS / 1000 - 23 * 3600)
    await purgeExpiredInboxes(NOW_MS)
    expect(await readInbox('old00000-1111')).toBeNull()
    expect(await readInbox('new00000-2222')).not.toBeNull()
  })

  it('does nothing, without throwing, when there is no inbox folder', async () => {
    await expect(purgeExpiredInboxes(NOW_MS)).resolves.toBeUndefined()
  })
})
