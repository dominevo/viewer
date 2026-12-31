// @vitest-environment jsdom
/** Settings says under "Preferred route" that the address does not answer, and why when that is known (planning#1768). */
import React from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PreferredRouteFailure } from '../../../connection/preferred-race.js'
import { describeRoute } from '../../../connection/route-channel.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { NetworkSection } from '../NetworkSection.js'

const state = vi.hoisted((): { failure: string | null; pinned: string | null } => ({ failure: null, pinned: null }))

vi.mock('react-i18next', async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../../app/ServerProvider.js', () => ({ useServer: () => ({ endpoints: [], persistPinnedRouteUrl: vi.fn() }) }))
vi.mock('../../../connection/ConnectionProvider.js', () => {
  // One object, as the real provider holds: the section's effects depend on it.
  const route = describeRoute('http://192.0.2.10:4480', [], 'preferred-fallback')
  const connection = {
    controller: {
      getRoute: () => route,
      getPinnedRouteUrl: () => state.pinned,
      getPreferredRouteFailure: () => state.failure,
    },
  }
  return { useConnection: () => connection }
})
vi.mock('../../../components/ui/confirm.js', () => ({ useNotice: () => vi.fn() }))
vi.mock('../running-version.js', () => ({ runningVersionRows: () => [], versionValue: () => '' }))

function shown(failure: PreferredRouteFailure | null, pinned: string | null): string {
  state.failure = failure
  state.pinned = pinned
  const section = React.createElement(NetworkSection, { active: true })
  return render(React.createElement(ThemeProvider, null, section)).container.textContent ?? ''
}

afterEach(cleanup)

describe('the preferred route line', () => {
  it('says only that the address did not answer, and names the reason of the route in use', () => {
    const text = shown('no-answer', 'https://192.0.2.10:4443')
    expect(text).toContain('v2.settings.preferredRouteNoAnswer')
    expect(text).not.toContain('v2.settings.preferredRouteCertificate')
    expect(text).toContain('v2.settings.routeReasonPreferredFallback')
  })

  it('says it is the certificate when that is known', () => {
    expect(shown('certificate', 'https://192.0.2.10:4443')).toContain('v2.settings.preferredRouteCertificate')
  })

  it('is absent while the preferred route answers, and on Automatic', () => {
    expect(shown(null, 'https://192.0.2.10:4443')).not.toContain('v2.settings.preferredRouteNoAnswer')
    cleanup()
    expect(shown('no-answer', null)).not.toContain('v2.settings.preferredRouteNoAnswer')
  })
})
