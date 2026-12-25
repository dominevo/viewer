/** The record of the one batch the system was asked to upload (planning#1317), on the real trail document. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mayHandOver } from '../outstanding-upload.js'
import { EMPTY_TRAIL, nextBatch, parseTrail, REPORT_MAX_FIXES } from '../trail.js'

const START = 1_800_000_000_000
const world = vi.hoisted(() => ({ disk: new Map<string, string>(), full: false }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => world.disk.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (world.full) throw new Error('full')
      world.disk.set(key, value)
    },
    removeItem: async (key: string) => void world.disk.delete(key),
  },
}))
vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const fixes = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ latitude: 10, longitude: 20, fixAt: START + from + i }))
const times = (list: readonly { readonly fixAt: number }[]): number[] => list.map((fix) => fix.fixAt - START)

/** A new process: only the disk is left. */
async function trail(deviceId = 7) {
  vi.resetModules()
  const { trailFor } = await import('../trail-store.js')
  return trailFor('hub-a', deviceId, () => undefined)
}

beforeEach(() => {
  vi.setSystemTime(START + 10_000)
  world.disk.clear()
  world.full = false
})

describe('one outstanding upload', () => {
  it('is on disk with the keys of its batch, and survives the process', async () => {
    const port = await trail()
    const batch = nextBatch(await port.add(fixes(0, 3)))
    expect((await port.uploadBegun('u1', batch)).upload).toMatchObject({ state: 'outstanding', uploadId: 'u1' })
    const after = await (await trail()).read()
    expect(after.upload).toMatchObject({ state: 'outstanding', uploadId: 'u1' })
    expect(after.fixes).toHaveLength(3)
    expect(mayHandOver(after)).toBe(false)
  })

  it('that could not be written is not begun', async () => {
    const port = await trail()
    const batch = nextBatch(await port.add(fixes(0, 1)))
    world.full = true
    await expect(port.uploadBegun('u1', batch)).rejects.toThrow('full')
  })

  it('a second one is not begun beside it', async () => {
    const port = await trail()
    const batch = nextBatch(await port.add(fixes(0, 1)))
    await port.uploadBegun('u1', batch)
    expect((await port.uploadBegun('u2', batch)).upload).toMatchObject({ uploadId: 'u1' })
  })

  it('accepted: exactly its positions leave; what arrived meanwhile stays, also an older one', async () => {
    const port = await trail()
    await port.uploadBegun('u1', nextBatch(await port.add(fixes(100, 2))))
    await port.add([...fixes(50, 1), ...fixes(200, 1)])
    const after = await (await trail()).uploadEnded('u1', 'accepted')
    expect(times(after.fixes)).toEqual([50, 200])
    expect(after.upload).toBeNull()
  })

  it('an answer with the wrong id changes nothing', async () => {
    const port = await trail()
    const before = await port.uploadBegun('u1', nextBatch(await port.add(fixes(0, 2))))
    expect(await port.uploadEnded('u0', 'accepted')).toEqual(before)
  })

  it('a late duplicate of an answer already applied changes nothing', async () => {
    const port = await trail()
    await port.uploadBegun('u1', nextBatch(await port.add(fixes(0, 1))))
    await port.uploadEnded('u1', 'accepted')
    await port.add(fixes(0, 1))
    expect(times((await port.uploadEnded('u1', 'accepted')).fixes)).toEqual([0])
  })

  it('gone without an answer: every position stays and another one may begin', async () => {
    const port = await trail()
    await port.uploadBegun('u1', nextBatch(await port.add(fixes(0, 2))))
    const after = await port.uploadEnded('u1', 'gone')
    expect([times(after.fixes), after.upload, mayHandOver(after)]).toEqual([[0, 1], null, true])
  })

  it('refused by the hub: every position stays, and none is handed over again until the hub took a report', async () => {
    const port = await trail()
    await port.uploadBegun('u1', nextBatch(await port.add(fixes(0, 2))))
    const after = await port.uploadEnded('u1', 'refused')
    expect([times(after.fixes), mayHandOver(after)]).toEqual([[0, 1], false])
    expect(mayHandOver(await (await trail()).read())).toBe(false)
    await port.accepted({ fixes: fixes(0, 1), alone: false })
    expect(mayHandOver(await port.read())).toBe(true)
  })

  it('more than one batch: the uploads go oldest first and lose nothing', async () => {
    const port = await trail()
    const all = await port.add(fixes(0, REPORT_MAX_FIXES + 3))
    await port.uploadBegun('u1', nextBatch(all))
    const rest = await port.uploadEnded('u1', 'accepted')
    expect(times(nextBatch(rest).fixes)).toEqual([500, 501, 502])
  })

  it('another registration of this phone does not inherit it', async () => {
    const port = await trail()
    await port.uploadBegun('u1', nextBatch(await port.add(fixes(0, 1))))
    expect(await (await trail(8)).read()).toMatchObject({ fixes: [], upload: null })
  })
})

describe('what may be handed over', () => {
  it('nothing from an empty trail, nor while a malformed position is looked for', () => {
    expect(mayHandOver(EMPTY_TRAIL)).toBe(false)
    expect(mayHandOver({ ...EMPTY_TRAIL, fixes: fixes(0, 4), limit: 2 })).toBe(false)
    expect(mayHandOver({ ...EMPTY_TRAIL, fixes: fixes(0, 4) })).toBe(true)
  })

  it.each([[{ state: 'outstanding', uploadId: '', keys: [] }], [{ state: 'outstanding', uploadId: 'u', keys: 'k' }], [{ state: 'odd' }], ['u1']])(
    'a damaged record is none: %j',
    (upload) => expect(parseTrail({ deviceId: 7, fixes: [], limit: null, upload }).upload).toBeNull(),
  )
})
