/**
 * folder-sheet-model — where the folder sheet stands and where "up" leads. Pure.
 *
 * The top of the sheet is what its source starts from — normally the one filesystem top (`/`), and
 * for a node that confines browsing its allowed roots. With exactly one root the sheet opens inside it
 * and that folder is the top; with several (or none) the top is the list of roots itself, which is not
 * a folder and cannot be chosen.
 */
import { parentPath, pathBreadcrumb } from '@dominevo/ui-library/headless'

export type FolderLocation = { readonly kind: 'roots' } | { readonly kind: 'folder'; readonly path: string }

const ROOTS: FolderLocation = { kind: 'roots' }

/** Where the sheet opens: the stored folder when there is one, else the top. */
export function startLocation(value: string, roots: readonly string[]): FolderLocation {
  const stored = value.trim()
  if (stored !== '') return { kind: 'folder', path: stored }
  return topLocation(roots)
}

/** Where a typed path leads; `null` while nothing is typed. The text is taken as written, bar the spaces around it. */
export function typedLocation(text: string): FolderLocation | null {
  const path = text.trim()
  return path === '' ? null : { kind: 'folder', path }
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

export interface FolderCrumb {
  readonly label: string
  readonly path: string
}

/** `path` is `root` or lies under it, with either separator (a Windows node answers `C:\\…`). */
export function isWithinRoot(path: string, root: string): boolean {
  if (path === root) return true
  if (!path.startsWith(root)) return false
  if (/[\\/]$/.test(root)) return true
  const next = path.charAt(root.length)
  return next === '/' || next === '\\'
}

/**
 * The breadcrumb of `path`: it starts AT the root the folder is in and names the folders below it
 * (`/mnt › media › series`; from the filesystem top, `/ › mnt › media`). The roots are whatever the
 * source says the sheet starts from, so the trail never offers a folder above the sheet's own top.
 * A folder under none of them keeps its full trail. Either separator is read (a Windows node).
 */
export function folderCrumbs(path: string, roots: readonly string[]): readonly FolderCrumb[] {
  const full = pathBreadcrumb(path)
  const root = roots.filter((candidate) => isWithinRoot(path, candidate)).reduce<string | null>((longest, candidate) => (longest === null || candidate.length > longest.length ? candidate : longest), null)
  if (root === null) return full
  return [{ label: root, path: root }, ...full.filter((crumb) => crumb.path.length > root.length && isWithinRoot(crumb.path, root))]
}

/**
 * Whether "Choose this folder" may pick `folder`: never while busy, never at the roots list, and never
 * while the typed field is open with a path other than the listed folder — a failed jump leaves the
 * listing on the previous folder, and choosing then would store a folder the field does not show.
 */
export function canChoose(folder: string | null, typed: string | null, busy: boolean): boolean {
  if (folder === null || busy) return false
  if (typed === null) return true
  return typed.trim() === folder
}
