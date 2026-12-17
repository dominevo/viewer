import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { setItem: vi.fn(() => Promise.resolve()), getItem: vi.fn(() => Promise.resolve(null)) },
}))

import { useCameraFavouritesStore } from '../../store/camera-favourites-store.js'
import { createWatchFavouritesSync, parseFavouriteEdit } from '../watch-favourites-sync.js'

const edit = (editId: string, deviceId: number, on: boolean) => ({ kind: 'watch-fav-edit', editId, deviceId, on })

function setup() {
  useCameraFavouritesStore.setState({ ids: new Set([10]), hydrated: true, serverId: null })
  const sent: { ids: number[]; applied: string[] }[] = []
  const sync = createWatchFavouritesSync({
    ids: () => useCameraFavouritesStore.getState().ids,
    setMember: (id, on) => useCameraFavouritesStore.getState().setMember(id, on),
    send: (ids, applied) => {
      sent.push({ ids: [...ids], applied: [...applied] })
      return Promise.resolve(true)
    },
  })
  return { sync, sent }
}

describe('parseFavouriteEdit', () => {
  it('reads a well-formed edit', () => {
    expect(parseFavouriteEdit(edit('e1', 5, true))).toEqual({ editId: 'e1', deviceId: 5, on: true })
  })
  it('refuses anything else', () => {
    expect(parseFavouriteEdit(null)).toBeNull()
    expect(parseFavouriteEdit({ ...edit('e1', 5, true), kind: 'watch-pair-result' })).toBeNull()
    expect(parseFavouriteEdit(edit('', 5, true))).toBeNull()
    expect(parseFavouriteEdit(edit('e', -1, true))).toBeNull()
    expect(parseFavouriteEdit({ ...edit('e', 5, true), on: 'yes' })).toBeNull()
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
  it('applies a watch edit to the store and sends the list naming the edit', () => {
    const { sync, sent } = setup()
    expect(sync.receive(edit('e1', 77, true))).toBe(true)
    expect([...useCameraFavouritesStore.getState().ids].sort()).toEqual([10, 77])
    const last = sent[sent.length - 1]
    expect(last?.ids.sort()).toEqual([10, 77])
    expect(last?.applied).toEqual(['e1'])
  })

  it('applies a redelivered edit once', () => {
    const { sync } = setup()
    sync.receive(edit('e1', 77, true))
    useCameraFavouritesStore.getState().setMember(77, false) // the phone changed its mind
    sync.receive(edit('e1', 77, true)) // the same transfer again
    expect(useCameraFavouritesStore.getState().ids.has(77)).toBe(false)
  })

  it('ignores a message that is not an edit and sends nothing', () => {
    const { sync, sent } = setup()
    expect(sync.receive({ kind: 'watch-pair-result', pairingId: 'p', outcome: 'paired' })).toBe(false)
    expect(sent).toEqual([])
  })

  it('an edit removing a device takes it out', () => {
    const { sync } = setup()
    sync.receive(edit('e2', 10, false))
    expect(useCameraFavouritesStore.getState().ids.size).toBe(0)
  })
})
