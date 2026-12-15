import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLICK_SWALLOW_MS,
  bindContextMenu,
  createRailDrag,
  type RailDomEvent,
  type RailDragState,
  type RailEventTarget,
} from '../rail-drag-controller.js'
import { useEditAppsStore } from '../edit-apps-store.js'

type Listener = (ev: RailDomEvent) => void

class FakeTarget implements RailEventTarget {
  private readonly listeners = new Map<string, Set<Listener>>()
  addEventListener(type: string, l: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>()
    set.add(l)
    this.listeners.set(type, set)
  }
  removeEventListener(type: string, l: Listener): void {
    this.listeners.get(type)?.delete(l)
  }
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }
  fire(type: string, clientY?: number): { prevented: boolean } {
    const out = { prevented: false }
    const ev: RailDomEvent = { clientY, preventDefault: () => void (out.prevented = true) }
    for (const l of [...(this.listeners.get(type) ?? [])]) l(ev)
    return out
  }
}

const IDS = ['a', 'b', 'c']
function setup() {
  const target = new FakeTarget()
  const drops: Array<[string, number]> = []
  const states: Array<RailDragState | null> = []
  const rail = createRailDrag({
    target,
    getIds: () => IDS,
    onDrop: (id, to) => drops.push([id, to]),
    onChange: (s) => states.push(s),
  })
  IDS.forEach((id, i) => rail.setSlot(id, { y: i * 56, height: 48 }))
  return { target, drops, states, rail }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('a second drag after a reorder (planning#1238)', () => {
  it('lands where the gap is drawn: the slots are read at the press, not remembered from the first layout', () => {
    const target = new FakeTarget()
    const drops: Array<[string, number]> = []
    let ids = ['a', 'b', 'c', 'd']
    // The DOM reorders the entries but never re-lays them out, so the remembered slots stay as first measured.
    const rail = createRailDrag({
      target,
      getIds: () => ids,
      onDrop: (id, to) => drops.push([id, to]),
      onChange: () => undefined,
      measure: (id) => ({ y: ids.indexOf(id) * 56, height: 48 }),
    })
    ;['a', 'b', 'c', 'd'].forEach((id, i) => rail.setSlot(id, { y: i * 56, height: 48 }))
    ids = ['a', 'c', 'd', 'b']
    // b now sits last (y 168); carry it up by two slots: it must land at index 1, between a and c.
    rail.pointerDown('b', { clientY: 192, pointerType: 'mouse', button: 0 })
    target.fire('pointermove', 192 - 112)
    target.fire('pointerup', 192 - 112)
    expect(drops).toEqual([['b', 1]])
  })
})

describe('a mouse drag', () => {
  it('lifts past the threshold and drops on the slot under the pointer', () => {
    const { target, drops, states, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 0 })
    target.fire('pointermove', 26)
    expect(states).toEqual([])
    target.fire('pointermove', 24 + 112)
    expect(states.at(-1)?.id).toBe('a')
    target.fire('pointerup', 24 + 112)
    expect(drops).toEqual([['a', 2]])
    expect(states.at(-1)).toBeNull()
    expect(target.count('pointermove')).toBe(0)
  })
  it('swallows the click that follows, then lets the next one through', () => {
    const { target, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 0 })
    target.fire('pointermove', 80)
    target.fire('pointerup', 80)
    expect(rail.consumedClick()).toBe(true)
    vi.advanceTimersByTime(CLICK_SWALLOW_MS + 1)
    expect(rail.consumedClick()).toBe(false)
  })
  it('a press that never moved selects normally', () => {
    const { target, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 0 })
    target.fire('pointerup', 24)
    expect(rail.consumedClick()).toBe(false)
  })
  it('pointercancel drops nothing', () => {
    const { target, drops, states, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 0 })
    target.fire('pointermove', 140)
    target.fire('pointercancel')
    expect(drops).toEqual([])
    expect(states.at(-1)).toBeNull()
    expect(target.count('pointerup')).toBe(0)
  })
  it('cancels the browser image drag while pressed', () => {
    const { target, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 0 })
    expect(target.fire('dragstart').prevented).toBe(true)
  })
})

describe('what does not start a drag', () => {
  it('a touch pointer', () => {
    const { target, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'touch', button: 0 })
    expect(target.count('pointermove')).toBe(0)
  })
  it('a non-primary button', () => {
    const { target, rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 2 })
    expect(target.count('pointermove')).toBe(0)
  })
})

describe('the long press', () => {
  it('a mouse or pen does not open the sheet by holding, a touch does', () => {
    const { rail } = setup()
    rail.pointerDown('a', { clientY: 24, pointerType: 'mouse', button: 0 })
    expect(rail.allowsLongPress()).toBe(false)
    rail.pointerDown('a', { clientY: 24, pointerType: 'pen', button: 0 })
    expect(rail.allowsLongPress()).toBe(false)
    rail.pointerDown('a', { clientY: 24, pointerType: 'touch', button: 0 })
    expect(rail.allowsLongPress()).toBe(true)
  })
})

describe('contextmenu', () => {
  it('opens the Edit apps sheet in place of the browser menu', () => {
    useEditAppsStore.setState({ open: false })
    const node = new FakeTarget()
    bindContextMenu(node, () => useEditAppsStore.getState().openSheet())
    expect(node.fire('contextmenu').prevented).toBe(true)
    expect(useEditAppsStore.getState().open).toBe(true)
  })
  it('a touch long press that fires it and onLongPress too opens the sheet once', () => {
    const opened: boolean[] = []
    useEditAppsStore.setState({ open: false })
    const unsub = useEditAppsStore.subscribe((s) => opened.push(s.open))
    const node = new FakeTarget()
    bindContextMenu(node, () => useEditAppsStore.getState().openSheet())
    node.fire('contextmenu')
    useEditAppsStore.getState().openSheet()
    unsub()
    expect(opened).toEqual([true])
  })
})
