/**
 * @vitest-environment jsdom
 *
 * The leading visual of a History row (planning#1071), mounted over the real
 * hooks with only the wire faked:
 *  - a delivery with an image shows that image, not the target icon;
 *  - a delivery with no artifact shows the icon of ITS target;
 *  - a target the caller does not know (not theirs, not loaded) shows the Bell;
 *  - an artifact whose image fails to load falls back to the target icon, never
 *    the "No image right now" text.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen as dom, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { resetStubConnection } from '../../../testing/connection-stub.js'
import { instanceRows } from '../../../testing/nc-target-rows.js'
import { EXPO_IMAGE_TESTID_PREFIX, failExpoImageWhen, resetExpoImageFailures } from '../../../testing/native-stubs/expo-image.js'
import { NotificationCenterScreen } from '../NotificationCenterScreen.js'
import { resetRulesStripKeyForTests } from '../use-rules-strip-key.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: (): void => undefined }))

afterEach(() => {
  cleanup()
  resetStubConnection()
  resetRulesStripKeyForTests()
  resetExpoImageFailures()
})

const NOW = 1_800_000_000_000
const ICON_URL = 'http://hub.test:8080/addon/notifiers/icons/phone-push'
const PHOTO_URL = 'http://hub.test:8080/addon/pipeline-analytics/a/a-1'

const KIND = {
  kind: 'phone-push',
  label: 'Push',
  icon: 'bell',
  iconUrl: '/addon/notifiers/icons/phone-push',
  iconMediaType: 'image/png',
  addonId: 'notifiers',
  configSchema: {},
  supportsDiscovery: false,
  caps: {
    attachments: { mediaTypes: ['image'], mode: 'url', max: 1 },
    actions: 0,
    levels: [{ id: 'low', label: 'Low', ordinal: 1 }],
    format: ['text'],
    clickUrl: true,
    sound: true,
    ttl: false,
    bodyMaxLen: 100,
  },
}

function row(id: string, over: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return {
    id,
    ruleId: 'r1',
    ruleName: 'Front door',
    delivery: 'immediate',
    targetId: 't1',
    deviceId: 3,
    recordKind: 'track-end',
    recordId: `rec-${id}`,
    status: 'sent',
    attempts: 1,
    createdAt: NOW,
    updatedAt: NOW,
    subject: { className: 'person', zones: [], timestamp: NOW },
    title: `Title ${id}`,
    ...over,
  }
}

function field(input: unknown, key: string): unknown {
  return input !== null && typeof input === 'object' && key in input ? Reflect.get(input, key) : undefined
}

function mount(entries: readonly unknown[]) {
  return mountScreen(React.createElement(NotificationCenterScreen, { embedded: true }), {
    hub: {
      'auth.me': { id: 'u1', username: 'user', isAdmin: false },
      'deviceManager.listAll': [],
      'integrationInstances.listInstances': instanceRows([
        { id: 't1', name: 'My phone', kind: 'phone-push', enabled: true, config: {} },
      ]),
      'addons.custom': (input?: unknown): unknown => {
        const action = field(input, 'action')
        if (action === 'nc.listHistory') return { entries }
        if (action === 'nc.listTargetKinds') return { kinds: [KIND] }
        if (action === 'nc.getArtifact') {
          return {
            artifact: {
              id: 'a-1',
              kind: 'event-still',
              mediaType: 'image',
              mime: 'image/jpeg',
              sizeBytes: 1,
              createdAt: NOW,
              capturedAt: NOW,
              expiresAt: NOW + 1000,
              deviceId: 3,
              deviceIds: [3],
              downloadPath: '/addon/pipeline-analytics/a/a-1',
            },
          }
        }
        if (action === 'nc.listRules') return { rules: [] }
        if (action === 'nc.listTimelapseRules') return { rules: [] }
        if (action === 'nc.listSummaryRules') return { rules: [], canAuthor: true }
        throw new Error(`NOT_FOUND: ${String(action)}`)
      },
    },
  })
}

const iconOf = (url: string) => dom.queryByTestId(`${EXPO_IMAGE_TESTID_PREFIX}${url}`)

describe('History row preview', () => {
  it('the delivery image wins over the target icon', async () => {
    mount([row('e-img', { artifactIds: ['a-1'] })])
    await waitFor(() => expect(iconOf(PHOTO_URL)).not.toBeNull())
    expect(iconOf(ICON_URL)).toBeNull()
    expect(dom.queryByTestId('history-target-icon')).toBeNull()
  })

  it('no artifact: the icon of the row target', async () => {
    mount([row('e-none')])
    await dom.findByTestId('history-target-icon')
    await waitFor(() => expect(iconOf(ICON_URL)).not.toBeNull())
    expect(dom.queryByTestId('history-target-bell')).toBeNull()
  })

  it('an unknown target is the Bell', async () => {
    mount([row('e-unk', { targetId: 'someone-elses' })])
    await dom.findByTestId('history-target-icon')
    expect(dom.getByTestId('history-target-bell')).toBeTruthy()
    expect(iconOf(ICON_URL)).toBeNull()
  })

  it('an artifact whose image fails falls back to the target icon, not the text', async () => {
    failExpoImageWhen((uri) => uri === PHOTO_URL)
    mount([row('e-bad', { artifactIds: ['a-1'] })])
    await waitFor(() => expect(iconOf(ICON_URL)).not.toBeNull())
    expect(iconOf(PHOTO_URL)).toBeNull()
    expect(dom.queryByText('No image right now')).toBeNull()
  })
})
