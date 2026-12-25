import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('KitPdfView in the plugin contract (Host API 31, planning#1577)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  it('is exported with its types, and the doc names every prop and failure', () => {
    const kit = read('../viewer-kit.ts')
    for (const name of ['KitPdfView', 'KitPdfViewProps', 'KitPdfAction', 'KitPdfSource', 'KitPdfFailure']) expect(kit).toContain(name)
    for (const name of ['KitPdfView({', 'maxBytes?', 'webLinks?', 'onRetry?', 'failureActions?', 'failureText?']) expect(doc).toContain(name)
    for (const why of ['damaged', 'password', 'tooLarge', 'tooManyPages', 'unreachable', 'failed']) expect(doc).toContain(`\`${why}\``)
  })
  it('the doc says what the kit cannot do alone: the hub must forbid a stored copy', () => {
    expect(doc).toContain('Cache-Control: no-store')
  })
})
