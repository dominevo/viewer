/**
 * @vitest-environment jsdom
 *
 * #919 — a `TabTrigger asChild` renders through radix `Slot`, which MERGES the
 * trigger's style with the child's by object spread. A style ARRAY on the child
 * spreads into `{0: …, 1: …}` and react-dom throws on `CSSStyleDeclaration`
 * (the web home screen crashed from 0.1.23). The bell is mounted here under the
 * real `Slot`, exactly as the navigator wraps it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { Slot } from '@radix-ui/react-slot'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { RootActionButton } from '../../shell/ShellTopBar.js'
import { viewerRootActions } from '../../shell/viewer-app.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const slotWrap = (children: React.ReactElement): React.JSX.Element =>
  React.createElement(Slot, { style: { flexShrink: 0 } } as React.ComponentProps<typeof Slot>, children)

describe('an asChild slot over a root action (#919)', () => {
  it.each(['/cameras', '/notifications'])('renders without throwing on %s', (pathname) => {
    const [bell] = viewerRootActions({ label: 'Notifications', open: () => undefined })
    const view = mountScreen(slotWrap(React.createElement(RootActionButton, { action: { ...bell, active: pathname === '/notifications' } })))
    expect(view.getByTestId('shell-top-bar-bell')).toBeTruthy()
  })
})
