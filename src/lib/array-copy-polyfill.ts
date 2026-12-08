/**
 * The ES2023 "change array by copy" methods, for engines that lack them.
 *
 * Hermes has never shipped `toSorted`, `toReversed`, `toSpliced` or `with`
 * (core-js-compat carries no `hermes` key for them), and the app's own code is
 * held off them by `scripts/check-hermes-builtins.mjs`. A PLUGIN bundle is not
 * ours: a rn-plugin app (e.g. Notifications from the post-analysis addon)
 * inlines @dominevo/ui-library code that calls `toSorted`, and the call threw
 * `undefined is not a function` at render. `index.js` installs this before
 * anything else, so it is in place before a plugin bundle can evaluate.
 *
 * Each method is defined only when the engine lacks it (a native one is never
 * replaced), non-enumerable like the built-ins, and returns a copy.
 */

type Comparator<T> = (a: T, b: T) => number

function toSortedCopy<T>(this: ArrayLike<T>, compare?: Comparator<T>): T[] {
  if (compare !== undefined && typeof compare !== 'function') {
    throw new TypeError('The comparison function must be either a function or undefined')
  }
  return Array.from(this).sort(compare)
}

function toReversedCopy<T>(this: ArrayLike<T>): T[] {
  return Array.from(this).reverse()
}

function toSplicedCopy<T>(this: ArrayLike<T>, ...args: [start?: number, deleteCount?: number, ...items: T[]]): T[] {
  const copy = Array.from(this)
  // `splice()` with no argument deletes nothing, `splice(start)` deletes the
  // tail: forwarding the arguments as given keeps both spec behaviours.
  Reflect.apply(copy.splice, copy, args)
  return copy
}

function withReplaced<T>(this: ArrayLike<T>, index: number, value: T): T[] {
  const copy = Array.from(this)
  const relative = Math.trunc(Number(index)) || 0
  const actual = relative >= 0 ? relative : copy.length + relative
  if (actual >= copy.length || actual < 0) {
    throw new RangeError('Invalid index : ' + String(index))
  }
  copy[actual] = value
  return copy
}

/** The shape every installed method shares: called on an array-like, returns a new array. */
type CopyMethod = (this: ArrayLike<unknown>, ...args: never[]) => unknown[]

const METHODS: Readonly<Record<string, CopyMethod>> = {
  toSorted: toSortedCopy,
  toReversed: toReversedCopy,
  toSpliced: toSplicedCopy,
  with: withReplaced,
}

/** Define each missing method on `proto` (default `Array.prototype`); returns the names it added. */
export function installArrayCopyMethods(proto: object = Array.prototype): readonly string[] {
  const added: string[] = []
  for (const [name, fn] of Object.entries(METHODS)) {
    if (typeof Reflect.get(proto, name) === 'function') continue
    Object.defineProperty(proto, name, { value: fn, writable: true, configurable: true, enumerable: false })
    added.push(name)
  }
  return added
}

installArrayCopyMethods()
