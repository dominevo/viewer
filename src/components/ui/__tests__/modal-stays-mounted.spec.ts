/**
 * @vitest-environment jsdom
 *
 * The sheets of planning#1777 close by saying `visible={false}`: none of them leaves the tree with its Modal open.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { modalSpy, resetModalSpy } from '../../../testing/modal-spy.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { ClipStageView } from '../../camera/clips/ClipStageView.js'
import { ClipExportModal } from '../../camera/theater/ClipExportModal.js'
import { AppIconRow } from '../../../screens/settings/AppIconRow.js'
import { RetrainScreen } from '../../../screens/retrain/RetrainScreen.js'
import { SelectorSurface } from '../selector/SelectorSurface.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('react-native', async (importOriginal) =>
  (await import('../../../testing/modal-spy.js')).modalSpyModule(importOriginal),
)
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('expo-alternate-app-icons', () => ({
  supportsAlternateIcons: true,
  getAppIconName: () => null,
  setAlternateAppIcon: async (name: string | null) => name,
}))

beforeEach(() => {
  setTestPlatform('ios')
  resetModalSpy()
})
afterEach(cleanup)

const themed = (node: React.ReactElement): React.ReactElement => React.createElement(ThemeProvider, null, node)
const visibles = (): (string | null)[] => screen.queryAllByTestId('modal').map((m) => m.getAttribute('data-visible'))

/** Open, then closed by its owner. */
function closesWithoutLeaving(element: (open: boolean) => React.ReactElement): void {
  const view = render(element(true))
  expect(visibles()).toEqual(['true'])
  act(() => view.rerender(element(false)))
  expect(visibles()).toEqual(['false'])
  expect(modalSpy.log).not.toContain('unmount')
}

describe.each(['sheet', 'popover'] as const)('the selector surface as a %s', (presentation) => {
  it('closes its Modal and stays', () => {
    closesWithoutLeaving((visible) =>
      themed(
        React.createElement(SelectorSurface, {
          label: 'Pick',
          visible,
          onClose: () => {},
          presentation,
          anchor: presentation === 'sheet' ? null : { x: 0, y: 0, width: 10, height: 10 },
          children: null,
        }),
      ),
    )
  })
})

describe('the clip stage', () => {
  it('closes its Modal and stays', () => {
    let close = (): void => {}
    function Host(): React.ReactElement {
      const [open, setOpen] = React.useState(true)
      close = () => setOpen(false)
      return React.createElement(ClipStageView, {
        playback: {},
        onPrev: null,
        onNext: null,
        onClose: () => {},
        stage: open ? { kind: 'refused', reason: 'no' } : { kind: 'closed' },
      } as never)
    }
    mountScreen(React.createElement(Host))
    expect(visibles()).toEqual(['true'])
    act(() => close())
    expect(visibles()).toEqual(['false'])
    expect(modalSpy.log).not.toContain('unmount')
  })
})

describe('the clip export dialog', () => {
  it('closes its Modal and stays', () => {
    closesWithoutLeaving((visible) =>
      themed(React.createElement(ClipExportModal, { visible, options: [], phase: { kind: 'idle' }, onPick: () => {}, onClose: () => {} })),
    )
  })

  it('the timeline keeps it mounted after the pick is gone', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'components', 'camera', 'theater', 'TheaterTimeline.tsx'), 'utf8')
    expect(source).toContain('useHeldWhileOpen(qualityPick, qualityPick !== null)')
    expect(source).toContain('{heldPick !== null ? (')
    expect(source).toContain('visible={qualityPick !== null}')
  })
})

describe('the app icon sheet', () => {
  it('closes its Modal and stays', () => {
    mountScreen(React.createElement(AppIconRow))
    act(() => void fireEvent.click(screen.getByText('App icon')))
    expect(visibles()).toEqual(['true'])
    act(() => void fireEvent.click(screen.getAllByLabelText('Close').at(-1)!))
    expect(visibles()).toEqual(['false'])
    expect(modalSpy.log).not.toContain('unmount')
  })
})

describe('the Retrain collection sheet', () => {
  it('is in the tree while closed, saying visible=false', async () => {
    mountScreen(React.createElement(RetrainScreen))
    await screen.findByTestId('retrain-toolbar')
    expect(visibles()).toContain('false')
  })
})
