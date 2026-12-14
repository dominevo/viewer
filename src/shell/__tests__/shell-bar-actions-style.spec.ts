/**
 * @vitest-environment jsdom
 *
 * `actionsStyle: 'bar'` (planning#1219): the camera detail's actions, `⋯` and status badges are
 * drawn in ONE glass pill, the Cameras card's `GlassActionBar`; without the opt-in the bar keeps
 * its loose glyphs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { Lightbulb, Move, Settings } from '../../lib/icons.js'
import { ShellBar } from '../ShellBar.js'
import type { ShellActionDecl } from '../shell-frame-types.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const act = (id: string, icon: ShellActionDecl['icon'], onPress = () => undefined): ShellActionDecl => ({
  id,
  icon,
  label: id,
  testID: `act-${id}`,
  onPress,
})

function bar(props: { actionsStyle?: 'bar'; actions: readonly ShellActionDecl[]; overflow?: readonly ShellActionDecl[] }) {
  return mountScreen(
    React.createElement(ShellBar, {
      testID: 'bar',
      railShown: false,
      actions: props.actions,
      overflowActions: props.overflow ?? [],
      right: React.createElement('span', { 'data-testid': 'badges' }, 'b'),
      ...(props.actionsStyle === undefined ? {} : { actionsStyle: props.actionsStyle }),
    }),
  )
}

describe('ShellBar actionsStyle', () => {
  it('bar: actions and badges live inside the glass pill, and pressing works', () => {
    const onPress = vi.fn()
    const { container } = bar({
      actionsStyle: 'bar',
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
      actionsStyle: 'bar',
      actions: [act('ptz', Move)],
      overflow: [act('settings', Settings)],
    })
    const pill = container.querySelector('[data-testid="bar-actions"]')
    expect(pill?.contains(container.querySelector('[data-testid="bar-overflow"]'))).toBe(true)
  })

  it('without the opt-in no pill is drawn', () => {
    const { container } = bar({ actions: [act('linked', Lightbulb)] })
    expect(container.querySelector('[data-testid="bar-actions"]')).toBeNull()
    expect(container.querySelector('[data-testid="act-linked"]')).not.toBeNull()
  })
})
