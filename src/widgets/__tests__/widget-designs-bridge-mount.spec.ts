/**
 * @vitest-environment jsdom
 *
 * What the bridge hands to the native widgets (planning#1353, planning#1667): both lists of the bound hub, never one of
 * them alone or one of another hub, and again whenever an entry of either goes.
 */
import React from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSystemWidgetsStore } from '../../store/system-widgets-store.js'
import { useWidgetDesignsStore } from '../../store/widget-designs-store.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { designFromDraft, newDraft } from '../designer/widget-draft.js'
import { systemDesignOf } from '../system/system-widget.js'
import { WidgetDesignsBridge } from '../WidgetDesignsBridge.js'

const write = vi.hoisted(() => vi.fn<(json: string, hubKey: string | null) => Promise<void>>())
vi.mock('dominevo-push-kit', () => ({ writeWidgetDesigns: write }))
vi.mock('../../store/server-scope.js', async (original) => ({ ...(await original<object>()), useActiveServerId: () => 'hub-a' }))
vi.mock('../../notifications/registration/use-registered-slot.js', () => ({ useRegisteredSlotHubKey: (hubKey: string | null) => hubKey }))

const gauge = designFromDraft({ ...newDraft('w-1', 'home', 'gauge'), name: 'Level', bindings: [{ key: 'main', deviceId: 101, path: 'value' }] })
const system = systemDesignOf({ id: 's-1', name: 'Batteries', place: 'home', family: 'small', view: 'batteries' })

const hold = (designs: unknown, systems: unknown, of: { readonly designs?: string; readonly systems?: string } = {}): void => {
  useWidgetDesignsStore.setState({ raw: designs, hydrated: true, serverId: of.designs ?? 'hub-a' })
  useSystemWidgetsStore.setState({ raw: systems, hydrated: true, serverId: of.systems ?? 'hub-a' })
}
const handed = (): unknown => JSON.parse(write.mock.calls.at(-1)?.[0] ?? 'null')
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

beforeEach(() => {
  setTestPlatform('ios')
  write.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  useWidgetDesignsStore.setState({ raw: undefined, hydrated: false, serverId: null })
  useSystemWidgetsStore.setState({ raw: undefined, hydrated: false, serverId: null })
})

describe('WidgetDesignsBridge', () => {
  it('hands over both lists, under the hub they belong to', async () => {
    hold([gauge], [system])
    render(React.createElement(WidgetDesignsBridge))
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    expect(handed()).toEqual({ designs: [gauge, system] })
    expect(write.mock.calls[0]?.[1]).toBe('hub-a')
  })

  it.each([{ designs: 'hub-b' }, { systems: 'hub-b' }])('writes nothing while a list is of another hub (%o)', async (of) => {
    hold([gauge], [system], of)
    render(React.createElement(WidgetDesignsBridge))
    await settle()
    expect(write).not.toHaveBeenCalled()
  })

  it('hands over again without an entry that was deleted, from either list', async () => {
    hold([gauge], [system])
    render(React.createElement(WidgetDesignsBridge))
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    act(() => useSystemWidgetsStore.setState({ raw: [] }))
    await waitFor(() => expect(handed()).toEqual({ designs: [gauge] }))
    act(() => useWidgetDesignsStore.setState({ raw: [] }))
    await waitFor(() => expect(handed()).toEqual({ designs: [] }))
  })
})
