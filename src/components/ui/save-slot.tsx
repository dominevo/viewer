/**
 * save-slot — how a Save / Discard pair drawn anywhere inside a screen scroller reaches the fixed place under it
 * (planning#1801). The scroller owns a `SaveSlotStore` and draws the one bar; a form registers what it would have drawn.
 * Inside a modal window there is no slot, and a bar stays where it was put.
 */
import React, { createContext, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { Platform, StyleSheet, View, type ViewInstance } from 'react-native'

import { combineSaveEntries, sameSaveEntry, type SaveEntry } from './save-slot-model.js'

export interface SaveActions {
  readonly onSave: () => void
  readonly onDiscard: () => void
}

interface Held {
  readonly view: SaveEntry
  /** Read at the press: a form hands new callbacks at every render. */
  readonly actions: React.RefObject<SaveActions>
}

export class SaveSlotStore {
  private readonly held = new Map<string, Held>()
  private readonly listeners = new Set<() => void>()
  private view: SaveEntry | null = null
  private readonly probes = new Set<() => void>()

  /** A part of the page may have been hidden or shown: `probe` is asked again at each change of the content. */
  readonly watch = (probe: () => void): (() => void) => {
    this.probes.add(probe)
    return () => {
      this.probes.delete(probe)
    }
  }

  readonly remeasure = (): void => {
    for (const probe of this.probes) probe()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly read = (): SaveEntry | null => this.view

  set(id: string, view: SaveEntry, actions: React.RefObject<SaveActions>): void {
    this.held.set(id, { view, actions })
    this.emit()
  }

  remove(id: string): void {
    if (this.held.delete(id)) this.emit()
  }

  readonly save = (): void => this.press((actions) => actions.onSave(), (view) => !view.saving)

  readonly discard = (): void => this.press((actions) => actions.onDiscard(), () => true)

  private press(run: (actions: SaveActions) => void, ready: (view: SaveEntry) => boolean): void {
    // Taken first: a press can withdraw the very form it acts on.
    const taken = [...this.held.values()].filter(({ view }) => view.dirty && ready(view)).map(({ actions }) => actions.current)
    for (const actions of taken) if (actions !== null) run(actions)
  }

  private emit(): void {
    const next = combineSaveEntries([...this.held.values()].map(({ view }) => view))
    if (sameSaveEntry(next, this.view)) return
    this.view = next
    for (const listener of this.listeners) listener()
  }
}

/** The slot of the screen scroller around; `null` with none, and inside a modal window. */
export const SaveSlotContext = createContext<SaveSlotStore | null>(null)
/** True inside a modal window: a screen scroller there opens no slot. */
export const ModalSurfaceContext = createContext(false)

/** What a modal window puts around its content: the page behind it takes nothing from here. */
export function ModalSurface({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
  return (
    <ModalSurfaceContext.Provider value>
      <SaveSlotContext.Provider value={null}>{children}</SaveSlotContext.Provider>
    </ModalSurfaceContext.Provider>
  )
}

/** Keeps `entry` registered with `store` while mounted; `null` registers nothing. */
export function useSaveSlotEntry(store: SaveSlotStore | null, entry: SaveEntry | null, actions: SaveActions): void {
  const id = useId()
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  const present = entry !== null
  const pending = entry?.pending ?? null
  const message = entry?.message
  const dirty = entry?.dirty ?? false
  const saving = entry?.saving ?? false
  const invalid = entry?.invalid ?? false
  const testID = entry?.testID
  useLayoutEffect(() => {
    if (store === null) return
    if (!present) store.remove(id)
    else store.set(id, { pending, dirty, saving, invalid, ...(message === undefined ? {} : { message }), ...(testID === undefined ? {} : { testID }) }, latest)
  }, [store, id, present, pending, message, dirty, saving, invalid, testID])
  useLayoutEffect(() => () => store?.remove(id), [store, id])
}

export interface SaveBarEntryProps extends SaveEntry, SaveActions {
  readonly store: SaveSlotStore
}

/**
 * Stands where a bar would have been drawn. It takes no room, and it tells a hidden part of a page from a shown one: a
 * box under `display: 'none'` has no width, and its bar must not be offered on what shows instead. The web says so with
 * a layout event; a device sends none there, so it is asked with a measure.
 */
export function SaveBarEntry({ store, onSave, onDiscard, ...entry }: SaveBarEntryProps): React.JSX.Element {
  const [hidden, setHidden] = useState(false)
  useSaveSlotEntry(store, hidden ? null : entry, { onSave, onDiscard })
  const probe = useRef<ViewInstance>(null)
  useLayoutEffect(() => {
    if (Platform.OS === 'web') return undefined
    return store.watch(() => probe.current?.measure((_x, _y, width) => setHidden(width === 0)))
  }, [store])
  return <View ref={probe} testID="save-slot-probe" pointerEvents="none" style={styles.probe} onLayout={(event) => setHidden(event.nativeEvent.layout.width === 0)} />
}

/** The slot around, for a form that registers by itself. */
export function useSaveSlot(): SaveSlotStore | null {
  return useContext(SaveSlotContext)
}

const styles = StyleSheet.create({
  // Out of the flow, so a `gap` around it counts nothing.
  probe: { position: 'absolute', left: 0, right: 0, height: 0 },
})
