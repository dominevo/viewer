// @vitest-environment jsdom
/**
 * The kit's list when the row in the air goes away (planning#1785). On a phone a removed view tells its gesture nothing;
 * react-native-web ends it by itself, so the gesture here is the spec's own and says only what it is told to.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'

import '../../../app/i18n.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ReorderList, type ReorderRow } from '../ReorderList.js'

const drags = vi.hoisted(() => ({ preview: new Map<number, (dy: number) => void>(), started: 0 }))
vi.mock('../use-control-drag.js', () => ({
  useControlDrag: (options: { readonly begin: () => number | null; readonly onPreview: (dy: number) => void }) => {
    const index = options.begin()
    if (index !== null) drags.preview.set(index, options.onPreview)
    return { handlers: {}, cancel: () => undefined }
  },
}))

afterEach(cleanup)

const ROW = 40
const ROWS: readonly ReorderRow[] = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
]
const list = (ids: readonly string[]): React.ReactElement => {
  const rows = ROWS.filter((row) => ids.includes(row.id))
  return React.createElement(ThemeProvider, null, React.createElement(ReorderList, { rows, onReorder: () => undefined, testID: 'order' }))
}
const offsets = (...ids: string[]): string[] => ids.map((id) => /translateY\((-?[\d.]+)px\)/.exec(screen.getByTestId(`order-${id}`).style.transform)?.[1] ?? '0')

describe('the held row goes away', () => {
  it.each([
    ['it is removed', ['b', 'c']],
    ['it is the one row left', ['a']],
    ['it is removed and one row is left', ['c']],
  ])('leaves nothing shifted or lifted when %s, also when the rows come back', (_what, left) => {
    const view = render(list(['a', 'b', 'c']))
    for (const row of ROWS) act(() => deliverLayoutTo(screen.getByTestId(`order-${row.id}`), { width: 300, height: ROW }))
    act(() => drags.preview.get(0)!(2 * ROW))
    expect(offsets('a', 'b', 'c')).toEqual([`${2 * ROW}`, `-${ROW}`, `-${ROW}`])
    view.rerender(list(left))
    expect(offsets(...left)).toEqual(left.map(() => '0'))
    view.rerender(list(['a', 'b', 'c']))
    expect(offsets('a', 'b', 'c')).toEqual(['0', '0', '0'])
  })
})
