import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHubDocument } from '../hub-document.js'

const disk = vi.hoisted(() => ({ values: new Map<string, string>(), failRead: false, failWrite: false }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (disk.failRead) throw new Error('locked')
      return disk.values.get(key) ?? null
    },
    setItem: async (key: string, value: string) => {
      if (disk.failWrite) throw new Error('full')
      disk.values.set(key, value)
    },
    removeItem: async (key: string) => {
      if (disk.failWrite) throw new Error('full')
      disk.values.delete(key)
    },
  },
}))
vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../store/server-scope.js', () => ({ scopedStorageKey: (base: string, serverId: string) => `${base}@${serverId}` }))

const list = () => createHubDocument<readonly number[]>('doc', (raw) => (Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number') : []))
const put = (value: number) => (current: readonly number[]) => (current.includes(value) ? current : [...current, value])

beforeEach(() => {
  disk.values.clear()
  disk.failRead = false
  disk.failWrite = false
})

describe('a document per hub', () => {
  it('changes made at once all land, each hub on its own', async () => {
    const doc = list()
    await Promise.all([doc.update('a', put(1)), doc.update('a', put(2)), doc.update('b', put(3))])
    expect([disk.values.get('doc@a'), disk.values.get('doc@b')]).toEqual(['[1,2]', '[3]'])
  })
  it('a disk that cannot be read is not an empty one: nothing is overwritten', async () => {
    disk.values.set('doc@a', '[1]')
    disk.failRead = true
    const doc = list()
    await expect(doc.update('a', put(2))).rejects.toThrow('locked')
    disk.failRead = false
    expect(await doc.update('a', put(2))).toEqual([1, 2])
  })
  it('after a write that failed, the same change again is written, not taken for done', async () => {
    disk.failWrite = true
    const doc = list()
    await expect(doc.update('a', put(1))).rejects.toThrow('full')
    disk.failWrite = false
    await doc.update('a', put(1))
    expect(disk.values.get('doc@a')).toBe('[1]')
  })
  it('cleared, it is gone from the disk AND from memory, even when it cannot be read', async () => {
    const doc = list()
    await doc.update('a', put(1))
    await doc.clear('a', [])
    expect(disk.values.has('doc@a')).toBe(false)
    expect(await doc.update('a', put(2))).toEqual([2])

    const unread = list()
    disk.failRead = true
    await unread.clear('a', [])
    expect(disk.values.has('doc@a')).toBe(false)
    expect(await unread.read('a')).toEqual([])
  })
  it('a clear that could not delete says so, and memory is empty all the same', async () => {
    const doc = list()
    await doc.update('a', put(1))
    disk.failWrite = true
    await expect(doc.clear('a', [])).rejects.toThrow('full')
    expect(await doc.read('a')).toEqual([])
  })
})
