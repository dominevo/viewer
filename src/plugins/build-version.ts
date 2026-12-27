/** Which of two versions of an app is the newer one, prerelease included (planning#909). Pure. */
import { compareVersions } from '../app/native-release.js'

/** `0.3.0-beta.2+hash` → `['0.3.0', ['beta', '2']]`. */
function partsOf(raw: string): readonly [string, readonly string[]] {
  const plain = raw.split('+', 1)[0] ?? raw
  const dash = plain.indexOf('-')
  return dash < 0 ? [plain, []] : [plain.slice(0, dash), plain.slice(dash + 1).split('.')]
}

const NUMBER = /^\d+$/

/** One identifier: numbers by value, and a number before a word. */
function compareIdentifiers(a: string, b: string): number {
  const [x, y] = [NUMBER.test(a), NUMBER.test(b)]
  if (x && y) return Math.sign(Number(a) - Number(b))
  if (x !== y) return x ? -1 : 1
  return a === b ? 0 : a < b ? -1 : 1
}

/** Below 0 when `a` is the older one. A release comes after its prereleases; what follows `+` says nothing. */
export function compareBuildVersions(a: string, b: string): number {
  const [coreA, preA] = partsOf(a)
  const [coreB, preB] = partsOf(b)
  const order = compareVersions(coreA, coreB)
  if (order !== 0) return order
  if (preA.length === 0 || preB.length === 0) return preA.length === preB.length ? 0 : preA.length === 0 ? 1 : -1
  for (let i = 0; i < Math.min(preA.length, preB.length); i += 1) {
    const one = compareIdentifiers(preA[i] ?? '', preB[i] ?? '')
    if (one !== 0) return one
  }
  return Math.sign(preA.length - preB.length)
}
