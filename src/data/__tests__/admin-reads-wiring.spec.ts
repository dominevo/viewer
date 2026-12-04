/**
 * The viewer's reads of admin-only hub methods ask only for an admin
 * (planning#921): a person who is not an admin never sends them, so the hub
 * has nothing to refuse and the surface simply is not drawn. The server guard
 * `check-viewer-calls-allowed` lists these same files.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const DATA = join(__dirname, '..')

const ADMIN_READS: readonly (readonly [string, RegExp])[] = [
  ['device-provider-label.ts', /enabled: isAdmin && state === 'connected' && ref !== null/],
  ['use-actions-list.ts', /enabled: enabled && isAdmin && state === 'connected'/],
  ['use-hub-public-endpoint.ts', /enabled: enabled && isAdmin && state === 'connected'/],
  ['use-remote.ts', /enabled: enabled && isAdmin && state === 'connected'/],
  ['use-remote.ts', /enabled: enabled && isAdmin && templateId !== null/],
]

describe('admin-only hub reads', () => {
  it.each(ADMIN_READS)('%s gates its query on useIsAdmin()', (file, pattern) => {
    const src = readFileSync(join(DATA, file), 'utf8')
    expect(src).toContain('useIsAdmin()')
    expect(src).toMatch(pattern)
  })
})
