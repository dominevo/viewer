/**
 * @vitest-environment jsdom
 *
 * The highlight class picker opens the shared selector (planning#1093): the
 * stored empty list ("any class") reads as every class ticked, ticking off a
 * class stores the rest, and ticking everything off is reported as empty (the
 * caller turns detection off).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import '../../../app/i18n.js'
import { HighlightClassChips } from '../HighlightClassChips.js'
import { HIGHLIGHT_DETECTION_CLASSES } from '../../../../shared/highlight-classes.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const row = (value: string): HTMLElement | null =>
  document.body.querySelector(`[data-testid="highlight-classes-option-${value}"]`)

async function open(): Promise<void> {
  const chip = [...document.body.querySelectorAll<HTMLElement>('[role="button"]')].find((e) =>
    e.textContent?.startsWith('Classes'),
  )
  fireEvent.click(chip as Element)
  await waitFor(() => expect(row(HIGHLIGHT_DETECTION_CLASSES[0] ?? '')).not.toBeNull())
}

describe('HighlightClassChips over the selector', () => {
  it('the stored "any" shows every class ticked; unticking one reports the rest', async () => {
    setTestViewport({ width: 390, height: 844 })
    const onChange = vi.fn()
    mountScreen(React.createElement(HighlightClassChips, { selected: [], onChange }))
    await open()
    const first = HIGHLIGHT_DETECTION_CLASSES[0] ?? ''
    for (const cls of HIGHLIGHT_DETECTION_CLASSES) expect(row(cls)?.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(row(first) as Element)
    expect(onChange).toHaveBeenLastCalledWith(HIGHLIGHT_DETECTION_CLASSES.filter((c) => c !== first))
  })

  it('unticking the last class reports an empty list', async () => {
    setTestViewport({ width: 390, height: 844 })
    const onChange = vi.fn()
    const only = HIGHLIGHT_DETECTION_CLASSES[0] ?? ''
    mountScreen(React.createElement(HighlightClassChips, { selected: [only], onChange }))
    await open()
    fireEvent.click(row(only) as Element)
    expect(onChange).toHaveBeenLastCalledWith([])
  })
})
