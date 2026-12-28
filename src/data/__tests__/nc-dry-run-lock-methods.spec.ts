/**
 * @vitest-environment jsdom
 *
 * A dry run is never sent an ALTERED rule (planning#1292). The mirror keeps `lockMethods` a plain string list, the hub's
 * input is the method enum; a method this build cannot send refuses the dry run — dropping it would widen the rule
 * ("any method") or shrink it, and the verdict would not be the rule's.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NcRuleInputSchema, type NcRuleInput } from '../notification-center.js'

const mutate = vi.hoisted(() => vi.fn(async (_input: unknown) => ({ results: [] })))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({ controller: { getSystem: () => ({ trpcClient: { notificationRules: { testRule: { mutate } } } }) } }),
}))

const { NcDryRunUnknownLockMethodError, NcDryRunUnknownServiceValueError, useNcDryRunRule, withoutActions } = await import('../use-nc-rule-test.js')
const { ncReadErrorKey } = await import('../nc-errors.js')
const { default: en } = await import('../../../locales/en.json')
const { default: it_ } = await import('../../../locales/it.json')

function rule(lockMethods?: string[]): NcRuleInput {
  const base = { name: 'Lock', delivery: 'device-event', targets: [{ targetId: 't' }], conditions: { sensorKinds: ['lock'] } }
  return NcRuleInputSchema.parse({ ...base, conditions: lockMethods === undefined ? base.conditions : { ...base.conditions, lockMethods } })
}

const withQueries = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element =>
  React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }) }, children)

afterEach(() => {
  cleanup()
  mutate.mockClear()
})

describe('withoutActions and lockMethods', () => {
  it('every method known: the list is sent as it is', () => {
    expect(withoutActions(rule(['pin', 'face', 'unknown'])).conditions.lockMethods).toEqual(['pin', 'face', 'unknown'])
  })

  it('no lockMethods: the key stays absent', () => {
    expect(withoutActions(rule()).conditions).not.toHaveProperty('lockMethods')
  })

  it('one unknown method refuses, whether it is the only one or one of several', () => {
    expect(() => withoutActions(rule(['badge']))).toThrow(NcDryRunUnknownLockMethodError)
    expect(() => withoutActions(rule(['pin', 'badge']))).toThrow(NcDryRunUnknownLockMethodError)
  })

  it('the refusal is translated in both locales', () => {
    const key = ncReadErrorKey(new NcDryRunUnknownLockMethodError())
    expect(key).toBe('v2.nc.rules.test.dryRun.unknownLockMethod')
    expect(en.v2.nc.rules.test.dryRun.unknownLockMethod).toBeTruthy()
    expect(it_.v2.nc.rules.test.dryRun.unknownLockMethod).toBeTruthy()
  })
})

describe('withoutActions and serviceValue', () => {
  const GATE = { ref: { service: 'sample', value: 'level' }, operator: 'gt', value: 3 }
  const gated = (serviceValue: unknown): NcRuleInput => NcRuleInputSchema.parse({ ...rule(), conditions: { sensorKinds: ['lock'], serviceValue } })

  it('is sent as it is', () => {
    expect(withoutActions(gated(GATE)).conditions.serviceValue).toEqual(GATE)
    expect(withoutActions(rule()).conditions).not.toHaveProperty('serviceValue')
  })

  it('refuses one it would send without something the rule says', () => {
    expect(() => withoutActions(gated({ ...GATE, operator: 'later' }))).toThrow(NcDryRunUnknownServiceValueError)
    expect(() => withoutActions(gated({ ...GATE, later: true }))).toThrow(NcDryRunUnknownServiceValueError)
    expect(en.v2.nc.rules.test.dryRun.unknownServiceValue).toBeTruthy()
    expect(it_.v2.nc.rules.test.dryRun.unknownServiceValue).toBeTruthy()
  })
})

describe('useNcDryRunRule', () => {
  it('sends a rule with known methods unchanged', async () => {
    const { result } = renderHook(() => useNcDryRunRule(), { wrapper: withQueries })
    await act(async () => {
      await result.current.mutateAsync({ rule: rule(['pin']) })
    })
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({ rule: { conditions: { lockMethods: ['pin'] } } })
  })

  it('sends NOTHING for a rule with an unknown method, and the error carries the key', async () => {
    const { result } = renderHook(() => useNcDryRunRule(), { wrapper: withQueries })
    let failure: unknown
    await act(async () => {
      await result.current.mutateAsync({ rule: rule(['pin', 'badge']) }).catch((error: unknown) => {
        failure = error
      })
    })
    expect(mutate).not.toHaveBeenCalled()
    expect(ncReadErrorKey(failure)).toBe('v2.nc.rules.test.dryRun.unknownLockMethod')
  })
})
