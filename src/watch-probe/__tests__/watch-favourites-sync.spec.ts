import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { setItem: vi.fn(() => Promise.resolve()), getItem: vi.fn(() => Promise.resolve(null)) },
}))

import { useCameraFavouritesStore } from '../../store/camera-favourites-store.js'
import { parseAppliedIds } from '../use-watch-favourites-sync.js'
import { createWatchFavouritesSync, isWatchReady, localNamesOf, MAX_APPLIED, parseFavouriteEdit, sameNames } from '../watch-favourites-sync.js'

const edit = (editId: string, deviceId: number, on: boolean, hub = 'hub-a') => ({ kind: 'watch-fav-edit', editId, deviceId, on, hub })

interface Sent {
  ids: number[]
  applied: string[]
  hub: string
}

function setup(stored: Record<string, string[]> = {}) {
  useCameraFavouritesStore.setState({ ids: new Set([10]), hydrated: true, serverId: 'hub-a' })
  const sent: Sent[] = []
  const saved: Record<string, string[]> = {}
  const sync = createWatchFavouritesSync({
    ids: () => useCameraFavouritesStore.getState().ids,
    hub: () => useCameraFavouritesStore.getState().serverId,
    names: () => ({}),
    order: () => [],
    setMember: (id, on) => useCameraFavouritesStore.getState().setMember(id, on),
    send: (ids, applied, hub) => {
      sent.push({ ids: [...ids], applied: [...applied], hub })
      return Promise.resolve(true)
    },
    loadApplied: (hub) => Promise.resolve(stored[hub] ?? []),
    saveApplied: (hub, applied) => {
      saved[hub] = [...applied]
    },
  })
  return { sync, sent, saved }
}

describe('parseFavouriteEdit', () => {
  it('reads a well-formed edit', () => {
    expect(parseFavouriteEdit(edit('e1', 5, true))).toEqual({ editId: 'e1', deviceId: 5, on: true, hub: 'hub-a' })
  })
  it('refuses anything else', () => {
    expect(parseFavouriteEdit(null)).toBeNull()
    expect(parseFavouriteEdit({ ...edit('e1', 5, true), kind: 'watch-pair-result' })).toBeNull()
    expect(parseFavouriteEdit(edit('', 5, true))).toBeNull()
    expect(parseFavouriteEdit(edit('e', -1, true))).toBeNull()
    expect(parseFavouriteEdit({ ...edit('e', 5, true), on: 'yes' })).toBeNull()
  })
})

describe('isWatchReady', () => {
  it('needs a paired watch with the app installed', () => {
    expect(isWatchReady({ kind: 'watch-state', paired: true, installed: true, reachable: false })).toBe(true)
    expect(isWatchReady({ kind: 'watch-state', paired: true, installed: false })).toBe(false)
    expect(isWatchReady({ kind: 'watch-fav-edit' })).toBe(false)
  })
})

describe('parseAppliedIds', () => {
  it('keeps strings only, the last MAX_APPLIED, and degrades to none', () => {
    expect(parseAppliedIds(null)).toEqual([])
    expect(parseAppliedIds('{')).toEqual([])
    expect(parseAppliedIds('["a",1,"","b"]')).toEqual(['a', 'b'])
    const many = Array.from({ length: MAX_APPLIED + 5 }, (_, i) => `e${i}`)
    expect(parseAppliedIds(JSON.stringify(many))).toEqual(many.slice(-MAX_APPLIED))
  })
})

describe('the favourites store holds any device id', () => {
  beforeEach(() => useCameraFavouritesStore.setState({ ids: new Set(), hydrated: true, serverId: null }))

  it('setMember adds a non-camera id and is idempotent', () => {
    const { setMember } = useCameraFavouritesStore.getState()
    setMember(900, true)
    const first = useCameraFavouritesStore.getState().ids
    setMember(900, true)
    expect(useCameraFavouritesStore.getState().ids).toBe(first)
    expect([...first]).toEqual([900])
    setMember(900, false)
    expect(useCameraFavouritesStore.getState().ids.has(900)).toBe(false)
  })
})

describe('createWatchFavouritesSync', () => {
  it('applies a watch edit to the store and sends the list naming the edit and the hub', async () => {
    const { sync, sent, saved } = setup()
    expect(await sync.receive(edit('e1', 77, true))).toBe(true)
    expect([...useCameraFavouritesStore.getState().ids].sort()).toEqual([10, 77])
    const last = sent[sent.length - 1]
    expect(last?.ids.sort()).toEqual([10, 77])
    expect(last?.applied).toEqual(['e1'])
    expect(last?.hub).toBe('hub-a')
    expect(saved['hub-a']).toEqual(['e1'])
  })

  it('applies a redelivered edit once, also after a relaunch', async () => {
    const first = setup()
    await first.sync.receive(edit('e1', 77, true))
    useCameraFavouritesStore.getState().setMember(77, false) // the phone changed its mind
    await first.sync.receive(edit('e1', 77, true)) // the same transfer again
    expect(useCameraFavouritesStore.getState().ids.has(77)).toBe(false)
    // A new launch: the ids come back from storage.
    const relaunched = setup({ 'hub-a': ['e1'] })
    await relaunched.sync.receive(edit('e1', 77, true))
    expect(useCameraFavouritesStore.getState().ids.has(77)).toBe(false)
    expect(relaunched.sent[0]?.applied).toEqual(['e1'])
  })

  it('skips an edit made for another hub and acknowledges it', async () => {
    const { sync, sent } = setup()
    await sync.receive(edit('e9', 55, true, 'hub-b'))
    expect(useCameraFavouritesStore.getState().ids.has(55)).toBe(false)
    expect(sent[sent.length - 1]?.applied).toEqual(['e9'])
    await sync.receive(edit('e10', 56, true, ''))
    expect(useCameraFavouritesStore.getState().ids.has(56)).toBe(false)
  })

  it('sends the list when the watch becomes ready, and ignores other messages', async () => {
    const { sync, sent } = setup()
    expect(await sync.receive({ kind: 'watch-pair-result', pairingId: 'p', outcome: 'paired' })).toBe(false)
    expect(sent).toEqual([])
    expect(await sync.receive({ kind: 'watch-state', paired: true, installed: true, reachable: true })).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.ids).toEqual([10])
  })

  it('an edit removing a device takes it out', async () => {
    const { sync } = setup()
    await sync.receive(edit('e2', 10, false))
    expect(useCameraFavouritesStore.getState().ids.size).toBe(0)
  })

  it('handles edits in arrival order', async () => {
    const { sync } = setup()
    await Promise.all([sync.receive(edit('a', 70, true)), sync.receive(edit('b', 70, false))])
    expect(useCameraFavouritesStore.getState().ids.has(70)).toBe(false)
  })
})

describe('localNamesOf', () => {
  it('keeps only cameras with a rename, keyed by the id as a string', () => {
    expect(localNamesOf({ 5: { localName: 'Garage' }, 6: { hidden: true }, 7: { localName: '  ' }, 8: { localName: ' Porch ' } })).toEqual({
      '5': 'Garage',
      '8': 'Porch',
    })
    expect(localNamesOf({})).toEqual({})
  })
  it('compares by content', () => {
    expect(sameNames({ '5': 'a' }, { '5': 'a' })).toBe(true)
    expect(sameNames({ '5': 'a' }, { '5': 'b' })).toBe(false)
    expect(sameNames({ '5': 'a' }, {})).toBe(false)
  })
})

describe('the list carries the renames', () => {
  it('sends the current names with every list, and push resends after a rename', async () => {
    let names: Record<string, string> = { '10': 'Garage' }
    const sent: Record<string, string>[] = []
    useCameraFavouritesStore.setState({ ids: new Set([10]), hydrated: true, serverId: 'hub-a' })
    const sync = createWatchFavouritesSync({
      ids: () => useCameraFavouritesStore.getState().ids,
      hub: () => useCameraFavouritesStore.getState().serverId,
      names: () => names,
      order: () => [],
      setMember: () => undefined,
      send: (_ids, _applied, _hub, sentNames) => {
        sent.push({ ...sentNames })
        return Promise.resolve(true)
      },
      loadApplied: () => Promise.resolve([]),
      saveApplied: () => undefined,
    })
    await sync.push()
    names = { '10': 'Gate' }
    await sync.push()
    expect(sent).toEqual([{ '10': 'Garage' }, { '10': 'Gate' }])
  })

  it('sends the phone saved camera order with every list', async () => {
    let order: readonly number[] = [3, 1]
    const sent: (readonly number[])[] = []
    useCameraFavouritesStore.setState({ ids: new Set([10]), hydrated: true, serverId: 'hub-a' })
    const sync = createWatchFavouritesSync({
      ids: () => useCameraFavouritesStore.getState().ids,
      hub: () => useCameraFavouritesStore.getState().serverId,
      names: () => ({}),
      order: () => order,
      setMember: () => undefined,
      send: (_ids, _applied, _hub, _names, sentOrder) => {
        sent.push([...sentOrder])
        return Promise.resolve(true)
      },
      loadApplied: () => Promise.resolve([]),
      saveApplied: () => undefined,
    })
    await sync.push()
    order = [1, 3, 2]
    await sync.push()
    expect(sent).toEqual([[3, 1], [1, 3, 2]])
  })
})
