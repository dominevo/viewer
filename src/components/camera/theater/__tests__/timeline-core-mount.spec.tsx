/**
 * @vitest-environment jsdom
 *
 * The core `Timeline` as a plugin mounts it: the Filters chip opens the consumer's panel over the
 * axis and the handed callback closes it; with no `filters` there is no chip at all.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import { Timeline } from '../core/Timeline.js'
import type { TimelineItem } from '../timeline-item.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const ITEMS: readonly TimelineItem[] = [
  { id: 'a', atMs: 1_000_000, kind: 'person', deviceId: 0, caption: 'A', thumbnail: null, members: [] },
]
const WINDOW = { fromMs: 0, toMs: 2_000_000 }

afterEach(cleanup)

function mount(filters?: React.ComponentProps<typeof Timeline>['filters']) {
  return render(
    <ThemeProvider>
      <Timeline items={ITEMS} window={WINDOW} {...(filters === undefined ? {} : { filters })} />
    </ThemeProvider>,
  )
}

describe('Timeline core', () => {
  it('draws no Filters chip when the consumer supplies none', () => {
    mount()
    expect(screen.queryByText('Filters')).toBeNull()
  })

  it('opens the consumer panel from the chip and closes it with the handed callback', () => {
    mount({
      label: 'Filters',
      active: false,
      render: (close) => <button onClick={close}>close-panel</button>,
    })
    expect(screen.queryByText('close-panel')).toBeNull()
    fireEvent.click(screen.getByText('Filters'))
    fireEvent.click(screen.getByText('close-panel'))
    expect(screen.queryByText('close-panel')).toBeNull()
  })
})
