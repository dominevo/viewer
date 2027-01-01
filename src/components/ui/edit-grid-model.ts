/** edit-grid-model — the whole steps of `EditGrid`: what a screen reader's action and an arrow key ask for. Pure. */

/** One step of a tile: where it goes, or how it grows (negative: smaller). */
export interface EditGridStep {
  readonly kind: 'move' | 'resize'
  readonly dx: number
  readonly dy: number
}

export interface EditGridAction extends EditGridStep {
  /** The name of the accessibility action. */
  readonly name: string
  /** The key of its text. */
  readonly key: string
}

export const EDIT_GRID_ACTIONS: readonly EditGridAction[] = [
  { name: 'moveLeft', key: 'v2.kit.editGrid.moveLeft', kind: 'move', dx: -1, dy: 0 },
  { name: 'moveRight', key: 'v2.kit.editGrid.moveRight', kind: 'move', dx: 1, dy: 0 },
  { name: 'moveUp', key: 'v2.kit.editGrid.moveUp', kind: 'move', dx: 0, dy: -1 },
  { name: 'moveDown', key: 'v2.kit.editGrid.moveDown', kind: 'move', dx: 0, dy: 1 },
  { name: 'wider', key: 'v2.kit.editGrid.wider', kind: 'resize', dx: 1, dy: 0 },
  { name: 'narrower', key: 'v2.kit.editGrid.narrower', kind: 'resize', dx: -1, dy: 0 },
  { name: 'taller', key: 'v2.kit.editGrid.taller', kind: 'resize', dx: 0, dy: 1 },
  { name: 'shorter', key: 'v2.kit.editGrid.shorter', kind: 'resize', dx: 0, dy: -1 },
]

export function stepOfAction(name: string): EditGridStep | null {
  const found = EDIT_GRID_ACTIONS.find((one) => one.name === name)
  return found === undefined ? null : { kind: found.kind, dx: found.dx, dy: found.dy }
}

const ARROWS: Readonly<Record<string, { readonly dx: number; readonly dy: number }>> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
}

/** An arrow moves; with Shift it stretches. Any other key is not a step. */
export function stepOfKey(key: string, shift: boolean): EditGridStep | null {
  const arrow = ARROWS[key]
  return arrow === undefined ? null : { kind: shift ? 'resize' : 'move', ...arrow }
}
