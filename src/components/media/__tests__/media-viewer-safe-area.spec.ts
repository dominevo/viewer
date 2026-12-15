/**
 * @vitest-environment jsdom
 *
 * MediaViewerModal — its close control must sit inside the safe area of the Modal's OWN window.
 * A raw Modal is a separate native window; insets from the root provider read 0 when it is
 * presented over a sheet, so the content needs its own SafeAreaProvider (#1271).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('react-native-safe-area-context', async () => {
  const actual = await vi.importActual<typeof import('react-native-safe-area-context')>('react-native-safe-area-context')
  return {
    ...actual,
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('div', { 'data-testid': 'modal-safe-area-provider' }, children),
  }
})

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { MediaViewerModal } from '../MediaViewerModal.js'

afterEach(cleanup)

describe('MediaViewerModal safe area', () => {
  it('renders its body (and so the close control) inside its own SafeAreaProvider', () => {
    render(
      React.createElement(ThemeProvider, null, React.createElement(MediaViewerModal, {
        visible: true,
        title: 't',
        media: { kind: 'unavailable', message: 'gone', severity: 'muted' },
        metaRows: [],
        accent: 'transparent',
        mediaId: 'm',
        onMediaError: () => undefined,
        closeLabel: 'Close viewer',
        onClose: () => undefined,
      })),
    )
    const provider = screen.getByTestId('modal-safe-area-provider')
    expect(provider.contains(screen.getByLabelText('Close viewer'))).toBe(true)
  })
})
