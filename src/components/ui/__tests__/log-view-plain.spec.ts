/**
 * @vitest-environment jsdom
 *
 * LogView's plain mode as an app mounts it (planning#1577): a text file with its search, its follow switch and its
 * earlier lines. The mode without `mode` is the one every app has today, and its own specs are unchanged.
 */
import React from 'react'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface StubListProps {
  readonly data: readonly { readonly key: string }[]
  readonly renderItem: (info: { readonly item: { readonly key: string }; readonly index: number }) => React.ReactNode
  readonly ListEmptyComponent?: React.ReactNode
  readonly onScroll: (event: unknown) => void
  readonly onContentSizeChange: () => void
  readonly maintainVisibleContentPosition?: { readonly startRenderingFromBottom?: boolean }
}
const list = vi.hoisted(() => ({ props: null as unknown, toIndex: [] as number[], toEnd: 0 }))

// The real list measures; here every row is drawn, and what the view asks of the list is written down.
vi.mock('@shopify/flash-list', async () => {
  const react = await import('react')
  const FlashList = react.forwardRef(function FlashList(props: StubListProps, ref: React.Ref<unknown>) {
    list.props = props
    react.useImperativeHandle(ref, () => ({
      scrollToIndex: async ({ index }: { readonly index: number }) => void list.toIndex.push(index),
      scrollToEnd: () => void (list.toEnd += 1),
    }))
    const rows = props.data.map((item, index) => react.createElement('div', { key: item.key }, props.renderItem({ item, index })))
    return react.createElement('div', null, rows.length === 0 ? props.ListEmptyComponent : rows)
  })
  return { FlashList }
})

import { mountScreen } from '../../../testing/mount.js'
import { LogView, type LogViewPlainProps } from '../LogView.js'
import { appendLogText, plainLogLines, prependLogText } from '../log-plain-model.js'

beforeEach(() => {
  list.toIndex = []
  list.toEnd = 0
})
afterEach(cleanup)

const listProps = (): StubListProps => list.props as StubListProps
/** A view 500 px tall over a text of 5000. */
const scrollTo = (y: number): void =>
  act(() => listProps().onScroll({ nativeEvent: { contentSize: { height: 5000 }, layoutMeasurement: { height: 500 }, contentOffset: { y } } }))

const LINES = plainLogLines('one Error\ntwo\nthree error\nfour ERROR\n')

interface Mounted {
  readonly set: (next: Partial<LogViewPlainProps>) => void
}
function mount(first: Partial<LogViewPlainProps> = {}): Mounted {
  let set: Mounted['set'] = () => undefined
  function Host(): React.ReactElement {
    const [props, setProps] = React.useState<LogViewPlainProps>({ mode: 'plain', lines: LINES, testID: 'log', ...first })
    set = (next) => setProps((before) => ({ ...before, ...next }))
    return React.createElement(LogView, props)
  }
  mountScreen(React.createElement(Host))
  return { set: (next) => act(() => set(next)) }
}
const search = (value: string): void => void fireEvent.change(screen.getByTestId('log-search'), { target: { value } })
const follow = (): HTMLElement => screen.getByRole('switch', { name: 'Follow' })

describe('LogView plain', () => {
  it('draws the text as it is: no levels, no times', () => {
    mount()
    expect(screen.getByText('three error')).toBeTruthy()
    expect(screen.queryByText('Warn')).toBeNull()
  })

  it('counts the matches, steps through them and round, and drops the follow while searching', async () => {
    const onFollowChange = vi.fn()
    mount({ onFollowChange, partLabel: 'Last 1 MB of 48 MB' })
    expect(follow().getAttribute('aria-checked')).toBe('true')
    search('error')
    await waitFor(() => expect(screen.getByText('1 of 3 in the loaded part')).toBeTruthy())
    expect(follow().getAttribute('aria-checked')).toBe('false')
    expect(onFollowChange).toHaveBeenLastCalledWith(false)
    fireEvent.click(screen.getByRole('button', { name: 'Previous result' }))
    expect(screen.getByText('3 of 3 in the loaded part')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next result' }))
    expect(screen.getByText('1 of 3 in the loaded part')).toBeTruthy()
    expect(screen.getAllByTestId('log-match')).toHaveLength(2)
    expect(screen.getAllByTestId('log-match-current')).toHaveLength(1)
  })

  it('says that nothing was found, and only of the loaded part when there is more', async () => {
    const view = mount()
    search('absent')
    await waitFor(() => expect(screen.getByText('No results')).toBeTruthy())
    view.set({ onLoadEarlier: () => undefined, hasEarlier: true })
    expect(screen.getByText('No results in the loaded part')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Next result' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('offers the earlier lines, once at a time, and keeps the result the person was on', async () => {
    const onLoadEarlier = vi.fn()
    const view = mount({ partLabel: 'Last 1 MB of 48 MB', hasEarlier: true, onLoadEarlier })
    fireEvent.click(screen.getByText('Load earlier lines'))
    expect(onLoadEarlier).toHaveBeenCalledTimes(1)
    view.set({ loadingEarlier: true })
    fireEvent.click(screen.getByText('Loading earlier lines…'))
    expect(onLoadEarlier).toHaveBeenCalledTimes(1)
    search('error')
    await waitFor(() => expect(screen.getByText('1 of 3 in the loaded part')).toBeTruthy())
    view.set({ lines: prependLogText(LINES, 'error 0\n'), loadingEarlier: false, hasEarlier: false })
    expect(screen.getByText('2 of 4 in the loaded part')).toBeTruthy()
  })

  it('brings a result into view when the person goes to it, not when text arrives', async () => {
    const view = mount()
    search('error')
    await waitFor(() => expect(list.toIndex).toEqual([0]))
    fireEvent.click(screen.getByRole('button', { name: 'Next result' }))
    expect(list.toIndex).toEqual([0, 2])
    view.set({ lines: appendLogText(LINES, 'five error\n') })
    expect(screen.getByText('2 of 4')).toBeTruthy()
    expect(list.toIndex).toEqual([0, 2])
  })

  it('follows the end until the person scrolls up, and asks for earlier lines at the top', () => {
    const onFollowChange = vi.fn()
    const onLoadEarlier = vi.fn()
    mount({ onFollowChange, hasEarlier: true, onLoadEarlier })
    scrollTo(4500)
    act(() => listProps().onContentSizeChange())
    expect(list.toEnd).toBe(1)
    scrollTo(3000)
    expect(onFollowChange.mock.calls).toEqual([[false]])
    act(() => listProps().onContentSizeChange())
    expect(list.toEnd).toBe(1)
    scrollTo(100)
    scrollTo(50)
    expect(onLoadEarlier).toHaveBeenCalledTimes(1)
    scrollTo(4500)
    expect(onFollowChange.mock.calls).toEqual([[false], [true]])
  })

  it('asks for the earlier lines again after a load that failed', () => {
    const onLoadEarlier = vi.fn()
    const view = mount({ hasEarlier: true, onLoadEarlier })
    scrollTo(4500)
    scrollTo(100)
    expect(onLoadEarlier).toHaveBeenCalledTimes(1)
    view.set({ loadingEarlier: true })
    view.set({ loadingEarlier: false }) // the same first line: nothing came
    scrollTo(50)
    expect(onLoadEarlier).toHaveBeenCalledTimes(2)
  })

  it('a result near the end does not resume the follow', async () => {
    const onFollowChange = vi.fn()
    mount({ onFollowChange })
    scrollTo(4500)
    search('error')
    await waitFor(() => expect(screen.getByText('1 of 3')).toBeTruthy())
    scrollTo(1000)
    scrollTo(4500)
    expect(follow().getAttribute('aria-checked')).toBe('false')
    expect(onFollowChange.mock.calls).toEqual([[false]])
  })

  it('opens at the end when it follows, or when asked to, and at the start otherwise', () => {
    const opensAtEnd = (props: Partial<LogViewPlainProps>): boolean => {
      mount(props)
      const at = listProps().maintainVisibleContentPosition?.startRenderingFromBottom === true
      cleanup()
      return at
    }
    expect(opensAtEnd({})).toBe(true)
    expect(opensAtEnd({ initialFollow: false })).toBe(false)
    expect(opensAtEnd({ initialFollow: false, openAtEnd: true })).toBe(true)
    expect(opensAtEnd({ followable: false })).toBe(false)
    expect(opensAtEnd({ followable: false, openAtEnd: true })).toBe(true)
    expect(opensAtEnd({ openAtEnd: false })).toBe(false)
  })

  it('opening at the end is not a wish to follow; coming back to it is', () => {
    const onFollowChange = vi.fn()
    mount({ initialFollow: false, openAtEnd: true, onFollowChange })
    scrollTo(4400)
    scrollTo(4500)
    expect(onFollowChange).not.toHaveBeenCalled()
    scrollTo(3000)
    scrollTo(4500)
    expect(onFollowChange.mock.calls).toEqual([[true]])
  })

  it('a small file has no follow and no part line, and can carry a note', () => {
    mount({ followable: false, note: { icon: 'info', text: 'Shown as text: the page is not run.' } })
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByText('Load earlier lines')).toBeNull()
    expect(screen.getByText('Shown as text: the page is not run.')).toBeTruthy()
  })

  it('shows the caller’s own empty state', () => {
    mount({ lines: plainLogLines(''), empty: React.createElement('span', null, 'This file is empty') })
    expect(screen.getByText('This file is empty')).toBeTruthy()
  })
})
