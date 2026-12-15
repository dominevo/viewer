/**
 * kit-drop-zone-model — the drag-over state of a drop zone, and the DOM wiring, without React.
 *
 * `dragenter`/`dragleave` fire for every child the pointer crosses, so a boolean flickers; a depth
 * counter is the state. Only a drag that carries files counts (dragging a text selection over the
 * list must not light the zone).
 */
export interface DropZoneState {
  readonly depth: number
}

export const DROP_ZONE_IDLE: DropZoneState = { depth: 0 }

export type DropZoneAction = 'enter' | 'leave' | 'drop'

export function reduceDropZone(state: DropZoneState, action: DropZoneAction): DropZoneState {
  if (action === 'drop') return DROP_ZONE_IDLE
  return { depth: Math.max(0, state.depth + (action === 'enter' ? 1 : -1)) }
}

export function isDragOver(state: DropZoneState): boolean {
  return state.depth > 0
}

/** Does this drag carry files? */
export function carriesFiles(transfer: DataTransfer | null): boolean {
  return transfer !== null && Array.from(transfer.types).includes('Files')
}

export interface DropZoneHandlers {
  readonly onAction: (action: DropZoneAction) => void
  readonly onFiles: (files: File[]) => void
}

/** Wires the four drag events on one element; returns the cleanup. */
export function attachDropZone(element: HTMLElement, handlers: DropZoneHandlers): () => void {
  const enter = (event: DragEvent): void => {
    if (!carriesFiles(event.dataTransfer)) return
    event.preventDefault()
    handlers.onAction('enter')
  }
  const over = (event: DragEvent): void => {
    // Without this the browser opens the file instead of dropping it.
    if (carriesFiles(event.dataTransfer)) event.preventDefault()
  }
  const leave = (event: DragEvent): void => {
    if (carriesFiles(event.dataTransfer)) handlers.onAction('leave')
  }
  const drop = (event: DragEvent): void => {
    if (!carriesFiles(event.dataTransfer)) return
    event.preventDefault()
    handlers.onAction('drop')
    handlers.onFiles(Array.from(event.dataTransfer?.files ?? []))
  }
  element.addEventListener('dragenter', enter)
  element.addEventListener('dragover', over)
  element.addEventListener('dragleave', leave)
  element.addEventListener('drop', drop)
  return () => {
    element.removeEventListener('dragenter', enter)
    element.removeEventListener('dragover', over)
    element.removeEventListener('dragleave', leave)
    element.removeEventListener('drop', drop)
  }
}
