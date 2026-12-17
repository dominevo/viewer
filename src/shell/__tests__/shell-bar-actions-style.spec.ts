/**
 * @vitest-environment jsdom
 *
 * The shell bar's actions (planning#1219, #1302): the actions, `⋯` and status badges are always
 * drawn in ONE glass pill, the standard `GlassActionBar`; the left actions have a pill of their
 * own. There is no loose-glyph style any more.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { Lightbulb, Move, Settings } from '../../lib/icons.js'
import { ShellBar } from '../ShellBar.js'
import type { ShellActionDecl } from '../shell-frame-types.js'

const tapped = vi.hoisted(() => vi.fn())
vi.mock('../../lib/haptics.js', () => ({ hapticTap: tapped, hapticSuccess: vi.fn(), hapticWarning: vi.fn(), hapticSelect: vi.fn() }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => {
  cleanup()
  tapped.mockClear()
})

const act = (id: string, icon: ShellActionDecl['icon'], onPress = () => undefined): ShellActionDecl => ({
  id,
  icon,
  label: id,
  testID: `act-${id}`,
  onPress,
})

function bar(props: { leftActions?: readonly ShellActionDecl[]; actions: readonly ShellActionDecl[]; overflow?: readonly ShellActionDecl[] }) {
  return mountScreen(
    React.createElement(ShellBar, {
      testID: 'bar',
      railShown: false,
      actions: props.actions,
      ...(props.leftActions === undefined ? {} : { leftActions: props.leftActions }),
      overflowActions: props.overflow ?? [],
      right: React.createElement('span', { 'data-testid': 'badges' }, 'b'),
    }),
  )
}

describe('ShellBar actions pill', () => {
  it('bar: actions and badges live inside the glass pill, and pressing works', () => {
    const onPress = vi.fn()
    const { container } = bar({
      actions: [act('linked', Lightbulb, onPress), act('ptz', Move)],
    })
    const pill = container.querySelector('[data-testid="bar-actions"]')
    expect(pill).not.toBeNull()
    expect(pill?.contains(container.querySelector('[data-testid="act-linked"]'))).toBe(true)
    expect(pill?.contains(container.querySelector('[data-testid="act-ptz"]'))).toBe(true)
    expect(pill?.contains(container.querySelector('[data-testid="badges"]'))).toBe(true)
    fireEvent.click(container.querySelector('[data-testid="act-linked"]') as Element)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('bar: what the fit moved still gets its ⋯ segment inside the pill', () => {
    const { container } = bar({
      actions: [act('ptz', Move)],
      overflow: [act('settings', Settings)],
    })
    const pill = container.querySelector('[data-testid="bar-actions"]')
    expect(pill?.contains(container.querySelector('[data-testid="bar-overflow"]'))).toBe(true)
  })

  it('a lone action is still a pill, never a loose glyph', () => {
    const { container } = bar({ actions: [act('linked', Lightbulb)] })
    const pill = container.querySelector('[data-testid="bar-actions"]')
    expect(pill?.contains(container.querySelector('[data-testid="act-linked"]'))).toBe(true)
  })
})

describe('ShellBar left actions pill (planning#1294)', () => {
  const left = [act('dayPrev', Lightbulb), { ...act('date', Move), caption: 'Oggi', appearance: 'pill' as const }, act('camera', Settings)]

  it('bar: the left actions share ONE glass pill, separate from the right one, and pressing works', () => {
    const onPress = vi.fn()
    const { container } = bar({
      leftActions: [act('dayPrev', Lightbulb, onPress), ...left.slice(1)],
      actions: [act('ptz', Move)],
    })
    const pill = container.querySelector('[data-testid="bar-left-actions"]')
    expect(pill).not.toBeNull()
    for (const id of ['dayPrev', 'date', 'camera']) {
      expect(pill?.contains(container.querySelector(`[data-testid="act-${id}"]`))).toBe(true)
    }
    const right = container.querySelector('[data-testid="bar-actions"]')
    expect(right).not.toBeNull()
    expect(right?.contains(container.querySelector('[data-testid="act-date"]'))).toBe(false)
    fireEvent.click(container.querySelector('[data-testid="act-dayPrev"]') as Element)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('no left actions, no left pill', () => {
    const { container } = bar({ actions: [act('ptz', Move)] })
    expect(container.querySelector('[data-testid="bar-left-actions"]')).toBeNull()
  })
})

describe('one haptic per press on a glass pill item', () => {
  it.each(['left', 'right'] as const)('%s pill', (side) => {
    const { container } = bar({
      leftActions: [act('l1', Lightbulb)],
      actions: [act('r1', Move)],
    })
    fireEvent.click(container.querySelector(`[data-testid="act-${side === 'left' ? 'l1' : 'r1'}"]`) as Element)
    expect(tapped).toHaveBeenCalledTimes(1)
  })
})
