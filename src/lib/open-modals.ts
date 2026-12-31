/**
 * open-modals — the names of the modal windows mounted and visible right now, for the touch census (planning#1777).
 * No single place knew: each frame that draws a Modal says so here. Names are the frame's own, never a title.
 */
import { useEffect } from 'react'
import { Platform } from 'react-native'

const open = new Map<number, string>()
let nextId = 0

/** Says a modal is up; the returned function says it is gone. */
export function setModalOpen(name: string): () => void {
  nextId += 1
  const id = nextId
  open.set(id, name)
  return () => {
    open.delete(id)
  }
}

export function openModalNames(): readonly string[] {
  return [...open.values()]
}

/** A modal frame's line in the registry. Nothing on the web. */
export function useOpenModalName(name: string, visible: boolean): void {
  useEffect(() => {
    if (!visible || Platform.OS === 'web') return undefined
    return setModalOpen(name)
  }, [name, visible])
}
