/**
 * @vitest-environment jsdom
 *
 * The hub's calendars are read only by a session that holds `calendars.view` (planning#1535). Without it there is no
 * hub call and no hub section, the phone's calendars stay, hub calendars picked earlier stay in the stored choice, and
 * a list cached for another person is never drawn.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { useQueryClient } from '@tanstack/react-query'
import React from 'react'

import { PER_SESSION_QUERY_PREFIXES } from '../../../app/session-key.js'
import { resetStubConnection } from '../../../testing/connection-stub.js'
import { hubCalls, type HubResponses } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'

interface PhoneCalendarStub {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly source: 'phone'
}

const kit = vi.hoisted(() => ({
  readLockCalendarSelection: vi.fn<() => Promise<string | null>>(),
  writeLockCalendarSelection: vi.fn<(json: string) => Promise<void>>(),
}))
const phone = vi.hoisted(() => ({ calendars: [] as readonly PhoneCalendarStub[] }))
vi.mock('dominevo-push-kit', () => kit)
// The phone's list is answered here, not by the kit: under vitest a second kit import in the same tick as the stored
// choice's is handed the real module. The hub read, the feature and the stored choice are the real hooks.
vi.mock('../use-lock-calendars.js', async (original) => ({
  ...(await original<typeof import('../use-lock-calendars.js')>()),
  usePhoneCalendars: () => ({ data: phone.calendars, isPending: false, isError: false }),
}))
vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())
// The shell bar measures a width jsdom does not have; the page under it is what is tested.
vi.mock('../../../components/ScreenHeader.js', () => ({ ScreenHeader: () => null }))

import { LockCalendarPage } from '../LockCalendarPage.js'
import { LockCalendarSection } from '../LockCalendarSection.js'
import { serializeSelection } from '../lock-calendar-model.js'
import { HUB_CALENDARS_QUERY_KEY } from '../use-lock-calendars.js'

const LIST_CALENDARS = 'calendarsRead.listCalendars'
const FAMILY = { id: 'hub:family', name: 'Family', source: 'addon', enabled: true, writes: [], color: '#336699', visible: true }
const WORK: PhoneCalendarStub = { id: 'phone:work', name: 'Work', color: '#996633', source: 'phone' }
const STORED = { hubIds: ['hub:family'], phoneIds: [], lines: 'compact' as const }

function me(features: readonly string[]): unknown {
  return {
    id: 'u1',
    username: 'tester',
    isAdmin: false,
    scope: {
      isAdmin: false,
      role: 'grants',
      features,
      allDevicesViewable: true,
      viewableDeviceCount: 0,
      device: { view: { all: true, deviceCount: 0 }, create: { all: false, deviceCount: 0 }, delete: { all: false, deviceCount: 0 } },
    },
  }
}

function hub(features: readonly string[], authMe?: () => unknown): HubResponses {
  return { 'auth.me': authMe ?? me(features), [LIST_CALENDARS]: [FAMILY] }
}

const listCalls = (): number => hubCalls().filter((call) => call.path === LIST_CALENDARS).length
const page = (): React.ReactElement => React.createElement(LockCalendarPage, { onBack: () => undefined })
const section = (): React.ReactElement => React.createElement(LockCalendarSection, { onOpen: () => undefined })

/** Puts another person's hub list in the cache before the page under it first renders. */
function WarmCache({ children }: { readonly children: React.ReactNode }): React.ReactNode {
  const queryClient = useQueryClient()
  React.useState(() => queryClient.setQueryData(HUB_CALENDARS_QUERY_KEY, [{ id: 'hub:family', name: 'Family', color: '#336699', source: 'addon' }]))
  return children
}

beforeEach(() => {
  resetStubConnection()
  kit.readLockCalendarSelection.mockReset().mockResolvedValue(serializeSelection(STORED))
  kit.writeLockCalendarSelection.mockReset().mockResolvedValue(undefined)
  phone.calendars = [WORK]
})
afterEach(() => {
  cleanup()
})

describe('the lock calendar picker without calendars.view', () => {
  it('draws the phone section and no hub section, and never asks the hub for its calendars', async () => {
    const view = mountScreen(page(), { hub: hub([]) })
    expect(await view.findByTestId('lock-calendar-phone-phone:work')).toBeTruthy()
    await waitFor(() => expect(view.queryByTestId('lock-calendar-hub-loading')).toBeNull())
    expect(view.queryByText('Hub calendars')).toBeNull()
    expect(view.queryByTestId('lock-calendar-hub-offline')).toBeNull()
    expect(view.queryByTestId('lock-calendar-hub-empty')).toBeNull()
    expect(view.queryByTestId('lock-calendar-none')).toBeNull()
    expect(listCalls()).toBe(0)
  })

  it('keeps the hub calendars picked earlier when a phone calendar is ticked', async () => {
    const view = mountScreen(page(), { hub: hub([]) })
    // The rows are disabled until the stored choice is read.
    await waitFor(() => expect(view.getByTestId('lock-calendar-phone-phone:work').getAttribute('aria-disabled')).not.toBe('true'))
    fireEvent.click(view.getByTestId('lock-calendar-phone-phone:work'))
    await waitFor(() => expect(kit.writeLockCalendarSelection).toHaveBeenCalledWith(serializeSelection({ hubIds: ['hub:family'], phoneIds: ['phone:work'], lines: 'compact' as const })))
  })

  it('writes the larger lines beside the calendars and redraws the preview at once', async () => {
    const view = mountScreen(page(), { hub: hub([]) })
    await waitFor(() => expect(view.getByTestId('lock-calendar-lines-large').getAttribute('aria-disabled')).not.toBe('true'))
    // A choice stored without the lines is the compact one: four rows, the all-day events counted in the last.
    expect(view.getByTestId('lock-calendar-preview-compact').textContent).toContain('Dentist')
    fireEvent.click(view.getByTestId('lock-calendar-lines-large'))
    expect(view.queryByTestId('lock-calendar-preview-compact')).toBeNull()
    expect(view.getByTestId('lock-calendar-preview-large').textContent).not.toContain('Dentist')
    expect(view.getByTestId('lock-calendar-preview-large').textContent).toContain('School holidays+1')
    await waitFor(() => expect(kit.writeLockCalendarSelection).toHaveBeenCalledWith(serializeSelection({ hubIds: ['hub:family'], phoneIds: [], lines: 'large' as const })))
  })

  it('does not draw a hub list cached for another person', async () => {
    const view = mountScreen(React.createElement(WarmCache, null, page()), { hub: hub([]) })
    expect(await view.findByTestId('lock-calendar-phone-phone:work')).toBeTruthy()
    await waitFor(() => expect(view.queryByTestId('lock-calendar-hub-loading')).toBeNull())
    expect(view.queryByTestId('lock-calendar-hub-hub:family')).toBeNull()
    expect(view.queryByText('Family')).toBeNull()
    expect(listCalls()).toBe(0)
  })

  it('resets the hub list when the session changes', () => {
    expect(PER_SESSION_QUERY_PREFIXES.some((prefix) => prefix.every((part, index) => HUB_CALENDARS_QUERY_KEY[index] === part))).toBe(true)
  })

  it('says there is nothing to choose when the phone has no calendars either', async () => {
    phone.calendars = []
    const view = mountScreen(page(), { hub: hub([]) })
    expect(await view.findByTestId('lock-calendar-none')).toBeTruthy()
    expect(view.queryByText('Hub calendars')).toBeNull()
    expect(listCalls()).toBe(0)
  })

  it('keeps the loading row while the session is not known yet', async () => {
    const view = mountScreen(page(), { hub: hub([], () => new Promise(() => undefined)) })
    expect(await view.findByTestId('lock-calendar-phone-phone:work')).toBeTruthy()
    expect(view.getByTestId('lock-calendar-hub-loading')).toBeTruthy()
    expect(view.queryByTestId('lock-calendar-none')).toBeNull()
    expect(listCalls()).toBe(0)
  })

  it('the settings row counts over the phone calendars and claims a total', async () => {
    kit.readLockCalendarSelection.mockResolvedValue(serializeSelection({ hubIds: ['hub:family'], phoneIds: ['phone:work'], lines: 'compact' as const }))
    const view = mountScreen(section(), { hub: hub([]) })
    expect(await view.findByText('1 of 1 calendars')).toBeTruthy()
    expect(listCalls()).toBe(0)
  })
})

describe('the lock calendar picker with calendars.view', () => {
  it('reads the hub once and draws both sections, as before', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view']) })
    expect(await view.findByTestId('lock-calendar-hub-hub:family')).toBeTruthy()
    expect(await view.findByTestId('lock-calendar-phone-phone:work')).toBeTruthy()
    expect(view.getByText('Hub calendars')).toBeTruthy()
    expect(view.queryByTestId('lock-calendar-none')).toBeNull()
    expect(listCalls()).toBe(1)
  })

  it('a hub that refuses the read is still told as unreachable', async () => {
    const view = mountScreen(page(), {
      hub: {
        ...hub(['calendars.view']),
        [LIST_CALENDARS]: () => {
          throw new Error('hub unreachable')
        },
      },
    })
    expect(await view.findByTestId('lock-calendar-hub-offline')).toBeTruthy()
  })

  it('the settings row counts over both lists', async () => {
    kit.readLockCalendarSelection.mockResolvedValue(serializeSelection({ hubIds: ['hub:family'], phoneIds: [], lines: 'compact' as const }))
    const view = mountScreen(section(), { hub: hub(['calendars.view']) })
    expect(await view.findByText('1 of 2 calendars')).toBeTruthy()
  })
})
