/**
 * save-slot — how a Save / Discard pair drawn anywhere inside a screen scroller reaches the fixed place under it
 * (planning#1801). The scroller owns a `SaveSlotStore` and draws the one bar; a form registers what it would have drawn.
 * Inside a modal window there is no slot, and a bar stays where it was put.
 */
import React, { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { Platform, StyleSheet, View, type ViewInstance } from 'react-native'

import { combineSaveEntries, sameSaveEntry, type SaveEntry } from './save-slot-model.js'

export interface SaveActions {
  readonly onSave: () => void
  readonly onDiscard: () => void
}

/** Asks a form's place whether it is shown NOW; `answer` may come at once, later or never. */
export type AskShown = (answer: (shown: boolean) => void) => void

/** How long a press waits for that answer before it acts on the last one. */
const ASK_TIMEOUT_MS = 200

interface Held {
  readonly view: SaveEntry
  /** Read at the press: a form hands new callbacks at every render. */
  readonly actions: React.RefObject<SaveActions>
  readonly ask: AskShown | undefined
}

export class SaveSlotStore {
  private readonly held = new Map<string, Held>()
  private readonly listeners = new Set<() => void>()
  private view: SaveEntry | null = null
  private readonly probes = new Set<() => void>()
  /** Forms a press is waiting on: a second press adds nothing to them. */
  private readonly asking = new Set<string>()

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

  set(id: string, view: SaveEntry, actions: React.RefObject<SaveActions>, ask?: AskShown): void {
    this.held.set(id, { view, actions, ask })
    this.emit()
  }

  remove(id: string): void {
    if (this.held.delete(id)) this.emit()
  }

  readonly save = (): void => this.press((actions) => actions.onSave(), (view) => !view.saving)

  readonly discard = (): void => this.press((actions) => actions.onDiscard(), () => true)

  private press(run: (actions: SaveActions) => void, ready: (view: SaveEntry) => boolean): void {
    // Taken first: a press can withdraw the very form it acts on.
    const taken = [...this.held].filter(([id, { view }]) => view.dirty && ready(view) && !this.asking.has(id))
    for (const [id, held] of taken) {
      const actions = held.actions.current
      if (actions !== null) this.whenShown(id, held.ask, () => run(actions))
    }
  }

  /** Runs `act` once, unless the form's place answers that it is hidden; with no answer in time, it runs. */
  private whenShown(id: string, ask: AskShown | undefined, act: () => void): void {
    if (ask === undefined) {
      act()
      return
    }
    this.asking.add(id)
    let settled = false
    const settle = (shown: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      this.asking.delete(id)
      if (shown) act()
    }
    const timer = setTimeout(() => settle(true), ASK_TIMEOUT_MS)
    ask(settle)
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
export function useSaveSlotEntry(store: SaveSlotStore | null, entry: SaveEntry | null, actions: SaveActions, ask?: AskShown): void {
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
    else store.set(id, { pending, dirty, saving, invalid, ...(message === undefined ? {} : { message }), ...(testID === undefined ? {} : { testID }) }, latest, ask)
  }, [store, id, present, pending, message, dirty, saving, invalid, testID, ask])
  useLayoutEffect(() => () => store?.remove(id), [store, id])
}

export interface SaveBarEntryProps extends SaveEntry, SaveActions {
  readonly store: SaveSlotStore
}

/**
 * Stands where a bar would have been drawn. It takes no room, and it tells a hidden part of a page from a shown one:
 * its one pixel of width is its own, whatever the box around it, so it has none only under `display: 'none'`. The web
 * says so with a layout event. A device sends none there, so it is asked with a measure: after each render of the form,
 * at each change of the content, and again before a press acts.
 */
export function SaveBarEntry({ store, onSave, onDiscard, ...entry }: SaveBarEntryProps): React.JSX.Element {
  const [hidden, setHidden] = useState(false)
  const probe = useRef<ViewInstance>(null)
  // Only a change is told: a measure follows every render, and telling the same again would never end.
  const said = useRef(false)
  const found = useCallback((width: number): void => {
    const now = width === 0
    if (now === said.current) return
    said.current = now
    setHidden(now)
  }, [])
  const ask = useCallback<AskShown>(
    (answer) =>
      probe.current?.measure((_x, _y, width) => {
        found(width)
        answer(width > 0)
      }),
    [found],
  )
  const onDevice = Platform.OS !== 'web'
  useSaveSlotEntry(store, hidden ? null : entry, { onSave, onDiscard }, onDevice ? ask : undefined)
  useLayoutEffect(() => {
    if (onDevice) ask(() => undefined)
  })
  useLayoutEffect(() => (onDevice ? store.watch(() => ask(() => undefined)) : undefined), [store, onDevice, ask])
  return <View ref={probe} testID="save-slot-probe" pointerEvents="none" style={styles.probe} onLayout={(event) => found(event.nativeEvent.layout.width)} />
}

/** The slot around, for a form that registers by itself. */
export function useSaveSlot(): SaveSlotStore | null {
  return useContext(SaveSlotContext)
}

const styles = StyleSheet.create({
  // Out of the flow, so a `gap` around it counts nothing; a width of its own, never its parent's.
  probe: { position: 'absolute', width: 1, height: 0 },
})
