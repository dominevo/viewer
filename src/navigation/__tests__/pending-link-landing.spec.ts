/**
 * @vitest-environment jsdom
 *
 * The signed-in index lands on the link the cold start was opening. The index renders and mounts the
 * landing more than once before the link's route is up, so the link must survive a re-render AND a remount, and
 * is spent only when the connected subtree mounts.
 */
import { readFileSync } from 'node:fs'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const redirects: string[] = []
vi.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    redirects.push(href)
    return null
  },
}))
vi.mock('../../apps/app-store.js', () => ({ useAppStore: { getState: () => ({ replayIncomingLink: () => undefined }) } }))

import { PendingLinkLanding, PendingLinkSpent, STALE_STASH_MS } from '../PendingLinkLanding.js'
import { _resetPendingDeepLink, discardPendingDeepLink, stashPendingDeepLink } from '../pending-deep-link.js'

let bump: () => void = () => undefined
function Shell(): React.JSX.Element {
  const [, setN] = React.useState(0)
  bump = () => setN((n) => n + 1)
  return React.createElement(PendingLinkLanding)
}

afterEach(() => {
  cleanup()
  redirects.length = 0
  _resetPendingDeepLink()
})

describe('PendingLinkLanding', () => {
  it('keeps the stashed link across a re-render', () => {
    stashPendingDeepLink('/apps/notifications?section=rules')
    render(React.createElement(Shell))
    act(() => bump())
    act(() => bump())
    expect(new Set(redirects)).toEqual(new Set(['/apps/notifications?section=rules']))
  })

  it('keeps the stashed link across an unmount and a fresh mount', () => {
    stashPendingDeepLink('/apps/notifications?section=rules')
    render(React.createElement(PendingLinkLanding)).unmount()
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual(['/apps/notifications?section=rules', '/apps/notifications?section=rules'])
  })

  it('is spent once the connected subtree is mounted after the hand-out', () => {
    stashPendingDeepLink('/settings')
    render(React.createElement(PendingLinkLanding)).unmount()
    render(React.createElement(PendingLinkSpent))
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual(['/settings', '/cameras'])
  })

  it('is not spent by a connected mount that came before the hand-out (the gate flips once before its redirect)', () => {
    stashPendingDeepLink('/settings')
    render(React.createElement(PendingLinkSpent))
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual(['/settings'])
  })

  it('lands on the cameras with nothing stashed', () => {
    render(React.createElement(Shell))
    expect(redirects).toEqual(['/cameras'])
  })

  it('drops a stash that no redirect reached: a connected mount that stays past the grace period', () => {
    vi.useFakeTimers()
    try {
      stashPendingDeepLink('/settings')
      render(React.createElement(PendingLinkSpent))
      act(() => vi.advanceTimersByTime(STALE_STASH_MS + 1))
      render(React.createElement(PendingLinkLanding))
      expect(redirects).toEqual(['/cameras'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the stash when the gate redirect unmounts the early connected mount', () => {
    vi.useFakeTimers()
    try {
      stashPendingDeepLink('/settings')
      render(React.createElement(PendingLinkSpent)).unmount()
      act(() => vi.advanceTimersByTime(STALE_STASH_MS + 1))
      render(React.createElement(PendingLinkLanding))
      expect(redirects).toEqual(['/settings'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('sign-out discards a handed-out or stashed link', () => {
    stashPendingDeepLink('/settings')
    render(React.createElement(PendingLinkLanding)).unmount()
    discardPendingDeepLink()
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual(['/settings', '/cameras'])
  })
})

describe('the routes wire the landing and the spend', () => {
  const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')

  it('the index renders PendingLinkLanding', () => {
    expect(read('../../../app/index.tsx')).toContain('<PendingLinkLanding />')
  })

  it('the connected (app) layout mounts PendingLinkSpent', () => {
    expect(read('../../../app/(app)/_layout.tsx')).toContain('<PendingLinkSpent />')
  })

  it('sign-out discards the pending link', () => {
    expect(read('../../app/ServerProvider.tsx')).toMatch(/signOut = useCallback[\s\S]{0,400}discardPendingDeepLink\(\)/)
  })
})
