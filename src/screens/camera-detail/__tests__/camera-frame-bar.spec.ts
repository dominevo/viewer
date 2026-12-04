/**
 * @vitest-environment jsdom
 *
 * The camera detail wears the shell frame's top bar (planning#915 S8), in its title-less form:
 * ‹, the picture's navigation and context at the left, the controls that act on the camera at
 * the right, and NO title. The timeline column carries no toolbar row of its own, on a phone
 * and on a wide window; fill mode (the landscape drawer) stays immersive and keeps its row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { inFrame } from '../../../testing/in-frame.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import {
  setTestViewport,
  IPAD_LANDSCAPE,
  IPHONE_LANDSCAPE,
  IPHONE_PORTRAIT,
} from '../../../testing/viewport-control.js'
import { useShellHeaderStore } from '../../../shell/shell-header-store.js'
import { DEFAULTS } from '../../../store/settings-store.js'
import { CameraDetailScreen } from '../../CameraDetailScreen.js'
import { detailShapeTestId } from '../detail-layout.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const CAMERAS = [
  { id: 1, name: 'Front door', isCamera: true, online: true },
  { id: 5, name: 'Garden', isCamera: true, online: true },
]

const LEFT = ['timeline-date-pill', 'timeline-nav-camera'] as const
const RIGHT = ['timeline-action-linked', 'timeline-action-settings', 'timeline-action-quality'] as const

beforeEach(() => {
  setTestPlatform('ios')
  useShellHeaderStore.setState({ owners: [] })
})

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

async function open(): Promise<HTMLElement> {
  const { container } = mountScreen(inFrame(React.createElement(CameraDetailScreen, { deviceId: 1 })), {
    hub: { 'deviceManager.listAll': CAMERAS },
    pathname: '/camera/1',
  })
  await act(async () => undefined)
  return container
}

const byId = (root: HTMLElement, id: string): Element | null => root.querySelector(`[data-testid="${id}"]`)

/** `a` comes before `b` in document order. */
function before(a: Element | null, b: Element | null): boolean {
  if (a === null || b === null) return false
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

describe('a phone in portrait', () => {
  it('draws the frame bar: ‹, the left actions, then the right ones', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    const bar = byId(root, 'shell-top-bar')
    expect(bar).not.toBeNull()
    const back = byId(root, 'shell-back')
    expect(back).not.toBeNull()
    for (const id of [...LEFT, ...RIGHT]) expect(bar?.querySelector(`[data-testid="${id}"]`), id).not.toBeNull()
    expect(before(back, byId(root, LEFT[0]))).toBe(true)
    expect(before(byId(root, LEFT[1]), byId(root, RIGHT[0]))).toBe(true)
  })

  it('has no title: the camera name is not in the bar and no heading is drawn', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const bar = byId(await open(), 'shell-top-bar')
    expect(bar?.textContent ?? '').not.toContain('Front door')
    expect(bar?.querySelector('[role="heading"]')).toBeNull()
  })

  it('the timeline column has no toolbar row of its own', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    expect(byId(root, 'timeline-nav-capsule')).toBeNull()
    expect(byId(root, 'timeline-actions-capsule')).toBeNull()
    expect(root.querySelectorAll('[data-testid="timeline-date-pill"]')).toHaveLength(1)
  })
})

describe('a wide window', () => {
  it('has ONE bar with the actions, and the rail column has no header', async () => {
    setTestViewport(IPAD_LANDSCAPE)
    const root = await open()
    expect(byId(root, detailShapeTestId('wide'))).not.toBeNull()
    expect(root.querySelectorAll('[data-testid="shell-top-bar"]')).toHaveLength(1)
    const bar = byId(root, 'shell-top-bar')
    for (const id of [...LEFT.slice(0, 1), ...RIGHT]) expect(bar?.querySelector(`[data-testid="${id}"]`), id).not.toBeNull()
    expect(byId(root, 'timeline-nav-capsule')).toBeNull()
    expect(byId(root, 'timeline-actions-capsule')).toBeNull()
  })
})

describe('fill mode', () => {
  it('stays immersive: no frame bar, the drawer keeps its own row', async () => {
    setTestViewport(IPHONE_LANDSCAPE)
    const root = await open()
    expect(byId(root, 'shell-top-bar')).toBeNull()
    expect(byId(root, 'timeline-nav-capsule')).not.toBeNull()
  })
})

describe('the navigation-bar-on-stream setting is gone', () => {
  it('is not in the settings document', () => {
    expect('navBarOnStream' in DEFAULTS.stream).toBe(false)
  })
})
