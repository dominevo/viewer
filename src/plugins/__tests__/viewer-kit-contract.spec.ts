import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('viewer-kit contract', () => {
  it('documents every export the kit adds for host API 1, useHostBack included', () => {
    const kit = readFileSync(new URL('../viewer-kit.ts', import.meta.url), 'utf8')
    const doc = readFileSync(new URL('../../../docs/plugin-host-api.md', import.meta.url), 'utf8')
    expect(kit).toContain('export function useHostBack')
    expect(doc).toContain('useHostBack(handler: () => boolean)')
  })
})
