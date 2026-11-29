import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const notes = createRequire(import.meta.url)('../android-release-notes.js') as {
  buildNotes: (entries: readonly Entry[], version: string) => string
  notesForVersion: (version: string) => string
}

interface Entry {
  version: string
  notes: { en: string[]; it: string[] }
}

const entries: Entry[] = [
  { version: '2.0.0', notes: { en: ['New thing.', 'Fixed thing.'], it: ['Cosa nuova.', 'Cosa risolta.'] } },
  { version: '1.9.0', notes: { en: ['Old thing.'], it: ['Cosa vecchia.'] } },
]

describe('android release notes', () => {
  it('opens with the install text for the version, then the English lines of THAT entry only', () => {
    const out = notes.buildNotes(entries, '2.0.0')
    expect(out).toContain('version 2.0.0.')
    expect(out).toContain('https://testflight.apple.com/join/vtZK6g6q')
    expect(out.endsWith('\n\n- New thing.\n- Fixed thing.\n')).toBe(true)
    expect(out).not.toContain('Old thing.')
    expect(out).not.toContain('Cosa')
  })

  it('refuses a version without English notes', () => {
    expect(() => notes.buildNotes(entries, '3.0.0')).toThrow(/no English/)
  })

  it('reads the real whats-new.ts for the current package version', () => {
    const { version } = createRequire(import.meta.url)('../../../package.json') as { version: string }
    expect(notes.notesForVersion(version)).toContain(`version ${version}.`)
  })
})
