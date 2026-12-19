/**
 * @vitest-environment jsdom
 *
 * The camera detail puts its controls IN the one shell bar (planning#915 S8, planning#964), in its
 * title-less form: ‹, the picture's navigation and context at the
 * left, the controls that act on the camera at the right, and NO title. The timeline column carries no toolbar row of its own, on a phone
 * and on a wide window; fill mode (the landscape drawer) stays immersive and keeps its row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { resetRouterStub, routerCalls, setTestPathname } from '../../../testing/native-stubs/expo-router.js'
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

/** ‹ date › then the camera switch, flat at the left on every width (planning#1294). */
const LEFT = ['timeline-day-prev', 'timeline-date-pill', 'timeline-day-next', 'timeline-nav-camera'] as const
/**
 * The stream quality is not a header button where the playback bar holds it (planning#1197): the
 * bar's selector is the one place. The header keeps only the linked-devices and settings glyphs.
 */
const QUALITY_HEADER = 'timeline-action-quality'
const QUALITY_BAR = 'playback-bar-chip'
const RIGHT = ['timeline-action-linked', 'timeline-action-settings'] as const

/**
 * The chip's width depends on the day number: a two-digit day ("10") is as wide as the compact
 * "Today" caption makes the bar, a one-digit day is not. Pin the calendar (only `Date`, the specs
 * wait on real timers) to a one-digit day, local noon, so the bar they measure never depends on
 * the day the suite runs.
 */
const PINNED_NOW = new Date(2026, 11, 9, 12, 0, 0)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: PINNED_NOW })
  setTestPlatform('ios')
  useShellHeaderStore.setState({ owners: [] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setTestPlatform('ios')
})

async function open(
  cameras: readonly object[] = CAMERAS,
  extraHub: Record<string, unknown> = {},
): Promise<HTMLElement> {
  const { container } = mountScreen(inFrame(React.createElement(CameraDetailScreen, { deviceId: 1 })), {
    hub: { 'deviceManager.listAll': cameras, ...extraHub },
    pathname: '/camera/1',
  })
  await act(async () => undefined)
  return container
}

/** Let the queries the screen asks (battery, link) answer. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 80))
  })
}

const byId = (root: HTMLElement, id: string): Element | null => root.querySelector(`[data-testid="${id}"]`)

/** `a` comes before `b` in document order. */
function before(a: Element | null, b: Element | null): boolean {
  if (a === null || b === null) return false
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

describe('a phone in portrait', () => {
  it('ONE bar: the page draws no header row of its own (planning#964)', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    expect(root.querySelectorAll('[data-testid="shell-top-bar"]')).toHaveLength(1)
    expect(byId(root, 'screen-toolbar')).toBeNull()
    expect(byId(root, 'shell-top-bar-bell')).toBeNull()
  })

  it('draws the frame bar: ‹, the left actions, then the right ones', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    const bar = byId(root, 'shell-top-bar')
    expect(bar).not.toBeNull()
    const back = byId(root, 'shell-back')
    expect(back).not.toBeNull()
    for (const id of [...LEFT, ...RIGHT]) expect(bar?.querySelector(`[data-testid="${id}"]`), id).not.toBeNull()
    expect(before(back, byId(root, LEFT[0]))).toBe(true)
    expect(before(byId(root, 'timeline-day-prev'), byId(root, 'timeline-date-pill'))).toBe(true)
    expect(before(byId(root, 'timeline-date-pill'), byId(root, 'timeline-day-next'))).toBe(true)
    expect(before(byId(root, 'timeline-day-next'), byId(root, 'timeline-nav-camera'))).toBe(true)
    expect(before(byId(root, 'timeline-nav-camera'), byId(root, RIGHT[0]))).toBe(true)
    // The playback bar holds the quality selector, so the header does not draw its button.
    expect(bar?.querySelector(`[data-testid="${QUALITY_HEADER}"]`)).toBeNull()
    expect(byId(root, QUALITY_BAR)).not.toBeNull()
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
    expect(root.querySelectorAll('[data-testid="screen-toolbar"]')).toHaveLength(0)
    const bar = byId(root, 'shell-top-bar')
    for (const id of [...LEFT.slice(0, 3), ...RIGHT]) expect(bar?.querySelector(`[data-testid="${id}"]`), id).not.toBeNull()
    expect(byId(root, 'timeline-nav-capsule')).toBeNull()
    expect(byId(root, 'timeline-actions-capsule')).toBeNull()
  })
})

describe('fill mode', () => {
  it('stays immersive: no frame bar, the drawer keeps its own row', async () => {
    setTestViewport(IPHONE_LANDSCAPE)
    const root = await open()
    expect(byId(root, 'shell-top-bar')).toBeNull()
    expect(byId(root, 'shell-top-bar')).toBeNull()
    expect(byId(root, 'timeline-nav-capsule')).not.toBeNull()
  })
})

describe('the navigation-bar-on-stream setting is gone', () => {
  it('is not in the settings document', () => {
    expect('navBarOnStream' in DEFAULTS.stream).toBe(false)
  })
})

/** A battery camera with PTZ, a Wi-Fi link and every status badge (the worst case for room). */
const BUSY_CAMERA = [
  { ...CAMERAS[0], features: ['pan-tilt-zoom', 'battery-operated'] },
  CAMERAS[1],
]
const BUSY_HUB = {
  'battery.getStatus': { percentage: 64, charging: 'none' },
  'deviceManager.getBindings': { entries: [{ capName: 'network-link' }] },
  'networkLink.getStatus': { type: 'wifi', signal: 70 },
}

describe('each control keeps its gate', () => {
  it('the camera switch is absent where the app does not offer it (a tablet)', async () => {
    setTestViewport(IPAD_LANDSCAPE)
    expect(byId(await open(), 'timeline-nav-camera')).toBeNull()
  })

  it('PTZ is absent for a camera without it, and drawn for one that has it', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    expect(byId(await open(), 'timeline-action-ptz')).toBeNull()
    cleanup()
    // A wide window: on a phone with three badges even PTZ may go behind ⋯ (the fit specs pin it).
    setTestViewport(IPAD_LANDSCAPE)
    expect(byId(await open(BUSY_CAMERA, BUSY_HUB), 'timeline-action-ptz')).not.toBeNull()
  })

  it('Back leaves the camera', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    resetRouterStub()
    setTestPathname('/camera/1')
    const back = byId(root, 'shell-back')
    expect(back).not.toBeNull()
    act(() => {
      fireEvent.click(back as Element)
    })
    expect(routerCalls().map((c) => c.kind)).toContain('dismissTo')
  })
})

describe('the quality menu', () => {
  it('opens from the playback bar selector, picking a tier is applied, and the menu closes', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    const button = (): Element => {
      const el = byId(root, QUALITY_BAR)
      if (el === null) throw new Error('no quality button')
      return el
    }
    const before = button().getAttribute('aria-label')
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(0)
    act(() => {
      fireEvent.click(button())
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60))
    })
    // The menu lists every tier.
    const rows = (): Element[] => [...document.querySelectorAll('[role="menuitem"]')]
    // The chip's one menu lists the speeds too; the quality section is the tiers.
    expect(rows().map((el) => el.textContent)).toEqual(expect.arrayContaining(['Auto', 'High', 'Medium', 'Low']))
    const row = rows().find((el) => el.getAttribute('data-testid') === 'playback-bar-quality-option-low')
    expect(row, 'the Low row').toBeDefined()
    act(() => {
      fireEvent.click(row as Element)
    })
    await act(async () => undefined)
    expect(button().getAttribute('aria-label')).not.toBe(before)
    expect(button().getAttribute('aria-label')).toContain('Low')
    expect(rows()).toHaveLength(0)
  })
})

describe('the status card', () => {
  it('opens from a badge in the bar', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open(BUSY_CAMERA, BUSY_HUB)
    await settle()
    const badge = [...(byId(root, 'shell-top-bar')?.querySelectorAll('[role="button"]') ?? [])].find((el) =>
      /battery/i.test(el.getAttribute('aria-label') ?? ''),
    )
    expect(badge, 'the battery badge').toBeDefined()
    expect(root.querySelector('[data-testid="status-detail-card"]')).toBeNull()
    act(() => {
      fireEvent.click(badge as Element)
    })
    expect(root.querySelector('[data-testid="status-detail-card"]')).not.toBeNull()
  })
})

describe('room in the bar', () => {
  const PHONE_390 = { width: 390, height: 844 }
  const bar = (root: HTMLElement): Element => {
    const el = byId(root, 'shell-top-bar')
    if (el === null) throw new Error('no bar')
    return el
  }
  const has = (root: HTMLElement, id: string): boolean => bar(root).querySelector(`[data-testid="${id}"]`) !== null

  it('the quality choice is in the playback bar, never also in the header', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    expect(byId(root, QUALITY_BAR)?.textContent).toMatch(/Auto|High|Medium|Low/)
    expect(has(root, QUALITY_HEADER)).toBe(false)
  })

  it('the worst case at 390 pt lays out as it did with the day number: the caption yields, no control moves', async () => {
    setTestViewport(PHONE_390)
    const root = await open(BUSY_CAMERA, BUSY_HUB)
    await settle()
    // Date + camera at the left, the controls and three badges: with the quality button gone from
    // the header, either caption keeps every control a place.
    expect(byId(root, 'timeline-date-pill')?.textContent ?? '').toMatch(/^(Today|\d{1,2})$/)
    expect(has(root, 'timeline-date-pill')).toBe(true)
    expect(has(root, QUALITY_HEADER)).toBe(false)
    const labels = [...bar(root).querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '')
    expect(labels.some((l) => /^Battery/.test(l))).toBe(true)
    expect(labels.some((l) => /^Connection/.test(l))).toBe(true)
  })

  it('a phone keeps every left control in one glass pill; the chip caption yields before a control moves', async () => {
    setTestViewport(PHONE_390)
    const root = await open()
    await settle()
    // The arrows and the camera switch are the picture's navigation: all four stay in the bar, in
    // ONE glass pill that has no gap between its segments (planning#1294). The room it takes comes
    // out of the controls at the right (the fit specs pin which go behind ⋯); this camera has no
    // badges, so at 390 pt both controls still fit.
    expect(byId(root, 'timeline-date-pill')?.textContent ?? '').toMatch(/^(Today|\d{1,2})$/)
    for (const id of LEFT) expect(has(root, id), id).toBe(true)
    for (const id of RIGHT) expect(has(root, id), id).toBe(true)
    expect(has(root, 'shell-top-bar-overflow')).toBe(false)
    expect(byId(root, 'shell-top-bar-left-actions')).not.toBeNull()
    expect(byId(root, 'shell-top-bar-actions')).not.toBeNull()
  })

  it('a narrower phone keeps the badges and puts the rest behind ⋯', async () => {
    setTestViewport({ width: 320, height: 700 })
    const root = await open(BUSY_CAMERA, BUSY_HUB)
    await settle()
    const labels = [...bar(root).querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '')
    expect(labels.some((l) => /^Battery/.test(l))).toBe(true)
    expect(labels.some((l) => /^Connection/.test(l))).toBe(true)
    expect(has(root, QUALITY_HEADER)).toBe(false)
    expect(has(root, 'shell-top-bar-overflow')).toBe(true)
    // The caption never costs a control a place: either wording keeps the same set.
    expect(byId(root, 'timeline-date-pill')?.textContent ?? '').toMatch(/^(Today|\d{1,2})$/)
    // Behind ⋯ the control still works: the menu lists it.
    act(() => {
      fireEvent.click(byId(root, 'shell-top-bar-overflow') as Element)
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60))
    })
    const rows = [...document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent)
    expect(rows).not.toContain('Switch camera')
    // Settings (then quality) go behind ⋯ first; linked devices stays flat (planning#1371).
    expect(rows).toContain('View options')
    expect(rows).not.toContain('Linked devices')
    expect(has(root, 'timeline-action-linked')).toBe(true)
  })

  it('at 340 pt the compact left pill and tight badges keep the high-priority actions flat; quality leaves first', async () => {
    setTestViewport({ width: 340, height: 700 })
    const root = await open(BUSY_CAMERA, BUSY_HUB)
    await settle()
    expect(has(root, 'timeline-action-linked')).toBe(true)
    expect(has(root, QUALITY_HEADER)).toBe(false)
  })
})

describe('the day arrows seek through the date picker\'s commit (planning#1294)', () => {
  const pill = (root: HTMLElement): string => byId(root, 'timeline-date-pill')?.textContent ?? ''
  const isDisabled = (el: Element | null): boolean =>
    el?.getAttribute('aria-disabled') === 'true' || el?.hasAttribute('disabled') === true
  // The arrow is the pressable inside its capsule; the test id sits on the pressable itself.
  const press = (root: HTMLElement, id: string): void => {
    const el = byId(root, id)
    expect(el, id).not.toBeNull()
    fireEvent.click(el as Element)
  }

  it('› is disabled on today, ‹ is not', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    await settle()
    expect(isDisabled(byId(root, 'timeline-day-next'))).toBe(true)
    expect(isDisabled(byId(root, 'timeline-day-prev'))).toBe(false)
  })

  it('‹ commits yesterday at the same time: the chip reads yesterday and › wakes up', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    await settle()
    expect(pill(root)).toMatch(/Today|9/)
    press(root, 'timeline-day-prev')
    await settle()
    expect(pill(root)).toMatch(/Yday|8/)
    expect(isDisabled(byId(root, 'timeline-day-next'))).toBe(false)
  })

  it('› from yesterday lands back on today (the clamp itself is day-step.spec): › disabled again', async () => {
    setTestViewport(IPHONE_PORTRAIT)
    const root = await open()
    await settle()
    press(root, 'timeline-day-prev')
    await settle()
    press(root, 'timeline-day-next')
    await settle()
    expect(pill(root)).toMatch(/Today|9/)
    expect(isDisabled(byId(root, 'timeline-day-next'))).toBe(true)
  })
})
