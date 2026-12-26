/**
 * @vitest-environment jsdom
 *
 * The history page of a device, opened from its page against a stand-in hub.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { PER_SESSION_QUERY_PREFIXES } from '../../../app/session-key.js'
import { DeviceDetailBody } from '../../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { cover, row as sampleRow, vacuum } from '../../fixtures/device-models.js'
import { ANNA, rawOperation, samplePast, sampleRuns } from '../../fixtures/past-operations.js'
import { DEVICE_PAST_ROOT } from '../past-keys.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

const LIST = 'deviceTransitions.listTransitions'
const NOW = Date.now()
const row = (id: string): string => `device-operation-${id}`
const inputs = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)

async function openHistory(hub: HubResponses, { model = cover, admin = false }: { readonly model?: HeroModel; readonly admin?: boolean } = {}): Promise<void> {
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u9', username: 'reader', isAdmin: admin },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      // The charts are refused, so the page starts from the operations this spec is about.
      'deviceHistory.listSeries': () => { throw Object.assign(new Error('forbidden'), { data: { code: 'FORBIDDEN' } }) },
      ...hub,
    },
  })
  fireEvent.click(await screen.findByTestId('device-page-open-history'))
}

/** The first page, then the second one. */
const paged = (second: () => unknown) => (input?: unknown) =>
  typeof input === 'object' && input !== null && 'cursor' in input ? second() : samplePast(NOW)

afterEach(cleanup)

describe('the operations of a device', () => {
  it('lists who did what, and comes back to the page', async () => {
    await openHistory({ [LIST]: samplePast(NOW) })
    const first = await screen.findByTestId(row('op-1'))
    expect(first.textContent).toContain('Anna')
    expect(inputs(LIST)).toEqual([{ deviceId: cover.deviceId, limit: 30 }])
    fireEvent.click(screen.getByTestId('device-subpage-back'))
    expect(await screen.findByTestId('device-page')).toBeTruthy()
  })

  it('is neither empty nor failed while the hub has not answered', async () => {
    await openHistory({ [LIST]: () => new Promise(() => undefined) })
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
    expect(screen.getByTestId('device-history-page')).toBeTruthy()
    expect(screen.queryByTestId('device-operations-empty')).toBeNull()
    expect(screen.queryByTestId('device-operations-error')).toBeNull()
  })

  it('says nothing happened only when the hub answered so', async () => {
    await openHistory({ [LIST]: { transitions: [], nextCursor: null } })
    expect(await screen.findByTestId('device-operations-empty')).toBeTruthy()
  })

  it.each([['a hub that fails', () => { throw new Error('boom') }], ['an answer that does not read', { rows: [] }]])('%s is an error with a retry, not an empty past', async (_name, answer) => {
    await openHistory({ [LIST]: answer })
    expect(await screen.findByTestId('device-operations-error')).toBeTruthy()
    expect(screen.queryByTestId('device-operations-empty')).toBeNull()
    fireEvent.click(screen.getByTestId('device-operations-retry'))
    await waitFor(() => expect(inputs(LIST)).toHaveLength(2))
  })

  it('opens one row on its details and closes it', async () => {
    await openHistory({ [LIST]: samplePast(NOW) })
    fireEvent.click(await screen.findByTestId(row('op-5')))
    expect(screen.getByTestId('device-operation-details-op-5').textContent).toContain('the device did not answer')
    expect(screen.queryByTestId('device-operation-details-op-1')).toBeNull()
    fireEvent.click(screen.getByTestId(row('op-5')))
    expect(screen.queryByTestId('device-operation-details-op-5')).toBeNull()
  })

  it('shows one person, then everyone again', async () => {
    await openHistory({ [LIST]: samplePast(NOW) })
    await screen.findByTestId(row('op-1'))
    fireEvent.click(screen.getByText('Luca', { selector: '[data-testid="device-operations-people"] *' }))
    expect(screen.queryByTestId(row('op-1'))).toBeNull()
    expect(screen.getByTestId(row('op-2'))).toBeTruthy()
    fireEvent.click(screen.getByText(/Everyone|Tutti|everyone/))
    expect(screen.getByTestId(row('op-1'))).toBeTruthy()
  })

  it('adds the older rows from the hub\'s cursor and then offers no more', async () => {
    await openHistory({ [LIST]: paged(() => ({ transitions: [rawOperation('op-9', NOW - 72 * 3_600_000, { actor: ANNA })], nextCursor: null })) })
    fireEvent.click(await screen.findByTestId('device-operations-more'))
    expect(await screen.findByTestId(row('op-9'))).toBeTruthy()
    expect(screen.getByTestId(row('op-1'))).toBeTruthy()
    expect(inputs(LIST)[1]).toEqual({ deviceId: cover.deviceId, limit: 30, cursor: 'page-2' })
    expect(screen.queryByTestId('device-operations-more')).toBeNull()
  })

  it('keeps the rows it has when the older ones fail, and says so', async () => {
    await openHistory({ [LIST]: paged(() => { throw new Error('boom') }) })
    fireEvent.click(await screen.findByTestId('device-operations-more'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByTestId(row('op-1'))).toBeTruthy()
    expect(screen.getByTestId('device-operations-more')).toBeTruthy()
  })
})

describe('the names of automations', () => {
  const named: HubResponses = { [LIST]: samplePast(NOW), 'actions.list': [{ id: 'a-1', name: 'Evening off' }], 'coreBlocks.list': [], 'addons.list': [] }

  it('are read for an administrator', async () => {
    await openHistory(named, { admin: true })
    fireEvent.click(await screen.findByText('Operations'))
    await waitFor(() => expect(screen.getByTestId(row('op-3')).textContent).toContain('Evening off'))
  })

  it('are not asked by anyone else, who reads the general word', async () => {
    await openHistory(named)
    expect((await screen.findByTestId(row('op-3'))).textContent).not.toContain('Evening off')
    expect(inputs('actions.list')).toEqual([])
  })
})

describe('the cycles of an appliance', () => {
  const cycling: HeroModel = { ...vacuum, rows: [...vacuum.rows, sampleRow('cycle', 'timer', [])] }

  it('are listed for a device that has them', async () => {
    await openHistory({ [LIST]: samplePast(NOW), 'deviceRuns.listRuns': sampleRuns(NOW) }, { model: cycling })
    expect((await screen.findByTestId('device-run-r-2')).textContent).toContain('0.83 kWh')
  })

  it('are not asked for any other device', async () => {
    await openHistory({ [LIST]: samplePast(NOW), 'deviceRuns.listRuns': sampleRuns(NOW) })
    await screen.findByTestId(row('op-1'))
    expect(screen.queryByTestId('device-runs')).toBeNull()
    expect(inputs('deviceRuns.listRuns')).toEqual([])
  })
})

it('the past of a device is dropped with the session', () => {
  expect(PER_SESSION_QUERY_PREFIXES).toContainEqual([...DEVICE_PAST_ROOT])
})
