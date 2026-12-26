import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { BAR_HEIGHT, GAUGE_FACE, ICON_SIZE, INK_LEVEL, CORNER_END, LEGIBLE_POINTS, RING_BESIDE, SPACE_SIZE, TEXT_SIZE, zoneLevel } from '../preview-metrics.js'

const IOS = join(__dirname, '../../../../modules/push-kit/ios')
const read = (file: string): string => readFileSync(join(IOS, file), 'utf8')
const metrics = read('Core/WidgetScaleMetrics.swift')
const interpreter = read('Core/WidgetInterpreter.swift')
const view = read('WidgetViews/WidgetDesignView.swift')

/** The `case .x: return n` pairs of one function. */
function table(name: string): ReadonlyMap<string, number> {
  const body = metrics.split(`static func ${name}(`)[1]?.split('static func')[0] ?? ''
  return new Map([...body.matchAll(/case \.(\w+): return (\d+)/g)].map((m) => [m[1] ?? '', Number(m[2])]))
}

describe('the preview measures are the native ones', () => {
  it.each([['text', TEXT_SIZE], ['icon', ICON_SIZE], ['space', SPACE_SIZE]] as const)('%s sizes', (name, sizes) => {
    const swift = table(name)
    for (const [token, size] of Object.entries(sizes)) expect(swift.get(token), token).toBe(size)
  })

  it('the round face, the bar and the levels of one hue', () => {
    for (const [name, share] of Object.entries(GAUGE_FACE)) expect(interpreter).toContain(`static let ${name} = ${String(share)}\n`)
    expect(interpreter).toContain(`static let legible = ${LEGIBLE_POINTS.toFixed(1)}\n`)
    expect(interpreter).toContain(`static let cornerEnd = ${CORNER_END}\n`)
    expect(interpreter).toContain(`static let ringBeside = ${RING_BESIDE.toFixed(1)}\n`)
    expect(view).toContain(`static let barHeight: CGFloat = ${String(BAR_HEIGHT)}\n`)
    expect(interpreter).toContain(`case .muted: return ${String(INK_LEVEL.muted)}\n`)
    expect(interpreter).toContain(`static let trackLevel = ${String(INK_LEVEL.track)}\n`)
    expect(interpreter).toContain('count > 1 ? 0.35 + 0.55 * Double(index) / Double(count - 1) : 1')
    expect([0, 1, 2].map((i) => Number(zoneLevel(i, 3).toFixed(3)))).toEqual([0.35, 0.625, 0.9])
  })
})
