import { describe, it, expect } from 'vitest'
import { parseVirtualLines, virtualItemId, virtualStackItems } from '../virtual-osd'
import { buildTileStacks, tileStackItems } from '../tile-stack'
import { isGatedOut } from '../overlay-view'

const line = (id: string, position: string, text = id) => ({ id, text, position })

describe('parseVirtualLines', () => {
  it('reads the hub answer into lines', () => {
    expect(parseVirtualLines({ lines: [line('a', 'top-left', '21.4 °C')] })).toEqual([
      { id: 'a', text: '21.4 °C', position: 'top-left' },
    ])
  })

  it('an answer that is not lines is unknown (null), never an empty list', () => {
    for (const raw of [null, undefined, 'x', 3, {}, { lines: 'no' }]) expect(parseVirtualLines(raw)).toBeNull()
  })

  it('an empty answer is an answer: no lines', () => {
    expect(parseVirtualLines({ lines: [] })).toEqual([])
  })

  it('drops a broken entry on its own and keeps the rest', () => {
    const out = parseVirtualLines({
      lines: [
        line('ok', 'bottom-right'),
        line('', 'top-left'),
        line('nowhere', 'off'),
        { id: 'no-text', position: 'top-left' },
        line('blank', 'top-left', ''),
        null,
        line('ok', 'top-left'),
      ],
    })
    expect(out?.map((l) => l.id)).toEqual(['ok'])
    expect(out?.[0]?.position).toBe('bottom-right')
  })
})

describe('lines to chips', () => {
  const lines = [
    { id: 'a', text: 'A', position: 'top-left' as const },
    { id: 'b', text: 'B', position: 'top-left' as const },
    { id: 'c', text: 'C', position: 'bottom-center' as const },
  ]

  it('one stack row per line, at the line anchor', () => {
    expect(virtualStackItems(lines)).toEqual([
      { id: 'virtual:a', anchor: 'top-left' },
      { id: 'virtual:b', anchor: 'top-left' },
      { id: 'virtual:c', anchor: 'bottom-center' },
    ])
    expect(virtualItemId(lines[0]!)).toBe('virtual:a')
  })

  it('the tile stacks them at their anchors, with no overlay config at all', () => {
    const stacks = buildTileStacks(undefined, {}, { virtualLines: lines })
    expect(stacks.map((s) => [s.anchor, s.ids])).toEqual([
      ['top-left', ['virtual:a', 'virtual:b']],
      ['bottom-center', ['virtual:c']],
    ])
  })

  it('they share a stack with the placed indicators, after them', () => {
    const stacks = buildTileStacks({ cameraName: 'top-left' }, {}, { virtualLines: lines })
    expect(stacks.find((s) => s.anchor === 'top-left')?.ids).toEqual(['cameraName', 'virtual:a', 'virtual:b'])
  })

  it('no lines, no config: nothing is drawn', () => {
    expect(buildTileStacks(undefined)).toEqual([])
    expect(tileStackItems(undefined, { virtualLines: [] })).toEqual([])
  })

  it('a held stream or recorded playback hides them, like every live fact', () => {
    expect(isGatedOut('virtual:a', { livePaused: true, playback: undefined })).toBe(true)
    expect(isGatedOut('virtual:a', { livePaused: false, playback: undefined })).toBe(false)
    const hidden = buildTileStacks(undefined, {}, { virtualLines: lines, gatedOut: (id) => id.startsWith('virtual:') })
    expect(hidden).toEqual([])
  })
})
