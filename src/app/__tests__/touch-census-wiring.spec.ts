/**
 * @vitest-environment jsdom
 *
 * Where the touch census of planning#1777 is fed: the app root (raw touches, responder calls, the app's state), every
 * modal frame (its name while visible) and the camera page. None of it claims a touch, and the web has none of it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook } from '@testing-library/react'

import { useRootTouchProbe } from '../use-root-touch-probe.js'
import { log } from '../../lib/logger.js'
import { openModalNames } from '../../lib/open-modals.js'
import { CENSUS_AFTER_ACTIVE_MS, resetTouchCensus } from '../../lib/touch-census.js'
import { TopScreenCensus, useCameraTouchCensus } from '../../lib/use-camera-touch-census.js'
import { emitAppState, setTestAppState } from '../../testing/app-state-control.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { AnchoredMenu } from '../../components/ui/AnchoredMenu.js'
import { SheetModal } from '../../components/ui/SheetModal.js'
import '../i18n.js'

vi.mock('expo-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('expo-router')>()),
  usePathname: () => '/media/home/Alice/clip.mp4',
  useSegments: () => ['(app)', 'media', '[...place]'],
}))
vi.mock('../../lib/logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

const census = (): Record<string, unknown>[] =>
  vi.mocked(log.info).mock.calls.filter((call) => call[1] === 'touch census').map((call) => call[2] as Record<string, unknown>)

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  setTestAppState('active')
  vi.mocked(log.info).mockClear()
  resetTouchCensus()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setTestPlatform('ios')
})

describe('the app root', () => {
  function mountRoot(): ReturnType<typeof useRootTouchProbe> {
    const root = renderHook(() => useRootTouchProbe())
    renderHook(() => useCameraTouchCensus(7))
    return root.result.current
  }

  it('counts raw touches and responder calls, never claiming the touch', () => {
    const probe = mountRoot()
    probe.onTouchStartCapture()
    expect(probe.onStartShouldSetResponderCapture()).toBe(false)
    act(() => emitAppState('inactive'))
    expect(census()).toEqual([expect.objectContaining({ rawTouches: 1, responderCalls: 1, when: 'inactive' })])
  })

  it('has none of it on the web', () => {
    setTestPlatform('web')
    const probe = mountRoot()
    probe.onTouchStartCapture()
    act(() => void vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS))
    act(() => emitAppState('inactive'))
    expect(census()).toEqual([])
  })
})

describe('the modal frames say which of them are up', () => {
  const themed = (node: React.ReactElement): React.ReactElement => React.createElement(ThemeProvider, null, node)

  it('a sheet, by its testID, only while visible', () => {
    const sheet = (visible: boolean): React.ReactElement =>
      themed(React.createElement(SheetModal, { visible, onClose: () => {}, testID: 'edit-sheet', children: null }))
    const view = render(sheet(true))
    expect(openModalNames()).toEqual(['edit-sheet'])
    view.rerender(sheet(false))
    expect(openModalNames()).toEqual([])
  })

  it('an anchored menu', () => {
    const menu = (visible: boolean): React.ReactElement =>
      themed(React.createElement(AnchoredMenu, { visible, onRequestClose: () => {}, anchor: { x: 0, y: 0, width: 1, height: 1 }, children: null }))
    const view = render(menu(true))
    expect(openModalNames()).toEqual(['menu'])
    view.unmount()
    expect(openModalNames()).toEqual([])
  })
})

describe('the screen on top', () => {
  it('is logged as its route pattern, never the path', () => {
    render(React.createElement(TopScreenCensus))
    renderHook(() => useRootTouchProbe())
    renderHook(() => useCameraTouchCensus(7))
    act(() => emitAppState('inactive'))
    expect(census()[0]).toMatchObject({ screen: '/(app)/media/[...place]' })
    expect(JSON.stringify(vi.mocked(log.info).mock.calls)).not.toContain('Alice')
  })
})

describe('the camera page feeds it', () => {
  const source = (path: string): string => readFileSync(join(process.cwd(), 'src', path), 'utf8')

  it('opens a visit, counts gesture begins and the player frame\'s touches', () => {
    const screen = source('screens/CameraDetailScreen.tsx')
    expect(screen).toContain('useCameraTouchCensus(deviceId)')
    expect(screen).toContain("if (phase === 'begin') noteGestureBegin()")
    expect(source('live/LiveViewWebView.tsx')).toContain('notePlayerTouch()')
  })

  it('every frame that draws a modal on the camera page names itself', () => {
    for (const path of [
      'components/ui/DialogHost.tsx',
      'components/camera/theater/PlaybackBarPopover.tsx',
      'components/camera/theater/ClipExportModal.tsx',
      'components/camera/clips/ClipStageView.tsx',
      'components/media/MediaViewerModal.tsx',
      'components/accessory-controls/control-atoms.tsx',
    ]) {
      expect(source(path), path).toContain('useOpenModalName(')
    }
  })

  it('the screen on top comes from the root layout', () => {
    expect(readFileSync(join(process.cwd(), 'app', '_layout.tsx'), 'utf8')).toContain('<TopScreenCensus />')
  })
})
