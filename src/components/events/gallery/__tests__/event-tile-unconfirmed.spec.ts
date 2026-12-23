/**
 * @vitest-environment jsdom
 *
 * A Library tile of an unconfirmed detection: the same picture as a confirmed
 * one plus the SHORT badge (with ×N), a dashed class border and a muted image.
 */
import React from 'react'
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../../../app/i18n.js'
import { mountScreen } from '../../../../testing/mount.js'
import type { EventsTrackRow } from '../../../../../shared/events/events-track-row.js'
import { EventTile, type EventTileProps } from '../EventTile.js'
import { NO_TILE_DETAILS } from '../events-gallery-layout.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const BASE: EventsTrackRow = {
  trackId: 't1', deviceId: 101, cameraName: 'Kitchen', className: 'person', firstSeen: 1_000, lastSeen: 2_000,
  state: 'closed', active: false, zonesVisited: [], zoneNames: [], classes: ['person'], audioLabels: [], bestEventId: 't1',
}

function props(row: EventsTrackRow): EventTileProps {
  return {
    row, edge: 120, imageUri: 'https://hub.invalid/t1.jpg', bearer: null, anchorMs: 3_000, details: NO_TILE_DETAILS,
    chipOptions: { labelMode: 'icon', showAdminFlags: false, kindLabels: new Map(), iconIds: new Map(), locale: 'en-GB', nowMs: 3_000 },
    onPress() {},
  }
}

describe('EventTile — unconfirmed', () => {
  it('shows the short badge, ×N when collapsed, and a dashed border', () => {
    const { container } = mountScreen(
      React.createElement(EventTile, props({ ...BASE, discard: { reason: 'x', notified: false, collapsedCount: 3 } })),
    )
    expect(container.textContent).toContain(`${i18n.t('v2.discard.badgeShort')} ×3`)
    expect(container.innerHTML).toContain('dashed')
  })

  it('a confirmed tile carries neither', () => {
    const { container } = mountScreen(React.createElement(EventTile, props(BASE)))
    expect(container.textContent).not.toContain(i18n.t('v2.discard.badgeShort'))
    expect(container.innerHTML).not.toContain('dashed')
  })
})
