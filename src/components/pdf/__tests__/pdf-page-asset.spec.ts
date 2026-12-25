import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- build script, plain JavaScript
import { contentPolicy, pdfPageStamp } from '../../../../scripts/lib/pdf-page.mjs'

const html = readFileSync(new URL('../../../../assets/pdf/pdf-page.html', import.meta.url), 'utf8')
const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? ''

describe('the committed page that draws a PDF', () => {
  it('is built from the sources beside it (npm run build:pdf-page)', () => {
    expect(html).toContain(`<!-- ${String(pdfPageStamp())}\n`)
  })

  it('runs one inline script, its own, and may reach nothing', () => {
    expect(html.match(/<script/g)).toHaveLength(1)
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? ''
    expect(policy).toBe(contentPolicy(script))
    expect(policy).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`)
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("connect-src 'none'")
    expect(policy).not.toMatch(/unsafe-eval'.*unsafe-eval|'unsafe-eval'|https?:|\*/)
    expect(/script-src ([^;]+)/.exec(policy)?.[1]).not.toContain('unsafe-inline')
  })

  it('names no file of its own outside itself, and has no interpreter for the scripts of a PDF', () => {
    const head = html.slice(html.indexOf('<html'), html.indexOf('<script>'))
    expect(head).not.toMatch(/\s(src|href)=/)
    expect(html).not.toMatch(/quickjs/i)
  })
})
