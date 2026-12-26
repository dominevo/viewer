import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { BAR_HEIGHT, COMFORTABLE_POINTS, FACE_SWEEP, GAUGE_FACE, ICON_SIZE, INK_LEVEL, CORNER_END, LEGIBLE_BESIDE_POINTS, LEGIBLE_POINTS, MARKER_GAP, WHOLE_GAIN, WHOLE_SHIFT, arcStretches, faceEnds, faceZoneLevel, RING_BESIDE, SPACE_SIZE, TEXT_SIZE, zoneLevel } from '../preview-metrics.js'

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
    expect(interpreter).toContain(`static let comfortable = ${COMFORTABLE_POINTS.toFixed(1)}\n`)
    expect(interpreter).toContain(`static let wholeGain = ${WHOLE_GAIN.toFixed(1)}\n`)
    expect(interpreter).toContain(`static let wholeShift = ${String(WHOLE_SHIFT)}\n`)
    expect(interpreter).toContain(`static let legibleBeside = ${LEGIBLE_BESIDE_POINTS.toFixed(1)}\n`)
    expect(interpreter).toContain(`static let sweep = ${FACE_SWEEP.toFixed(1)}\n`)
    expect(interpreter).toContain(`static let faceTrackLevel = ${String(INK_LEVEL.faceTrack)}\n`)
    expect(interpreter).toContain(`static let faceShadeLevel = ${String(INK_LEVEL.faceShade)}\n`)
    expect(interpreter).toContain(`static let cornerEnd = ${CORNER_END}\n`)
    expect(interpreter).toContain(`static let markerGap = ${MARKER_GAP}\n`)
    expect(interpreter).toContain(`static let ringBeside = ${RING_BESIDE.toFixed(1)}\n`)
    expect(view).toContain(`static let barHeight: CGFloat = ${String(BAR_HEIGHT)}\n`)
    expect(interpreter).toContain(`case .muted: return ${String(INK_LEVEL.muted)}\n`)
    expect(interpreter).toContain(`static let trackLevel = ${String(INK_LEVEL.track)}\n`)
    expect(interpreter).toContain('count > 1 ? 0.35 + 0.55 * Double(index) / Double(count - 1) : 1')
    expect([0, 1, 2].map((i) => Number(zoneLevel(i, 3).toFixed(3)))).toEqual([0.35, 0.625, 0.9])
    expect([0, 1, 2].map((i) => Number(faceZoneLevel(i, 3).toFixed(3)))).toEqual([0.6, 0.8, 1])
  })
})

/** The same cases as `WidgetGaugeEndsTests`. */
describe('the ends of a round face', () => {
  const written = (low: string, high: string, whole: { readonly low: string; readonly high: string } | null, side: number, isWholeClose = true): readonly string[] => {
    const ends = faceEnds({ low, high, whole, isWholeClose }, side)
    return ends === null ? [] : [ends.low, ends.high]
  }

  it('are at least 10 pt for the common pairs, on every watch face', () => {
    for (const [low, high] of [['7', '12'], ['18', '24'], ['-3', '8'], ['40', '80']] as const) {
      for (const side of [42, 44, 47, 50]) expect(faceEnds({ low, high, whole: null, isWholeClose: false }, side)?.points, `${low} ${high} ${String(side)}`).toBeGreaterThanOrEqual(10)
    }
  })

  it('lose their decimals only when that makes them clearly larger', () => {
    expect(written('7.4', '15.8', { low: '7', high: '16' }, 50)).toEqual(['7', '16'])
    expect(written('7.4', '15.8', { low: '7', high: '16' }, 76)).toEqual(['7.4', '15.8'])
    expect(written('980', '1040.5', { low: '980', high: '1041' }, 50)).toEqual(['980', '1041'])
    expect(written('5', '15.8', { low: '5', high: '16' }, 50)).toEqual(['5', '15.8'])
    expect(written('5', '15.8', { low: '5', high: '16' }, 42)).toEqual(['5', '16'])
    expect(written('980', '1040', null, 42)).toEqual([])
    // Ends that move by much of the range take the place only of exact ones that cannot be read.
    expect(written('5', '15.8', { low: '5', high: '16' }, 42, false)).toEqual(['5', '15.8'])
    expect(written('980', '1040.5', { low: '980', high: '1041' }, 50, false)).toEqual(['980', '1041'])
  })

  it('beside its value are asked to be larger', () => {
    const beside = (low: string, high: string): unknown => faceEnds({ low, high, whole: null, isWholeClose: false }, RING_BESIDE, LEGIBLE_BESIDE_POINTS)
    expect(written('980', '1040', null, RING_BESIDE)).toEqual(['980', '1040'])
    expect(beside('980', '1040')).toBeNull()
    expect(beside('5', '20')).toMatchObject({ low: '5', high: '20' })
  })
})

/** The same cases as `WidgetColouredArcTests.testTheRoomOfTheMarkerIsCutOut`. */
describe('the stretches of a coloured arc', () => {
  const whole = [{ from: 0, to: 1 }]
  const cut = (bands: readonly { readonly from: number; readonly to: number }[], marker: number | null): readonly (readonly number[])[] =>
    arcStretches(bands, marker, 0.1).map(({ band, from, to }) => [band, Number(from.toFixed(4)), Number(to.toFixed(4))])

  it('are open around the marker, which stays on the arc at either end', () => {
    expect(cut(whole, 0.5)).toEqual([[0, 0, 0.4], [0, 0.6, 1]])
    expect(cut(whole, 0)).toEqual([[0, 0.1, 1]])
    expect(cut(whole, 1)).toEqual([[0, 0, 0.9]])
    expect(cut(whole, null)).toEqual([[0, 0, 1]])
  })

  it('keep the bands, and lose one the marker covers', () => {
    expect(cut([{ from: 0, to: 0.45 }, { from: 0.45, to: 0.55 }, { from: 0.55, to: 1 }], 0.5)).toEqual([[0, 0, 0.4], [2, 0.6, 1]])
    expect(cut([{ from: 0, to: 0.5 }, { from: 0.5, to: 1 }], 0.2)).toEqual([[0, 0, 0.1], [0, 0.3, 0.5], [1, 0.5, 1]])
  })
})
