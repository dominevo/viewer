import { describe, it, expect, vi, beforeEach } from 'vitest'
const emitted: Array<{ msg?: string; data?: { deviceId?: number } }> = []
vi.mock('../host-bridge', () => ({ emitHost: (m: { msg?: string; data?: { deviceId?: number } }) => emitted.push(m) }))
beforeEach(() => {
  emitted.length = 0
})

import { parseVirtualLines, virtualItemId, virtualStackItems } from '../virtual-osd'
import { buildTileStacks, tileStackItems } from '../tile-stack'
import { isGatedOut } from '../overlay-view'

const line = (id: string, position: string, text = id) => ({ id, text, position })

describe('parseVirtualLines', () => {
  it('reads the hub answer into lines', () => {
    expect(parseVirtualLines({ lines: [line('a', 'top-left', '21.4 °C')] }, 7)).toEqual([
      { id: 'a', text: '21.4 °C', position: 'top-left' },
    ])
  })

  it('an answer that is not lines is unknown (null), never an empty list', () => {
    for (const raw of [null, undefined, 'x', 3, {}, { lines: 'no' }]) expect(parseVirtualLines(raw, 7)).toBeNull()
  })

  it('an empty answer is an answer: no lines', () => {
    expect(parseVirtualLines({ lines: [] }, 7)).toEqual([])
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
    }, 7)
    expect(out?.map((l) => l.id)).toEqual(['ok'])
    expect(out?.[0]?.position).toBe('bottom-right')
  })
})

describe('hub anchors to tile anchors', () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['top-left', 'top-left'],
    ['top-center', 'top-center'],
    ['top-right', 'top-right'],
    ['middle-left', 'left-center'],
    ['middle-center', 'top-center'],
    ['middle-right', 'right-center'],
    ['bottom-left', 'bottom-left'],
    ['bottom-center', 'bottom-center'],
    ['bottom-right', 'bottom-right'],
  ]
  it.each(cases)('the hub anchor %s is drawn at %s', (hub, tile) => {
    expect(parseVirtualLines({ lines: [line('a', hub)] }, 7)).toEqual([{ id: 'a', text: 'a', position: tile }])
  })

  it('middle-center is moved, not dropped, and says so on the record', () => {
    parseVirtualLines({ lines: [line('a', 'middle-center')] }, 7)
    expect(emitted.map((m) => m.msg)).toEqual([expect.stringContaining('middle-center')])
    expect(emitted[0]?.data?.deviceId).toBe(7)
  })

  it('every drop is logged against the camera', () => {
    parseVirtualLines(
      { lines: [null, line('', 'top-left'), line('d', 'top-left'), line('d', 'top-left'), line('t', 'top-left', ''), line('u', 'nowhere')] },
      7,
    )
    expect(emitted.map((m) => m.msg)).toEqual([
      expect.stringContaining('not an object'),
      expect.stringContaining('no id'),
      expect.stringContaining('duplicate id'),
      expect.stringContaining('no text'),
      expect.stringContaining('unknown anchor'),
    ])
    expect(emitted.every((m) => m.data?.deviceId === 7)).toBe(true)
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
