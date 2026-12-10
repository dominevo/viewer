/**
 * folder-sheet-model — where the folder sheet stands and where "up" leads. Pure.
 *
 * The top of the sheet is the node's suggested roots: with exactly one root the sheet opens inside it
 * and that folder is the top; with several (or none) the top is the list of roots itself, which is not
 * a folder and cannot be chosen.
 */
import { parentPath } from '@dominevo/ui-library/headless'

export type FolderLocation = { readonly kind: 'roots' } | { readonly kind: 'folder'; readonly path: string }

const ROOTS: FolderLocation = { kind: 'roots' }

/** Where the sheet opens: the stored folder when there is one, else the top. */
export function startLocation(value: string, roots: readonly string[]): FolderLocation {
  const stored = value.trim()
  if (stored !== '') return { kind: 'folder', path: stored }
  return topLocation(roots)
}

export function topLocation(roots: readonly string[]): FolderLocation {
  const only = roots.length === 1 ? roots[0] : undefined
  return only === undefined ? ROOTS : { kind: 'folder', path: only }
}

/** Where ".." leads from `path`; `null` at the top, where there is no ".." row. */
export function upLocation(path: string, roots: readonly string[]): FolderLocation | null {
  if (roots.includes(path)) return roots.length === 1 ? null : ROOTS
  const parent = parentPath(path)
  if (parent === path) return roots.length === 1 ? null : ROOTS
  return { kind: 'folder', path: parent }
}
