/**
 * @vitest-environment jsdom
 *
 * When a sheet is GONE on iOS (planning#1632): the system says so (`Modal`'s `onDismiss`), and what waits for it runs then;
 * the time a dismissal takes stands in only when it never does. The `Modal` here reports nothing by itself.
 */
import React from 'react'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MODAL_DISMISS_SETTLE_MS } from '../../../activity/present-after-dismiss.js'
import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { RowsMenu } from '../RowsMenu.js'

interface FakeModalProps {
  readonly visible?: boolean
  readonly onDismiss?: () => void
  readonly children?: React.ReactNode
}

const native = vi.hoisted((): { dismissed: (() => void) | undefined } => ({ dismissed: undefined }))

vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  Modal: ({ visible = true, onDismiss, children }: FakeModalProps) => {
    native.dismissed = onDismiss
    return visible ? children : null
  },
}))

const log: string[] = []

function Host(): React.JSX.Element | null {
  const [open, setOpen] = React.useState(true)
  if (!open) return null
  return React.createElement(RowsMenu, {
    visible: true,
    label: 'More actions',
    anchor: null,
    rows: [{ id: 'share', label: 'Share', onPress: () => log.push('ran') }],
    onClose: () => {
      log.push('closed')
      setOpen(false)
    },
  })
}

beforeEach(() => {
  log.length = 0
  vi.useFakeTimers()
  setTestPlatform('ios')
  setTestViewport({ width: 390, height: 844 })
  mountScreen(React.createElement(Host))
  // The slide ends at once here: from now on only the system's dismissal is awaited.
  fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('an action picked on an iOS sheet', () => {
  it('runs as soon as iOS reports the dismissal, and the stand-in timer does not run it again', () => {
    act(() => {
      vi.advanceTimersByTime(MODAL_DISMISS_SETTLE_MS - 1)
    })
    expect(log).toEqual([])
    act(() => native.dismissed?.())
    expect(log).toEqual(['closed', 'ran'])
    act(() => {
      vi.advanceTimersByTime(2 * MODAL_DISMISS_SETTLE_MS)
    })
    expect(log).toEqual(['closed', 'ran'])
  })

  it('still runs when iOS never reports it', () => {
    act(() => {
      vi.advanceTimersByTime(MODAL_DISMISS_SETTLE_MS)
    })
    expect(log).toEqual(['closed', 'ran'])
  })
})
