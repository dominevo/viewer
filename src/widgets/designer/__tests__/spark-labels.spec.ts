/** The numbers beside a chart's extremes, on the cases Swift runs too (`WidgetSparkLabelsTests`). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { sparkLabels, type SparkFrame, type SparkPoint } from '../spark-labels.js'

interface Case {
  readonly name: string
  readonly points: readonly number[]
  readonly width: number
  readonly height: number
  readonly lowWidth: number
  readonly highWidth: number
  readonly text: number
  readonly expected: { readonly low: readonly number[] | null; readonly high: readonly number[] | null }
}

const cases: readonly Case[] = JSON.parse(readFileSync(join(__dirname, '../../../../modules/push-kit/ios/Tests/Fixtures/spark-labels.json'), 'utf8'))

/** The line of a series inside the frame, the way the chart lays it: 3 pt from every edge. */
function frameOf({ points, width, height, lowWidth, highWidth, text }: Case): SparkFrame {
  const low = Math.min(...points)
  const high = Math.max(...points)
  const line = points.map((v, i) => ({ x: 3 + (i / (points.length - 1)) * (width - 6), y: high > low ? height - 3 - ((v - low) / (high - low)) * (height - 6) : height / 2 }))
  return { line, width, height, low: points.indexOf(low), high: points.lastIndexOf(high), lowWidth, highWidth, text }
}

const pair = (place: SparkPoint | null): readonly number[] | null => (place === null ? null : [Number(place.x.toFixed(2)), Number(place.y.toFixed(2))])

describe('the numbers of a chart extremes', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const frame = frameOf(c)
    const { low, high } = sparkLabels(frame)
    expect({ low: pair(low), high: pair(high) }).toEqual(c.expected)
    for (const [place, own] of [[low, c.lowWidth], [high, c.highWidth]] as const) {
      if (place === null) continue
      expect(place.x - own / 2).toBeGreaterThanOrEqual(0)
      expect(place.x + own / 2).toBeLessThanOrEqual(c.width)
      expect(place.y - c.text / 2).toBeGreaterThanOrEqual(0)
      expect(place.y + c.text / 2).toBeLessThanOrEqual(c.height)
      for (const end of [frame.line[0], frame.line.at(-1)]) {
        if (end === undefined) continue
        expect(Math.abs(end.x - place.x) < own / 2 && Math.abs(end.y - place.y) < c.text / 2, 'covers an end of the line').toBe(false)
      }
    }
    if (low !== null && high !== null) {
      expect(Math.abs(low.x - high.x) >= (c.lowWidth + c.highWidth) / 2 || Math.abs(low.y - high.y) >= c.text).toBe(true)
    }
  })
})
