/**
 * wall-save-as-grid — "Save as grid" for a grid the Wall derived (Favourites,
 * Motion, a zone, All) or the operator assembled ad hoc.
 *
 * The members are copied as they are NOW into a new own grid, and the Wall
 * moves its selection to it (`g:<id>`), so the operator lands on the grid that
 * is theirs and can rename it in the builder. Pure over the two store
 * writers: nothing here reads a store.
 */
import { ownGridKey, type WallGridKey } from './wall-grids.js'

export interface SaveAsGridInput {
  readonly name: string
  readonly defaultName: string
  readonly serverId: string
  readonly cameraIds: readonly number[]
  readonly createGrid: (name: string, defaultName: string, serverId: string) => string
  readonly setGridCameras: (id: string, cameraIds: readonly number[]) => void
}

export interface SavedGrid {
  readonly id: string
  /** The Wall key to select. */
  readonly key: WallGridKey
}

export function saveWallGridAs(input: SaveAsGridInput): SavedGrid {
  const id = input.createGrid(input.name, input.defaultName, input.serverId)
  input.setGridCameras(id, [...input.cameraIds])
  return { id, key: ownGridKey(id) }
}
