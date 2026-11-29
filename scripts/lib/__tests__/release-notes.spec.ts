import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const notes = createRequire(import.meta.url)('../release-notes.js') as {
  buildNotes: (entries: readonly Entry[], version: string, o?: Opts) => string
  notesForVersion: (version: string, o?: Opts) => string
}

interface Entry {
  version: string
  notes: { en: string[]; it: string[] }
}
interface Opts {
  buildNumber?: string | number
  iosStatus?: string
  androidUrl?: string
  iosUrl?: string
}

const entries: Entry[] = [
  { version: '2.0.0', notes: { en: ['New thing.', 'Fixed thing.'], it: ['Cosa nuova.', 'Cosa risolta.'] } },
  { version: '1.9.0', notes: { en: ['Old thing.'], it: ['Cosa vecchia.'] } },
]
const ok = { buildNumber: 7, androidUrl: 'https://expo.dev/b/android', iosUrl: 'https://expo.dev/b/ios' }

describe('release notes', () => {
  it('has the install text, the English lines of THAT entry only, the TestFlight build and both build pages', () => {
    const out = notes.buildNotes(entries, '2.0.0', ok)
    expect(out).toContain('version 2.0.0.')
    expect(out).toContain('- New thing.\n- Fixed thing.')
    expect(out).toContain('iOS: TestFlight build 7 (2.0.0). Join the beta: https://testflight.apple.com/join/vtZK6g6q')
    expect(out).toContain('- Android build: https://expo.dev/b/android')
    expect(out).toContain('- iOS build: https://expo.dev/b/ios')
    expect(out).not.toContain('Old thing.')
    expect(out).not.toContain('Cosa')
  })

  it('says iOS failed, and does not claim a TestFlight build, when the iOS job did not succeed', () => {
    const out = notes.buildNotes(entries, '2.0.0', { ...ok, iosStatus: 'failure' })
    expect(out).toContain('did not complete')
    expect(out).toContain('(failure)')
    expect(out).not.toContain('TestFlight build 7')
    expect(out).toContain('- New thing.')
  })

  it('refuses a version without English notes', () => {
    expect(() => notes.buildNotes(entries, '3.0.0', ok)).toThrow(/no English/)
  })

  it('reads the real whats-new.ts for the current package version', () => {
    const { version } = createRequire(import.meta.url)('../../../package.json') as { version: string }
    expect(notes.notesForVersion(version, ok)).toContain(`version ${version}.`)
  })
})
