/**
 * The import graph of the app: who needs whom when it runs, on any platform.
 * A platform file (`x.web.tsx`) counts beside the plain one, so one import can have several targets.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

import { resolveOwn } from '../camera-proof/viewer-resolve.mjs'
import { valueImports } from '../lib/value-imports.mjs'
import { APP_ENTRY, CAMERA_CONTRIBUTIONS, isCameraFile, isCameraRoute, isEntry } from './line.mjs'

const PLATFORMS = ['ios', 'android', 'web']
const SOURCE = /\.tsx?$/
const NOT_APP = /(^|\/)(__tests__|__mocks__|testing)\/|\.(spec|test)\.tsx?$|\.d\.ts$|^app\/dev\//

/** Every source the app may ship, relative to the root. Tests and the developer's own routes are not the app. */
export function appSources(root) {
  const sources = ['app', 'src', 'shared'].filter((dir) => existsSync(join(root, dir))).flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((name) => `${dir}/${name.split(sep).join('/')}`),
  ).filter((file) => SOURCE.test(file) && !NOT_APP.test(file))
  return [...(existsSync(join(root, APP_ENTRY)) ? [APP_ENTRY] : []), ...sources].sort()
}

/** file → the files of ours it needs when it runs. */
export function importGraph(root) {
  const files = appSources(root)
  const known = new Set(files)
  const resolved = new Map()
  const targetsOf = (file, specifier) => {
    const key = `${dirname(file)}\n${specifier}`
    if (!resolved.has(key)) {
      const found = PLATFORMS.map((platform) => resolveOwn(root, join(root, file), specifier, platform)).filter((target) => target !== null)
      resolved.set(key, found.map((target) => relative(root, target).split(sep).join('/')).filter((target) => known.has(target)))
    }
    return resolved.get(key)
  }
  return new Map(files.map((file) => {
    const specifiers = valueImports(file, readFileSync(join(root, file), 'utf8')).filter((s) => s.startsWith('.'))
    return [file, [...new Set(specifiers.flatMap((s) => targetsOf(file, s)))].filter((target) => target !== file).sort()]
  }))
}

/** Every file these entries reach, themselves included. */
export function reachedFrom(graph, entries) {
  const reached = new Set()
  const queue = [...entries]
  while (queue.length > 0) {
    const file = queue.pop()
    if (reached.has(file)) continue
    reached.add(file)
    queue.push(...(graph.get(file) ?? []))
  }
  return reached
}

/**
 * The three sets, by the routes that reach a file, and the imports that cross the line, each `{ from, to }`.
 * A file nothing reaches is in none. A file only Cameras reaches is on its side whatever its folder, unless a module
 * of the Shell needs it. `CAMERA_CONTRIBUTIONS` counts as one of Cameras' own entries: the app entry's import of it is
 * no crossing, and what it reaches is not the Shell's.
 */
export function appBorder(whole, shellModules) {
  const graph = new Map([...whole].map(([file, targets]) => [file, file === APP_ENTRY ? targets.filter((target) => target !== CAMERA_CONTRIBUTIONS) : targets]))
  const entries = [...graph.keys()].filter(isEntry)
  const byCameras = reachedFrom(graph, [...entries.filter(isCameraRoute), ...(graph.has(CAMERA_CONTRIBUTIONS) ? [CAMERA_CONTRIBUTIONS] : [])])
  const byShell = reachedFrom(graph, entries.filter((file) => !isCameraRoute(file)))
  const neededByShell = new Set([...byShell, ...reachedFrom(graph, shellModules)])
  const isCameras = (file) => isCameraFile(file, shellModules) || !neededByShell.has(file)
  const edges = [...graph].filter(([from]) => byCameras.has(from) || byShell.has(from)).flatMap(([from, targets]) => targets.map((to) => ({ from, to })))
  return {
    onlyCameras: [...byCameras].filter((file) => !byShell.has(file)).sort(),
    onlyShell: [...byShell].filter((file) => !byCameras.has(file)).sort(),
    both: [...byCameras].filter((file) => byShell.has(file)).sort(),
    shellToCameras: edges.filter(({ from, to }) => !isCameras(from) && isCameras(to)),
    camerasToShell: edges.filter(({ from, to }) => isCameras(from) && !isCameras(to)),
  }
}
