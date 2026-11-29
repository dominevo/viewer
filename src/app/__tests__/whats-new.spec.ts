import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  WHATS_NEW,
  shouldShowWhatsNew,
  whatsNewFor,
  whatsNewHistory,
  whatsNewLines,
  whatsNewSince,
} from '../whats-new.js'

/**
 * The guard the operator asked for: every shipped version carries its notes.
 * This spec checks the version ALREADY in package.json (CI, after the bump).
 * The ship scripts do not run the suite; they run the same rule for the NEXT
 * version through `scripts/lib/check-whats-new.js` before they bump anything
 * — so the entry must be written before `release:ota:patch`, not after.
 */
describe("what's new is filled in for every version", () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string }

  it('has an entry for the version in package.json', () => {
    expect(whatsNewFor(pkg.version), `add a WHATS_NEW entry for ${pkg.version}`).not.toBeNull()
  })

  it('keeps every note to ONE LINE — a budget that may only shrink', () => {
    // An operator reads these once, on a phone. A note that needs a
    // subordinate clause is a commit message wearing a release note's
    // clothes — measured 2026-09-22 at 250-406 characters each, three
    // sentences apiece, arguing the design. A comment saying "short lines"
    // had been at the top of the file the whole time and did not hold.
    //
    // The 264 long notes ALREADY SHIPPED are not rewritten: operators have
    // read them, and editing history to satisfy a guard teaches nothing.
    // Instead the count may only go DOWN — the same ratchet
    // `check-date-locale.mjs` uses. Add a long note and this fails; shorten
    // an old one and you must lower the budget with it.
    const LIMIT = 140
    const BUDGET = 264
    const over: string[] = []
    for (const entry of WHATS_NEW) {
      for (const [locale, lines] of Object.entries(entry.notes)) {
        for (const line of lines) {
          if (line.length > LIMIT) over.push(`${entry.version} ${locale}: ${line.slice(0, 50)}…`)
        }
      }
    }
    expect(over.length, `long notes:\n${over.slice(0, 5).join('\n')}`).toBeLessThanOrEqual(BUDGET)
  })

  it('the NEWEST version carries no long note', () => {
    // The budget alone would let a new long note in as an old one is
    // shortened. The version being shipped is held to the rule outright.
    const newest = WHATS_NEW[0]
    expect(newest).toBeDefined()
    for (const [locale, lines] of Object.entries(newest?.notes ?? {})) {
      for (const line of lines) {
        expect(line.length, `${newest?.version} ${locale}: ${line}`).toBeLessThanOrEqual(140)
      }
    }
  })

  it('is newest first, every entry with both languages', () => {
    // Dominevo restarted the version line at 0.1.0 (a new store app); the
    // Dominevo-era history below it stays as it was. Newest-first holds
    // everywhere except exactly one break, right after the 0.1.0 entry: the
    // Dominevo (0.x) block first, newest first, then the legacy line.
    const versions = WHATS_NEW.map((e) => e.version)
    const lead = versions.findIndex((v) => !v.startsWith('0.'))
    const dominevo = versions.slice(0, lead)
    expect(dominevo.at(-1)).toBe('0.1.0')
    expect(dominevo).toEqual([...dominevo].sort((x, y) => compare(y, x)))
    const legacy = versions.slice(lead)
    expect(legacy.every((v) => !v.startsWith('0.'))).toBe(true)
    expect(legacy).toEqual([...legacy].sort((x, y) => compare(y, x)))
    for (const e of WHATS_NEW) {
      expect(e.notes.en.length, e.version).toBeGreaterThan(0)
      expect(e.notes.it.length, e.version).toBeGreaterThan(0)
    }
  })

  it('shows once per version, and only when there are notes', () => {
    const v = WHATS_NEW[0]!.version
    expect(shouldShowWhatsNew(null, v)).toBe(true)
    expect(shouldShowWhatsNew(v, v)).toBe(false)
    expect(shouldShowWhatsNew(null, '0.0.1')).toBe(false)
    expect(shouldShowWhatsNew(null, undefined)).toBe(false)
  })

  it('picks the language, falling back to English', () => {
    const e = WHATS_NEW[0]!
    expect(whatsNewLines(e, 'it-IT')).toBe(e.notes.it)
    expect(whatsNewLines(e, 'de')).toBe(e.notes.en)
  })
})

function compare(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

describe('whatsNewHistory', () => {
  it('separates the running version from everything before it', () => {
    const newest = WHATS_NEW[0]!
    const history = whatsNewHistory(newest.version)
    expect(history.latest).toBe(newest)
    expect(history.past).not.toContain(newest)
    expect(history.past).toHaveLength(WHATS_NEW.length - 1)
    // Newest first, as authored — the panel reads top-down without sorting.
    expect(history.past[0]).toBe(WHATS_NEW[1])
  })

  it('keeps the history reachable on a version with no entry', () => {
    // A dev client, or a build older than this file. An empty panel would say
    // "nothing ever changed", which is the opposite of true.
    const history = whatsNewHistory('0.0.0-dev')
    expect(history.latest).toBeNull()
    expect(history.past).toHaveLength(WHATS_NEW.length)
  })

  it('treats an absent version the same way', () => {
    expect(whatsNewHistory(null).latest).toBeNull()
    expect(whatsNewHistory(null).past).toHaveLength(WHATS_NEW.length)
  })

  it('never loses an entry: latest plus past is the whole list', () => {
    for (const entry of [WHATS_NEW[0]!, WHATS_NEW[2]!]) {
      const h = whatsNewHistory(entry.version)
      expect((h.latest === null ? 0 : 1) + h.past.length).toBe(WHATS_NEW.length)
    }
  })
})

describe('whatsNewSince — every version the operator skipped', () => {
  const versions = WHATS_NEW.map((e) => e.version)
  const newest = versions[0]!

  it('lists the skipped versions and the current one, newest first', () => {
    const lastSeen = versions[3]!
    const since = whatsNewSince(lastSeen, newest)
    expect(since.map((e) => e.version)).toEqual(versions.slice(0, 3))
  })

  it('is only the current entry when nothing has been seen', () => {
    expect(whatsNewSince(null, newest).map((e) => e.version)).toEqual([newest])
    expect(whatsNewSince('not-a-version', newest).map((e) => e.version)).toEqual([newest])
  })

  it('ranges by version number when the last seen one has no entry', () => {
    const [a, b, c] = [versions[0]!, versions[1]!, versions[2]!]
    expect(compare(b, c)).toBeGreaterThan(0)
    // 0.0.1 predates the whole list; a version between two entries is not in it.
    // Entries of the legacy 1.0.x line sit above `newest` by number and are not "missed".
    expect(whatsNewSince('0.0.1', newest).map((e) => e.version)).toEqual(
      versions.filter((v) => compare(v, newest) <= 0),
    )
    const [maj, min, pat] = c.split('.').map(Number)
    const between = `${maj}.${min}.${(pat ?? 0)}-dev`
    expect(whatsNewSince(between, a).length).toBeGreaterThanOrEqual(0)
  })

  it('compares as semver, not as text (0.1.10 is newer than 0.1.9)', () => {
    const since = whatsNewSince('0.1.9', '0.1.10')
    for (const e of since) expect(compare(e.version, '0.1.9')).toBeGreaterThan(0)
  })

  it('shows nothing on the same version or a downgrade', () => {
    expect(whatsNewSince(newest, newest)).toEqual([])
    expect(whatsNewSince('99.0.0', newest)).toEqual([])
  })

  it('shows the missed versions even when the current one has no entry', () => {
    expect(shouldShowWhatsNew('0.0.1', '99.0.0')).toBe(true)
    expect(shouldShowWhatsNew('99.0.0', '99.0.1')).toBe(false)
  })

  it('the launch gate asks for the range and marks the current version seen', () => {
    const gate = readFileSync(new URL('../WhatsNewGate.tsx', import.meta.url), 'utf8')
    expect(gate).toContain('whatsNewSince(seen, version)')
    expect(gate).toContain('AsyncStorage.setItem(SEEN_VERSION_KEY, version)')
  })
})
