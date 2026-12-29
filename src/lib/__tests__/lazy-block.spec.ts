/**
 * @vitest-environment jsdom
 *
 * A block that loads on first use (planning#909): one lost request does not take it away until the page is reloaded.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RenderErrorBoundary } from '../../components/ui/RenderErrorBoundary.js'
import { lazyBlock, useNewTry, type LazyBlock } from '../lazy-block.js'

type Props = { readonly name: string }
const Shown = ({ name }: Props): React.JSX.Element => React.createElement('div', { 'data-testid': 'shown' }, name)

function Place({ block }: { readonly block: LazyBlock<Props> }): React.JSX.Element {
  useNewTry(block.renew)
  const inside = React.createElement(React.Suspense, { fallback: 'loading' }, React.createElement(block, { name: 'front' }))
  return React.createElement(RenderErrorBoundary, { fallback: 'failed', children: inside })
}
const draw = (block: LazyBlock<Props>) => render(React.createElement(Place, { block }))
const settled = (): Promise<void> => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('a block that loads on first use', () => {
  it('after a load that failed, the next draw loads again and shows it', async () => {
    const load = vi.fn(async () => Shown).mockRejectedValueOnce(new Error('offline'))
    const block = lazyBlock<Props>(load)
    const first = draw(block)
    await settled()
    expect(first.container.textContent).toBe('failed')
    // The failure is shown, not retried under the reader's hand.
    expect(load).toHaveBeenCalledTimes(1)
    first.unmount()
    draw(block)
    await settled()
    expect(screen.getByTestId('shown').textContent).toBe('front')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a load that keeps failing is asked for once per draw', async () => {
    const load = vi.fn(() => Promise.reject(new Error('offline')))
    const block = lazyBlock<Props>(load)
    for (const times of [1, 2, 3]) {
      const view = draw(block)
      await settled()
      expect(view.container.textContent).toBe('failed')
      expect(load).toHaveBeenCalledTimes(times)
      view.unmount()
    }
  })

  it('preloaded, it is not fetched a second time; a preload that failed leaves the draw a try of its own', async () => {
    const load = vi.fn(async () => Shown).mockRejectedValueOnce(new Error('offline'))
    const block = lazyBlock<Props>(load)
    await expect(block.preload()).rejects.toThrow('offline')
    await block.preload()
    draw(block)
    await settled()
    expect(screen.getByTestId('shown')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })
})
