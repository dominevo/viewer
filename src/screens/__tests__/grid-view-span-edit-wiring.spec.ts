import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = readFileSync(join(process.cwd(), 'src', 'screens', 'GridViewScreen.tsx'), 'utf8')
const fn = (name: string): string => {
  const at = SRC.indexOf(`const ${name} = `)
  return SRC.slice(at, at + 700)
}

describe('the Wall size editor persists nothing until Done', () => {
  it('starting the editor does not write the Custom layout', () => {
    const start = fn('startSpanEdit').split('const finishSpanEdit')[0] ?? ''
    expect(start).not.toContain('updateGridLayout')
  })
  it('Done writes the layout and the spans; Cancel writes nothing', () => {
    expect(fn('finishSpanEdit')).toContain("updateGridLayout('custom')")
    const cancel = fn('cancelSpanEdit').split('const resizeTile')[0] ?? ''
    expect(cancel).not.toContain('updateGridLayout')
    expect(cancel).not.toContain('updateGridOptions')
  })
  it('offers the editor only once the embed page named setSpanEdit', () => {
    expect(SRC).toContain('onEditSpans={customisable && pageSpanEdit === true ? startSpanEdit : undefined}')
    expect(SRC).toContain('onSpanEditSupported={setPageSpanEdit}')
  })
  it('the menu and the wall both read the SHOWN layout', () => {
    expect(SRC).toContain('layout={shownLayout}')
    expect(SRC).toMatch(/pageLayoutOf\(drawnLayout,/)
  })
  it('Reset is offered whenever a tile is not 1x1, not only when the draft differs from the stored one', () => {
    expect(SRC).toContain('canReset={Object.keys(spanEdit.draft).length > 0}')
  })
})
