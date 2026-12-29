import { expect, it } from 'vitest'
import { isPictureZoomed } from '../use-picture-zoomed.js'

it.each([
  [1, false],
  [1.01, false],
  [1.1, true],
  [4, true],
])('a scale of %s is zoomed: %s', (scale, zoomed) => {
  expect(isPictureZoomed(scale)).toBe(zoomed)
})
