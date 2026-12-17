/**
 * @vitest-environment jsdom
 *
 * #919 — a `TabTrigger asChild` renders through radix `Slot`, which MERGES the
 * trigger's style with the child's by object spread. A style ARRAY on the child
 * spreads into `{0: …, 1: …}` and react-dom throws on `CSSStyleDeclaration`
 * (the web home screen crashed from 0.1.23). A bar action is mounted here under the
 * real `Slot`, exactly as a navigator would wrap it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { Slot } from '@radix-ui/react-slot'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { GlassActionBar } from '../../components/ui/GlassActionBar.js'
import { Search } from '../../lib/icons.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const slotWrap = (children: React.ReactElement): React.JSX.Element =>
  React.createElement(Slot, { style: { flexShrink: 0 } } as React.ComponentProps<typeof Slot>, children)

describe('an asChild slot over a bar action (#919)', () => {
  it('renders without throwing', () => {
    const action = { id: 'a', icon: Search, label: 'Search', testID: 'bar-action', onPress: () => undefined }
    const view = mountScreen(slotWrap(React.createElement(GlassActionBar, { items: [action] })))
    expect(view.getByTestId('bar-action')).toBeTruthy()
  })
})
