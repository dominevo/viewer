import { describe, expect, it } from 'vitest'

import { LOCAL_ONLY_STATUS } from '../../../account/account-sync-store.js'
import type { AccountSyncStatus } from '../../../account/account-settings-sync.js'
import { newDraft, type WidgetDraft } from '../widget-draft.js'
import { listReadyToWrite, planSave } from '../widget-save.js'

const status = (patch: Partial<AccountSyncStatus>): AccountSyncStatus => ({ ...LOCAL_ONLY_STATUS, ...patch })

const complete: WidgetDraft = {
  ...newDraft('w1'),
  name: 'Tank',
  bindings: [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level' }],
}

describe('listReadyToWrite', () => {
  it('is not ready before any copy of the hub list exists and the hub has not answered', () => {
    expect(listReadyToWrite(undefined, status({ state: 'syncing' }), 'hub-a')).toBe(false)
    expect(listReadyToWrite(undefined, LOCAL_ONLY_STATUS, 'hub-a')).toBe(false)
    expect(listReadyToWrite(undefined, status({ state: 'error', error: 'offline' }), 'hub-a')).toBe(false)
  })

  it('is ready once a copy exists, the hub answered, or the hub keeps no account settings', () => {
    expect(listReadyToWrite([], LOCAL_ONLY_STATUS, 'hub-a')).toBe(true)
    expect(listReadyToWrite(undefined, status({ state: 'synced', syncedFor: 'hub-a' }), 'hub-a')).toBe(true)
    expect(listReadyToWrite(undefined, status({ state: 'local-only', unavailable: 'hub' }), 'hub-a')).toBe(true)
  })

  it('does not take another hub’s synced for the bound hub’s answer', () => {
    expect(listReadyToWrite(undefined, status({ state: 'synced', syncedFor: 'hub-a' }), 'hub-b')).toBe(false)
    expect(listReadyToWrite(undefined, status({ state: 'synced' }), 'hub-a')).toBe(false)
    expect(listReadyToWrite(undefined, status({ state: 'synced', syncedFor: 'hub-a' }), null)).toBe(false)
  })
})

describe('planSave', () => {
  it('refuses to write before the list is known: the write would replace the hub list with one entry', () => {
    expect(planSave(undefined, false, complete)).toEqual({ kind: 'notReady' })
  })

  it('reports a design the published schema rejects instead of dropping it silently', () => {
    expect(planSave([], true, { ...complete, name: '   ' })).toEqual({ kind: 'invalid' })
  })

  it('builds the list once: the design replaces its own entry and every other entry stays as received', () => {
    const other = { id: 'w2', version: 2, template: 'something-new' }
    const plan = planSave([other], true, complete)
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    expect(plan.list).toHaveLength(2)
    expect(plan.list[0]).toBe(other)
  })
})

describe('the multi-row caption', () => {
  it('survives planSave: the record written to the list still carries each row label', () => {
    const multi: WidgetDraft = {
      ...newDraft('w1'),
      name: 'Rooms',
      template: 'multi',
      bindings: [
        { key: 'main', deviceId: 1, label: 'Kitchen' },
        { key: 'main', deviceId: 2 },
      ],
    }
    const plan = planSave([], true, multi)
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    const written: unknown = plan.list[0]
    expect(written).toMatchObject({ sources: [{ deviceId: 1, label: 'Kitchen' }, { deviceId: 2 }] })
  })
})
