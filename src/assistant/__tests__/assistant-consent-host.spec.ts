/**
 * @vitest-environment jsdom
 *
 * The one host of the assistant's consent sheet (planning#1520): it draws the owner's single request, every
 * closing but Continue is a refusal, and its unmount ends the shell's AI.
 */
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAiShell, type AiShell } from '../../plugins/kit-ai-shell.js'
import type { AiRequirement } from '../../plugins/kit-ai-types.js'
import { fakeAiTimers } from '../../plugins/__tests__/kit-ai-fake-timers.js'
import { fakeAiLog, fakeConsentStore, fakeHubEngine, flush, hubReady, type FakeSchema } from '../../plugins/__tests__/kit-ai-fakes.js'
import type { AssistantConsentSheetProps } from '../AssistantConsentSheet.js'
import { AssistantConsentHost } from '../AssistantConsentHost.js'

interface Control {
  shell: AiShell<FakeSchema> | null
  drawn: AssistantConsentSheetProps | null
}
const ctl = vi.hoisted((): Control => ({ shell: null, drawn: null }))

vi.mock('../../plugins/kit-ai.js', () => ({ kitAiShell: () => ctl.shell, useKitAiPerson: () => null }))
vi.mock('../AssistantConsentSheet.js', () => ({
  AssistantConsentSheet: (props: AssistantConsentSheetProps) => {
    ctl.drawn = props
    return null
  },
}))

const WANT: AiRequirement = { task: 'generate', languages: ['de'] }

interface Rig {
  readonly shell: AiShell<FakeSchema>
  readonly loads: () => number
  readonly disposed: () => number
  readonly writes: () => number
}

function rig(): Rig {
  let loads = 0
  let disposed = 0
  const consent = fakeConsentStore()
  const hub = fakeHubEngine(hubReady('hub-cloud'))
  const shell = createAiShell<FakeSchema>({
    loadEngines: () => {
      loads += 1
      return { engines: [hub.engine], subscribe: () => () => undefined, dispose: () => void (disposed += 1) }
    },
    consentStore: consent.store,
    settings: { read: async () => ({ enabled: true, engineChoice: 'hub' }), write: async () => undefined },
    validate: () => true,
    now: () => 0,
    log: fakeAiLog().sink,
    timers: fakeAiTimers().timers,
    nativeModals: false,
  })
  ctl.shell = shell
  return { shell, loads: () => loads, disposed: () => disposed, writes: () => consent.writes.length }
}

async function settle(): Promise<void> {
  await act(async () => {
    await flush()
  })
}

afterEach(() => {
  cleanup()
  ctl.shell = null
  ctl.drawn = null
})

describe('AssistantConsentHost', () => {
  it('draws nothing and loads nothing by being mounted', async () => {
    const made = rig()
    render(React.createElement(AssistantConsentHost))
    await settle()
    expect(ctl.drawn).toBeNull()
    expect(made.loads()).toBe(0)
  })

  it('draws the request of the owner, and Continue is the only grant', async () => {
    const made = rig()
    render(React.createElement(AssistantConsentHost))
    made.shell.setPerson('hub-a:alice')
    made.shell.start()
    await settle()
    const asked = made.shell.attach().requestConsent(WANT)
    await settle()
    expect(ctl.drawn).toMatchObject({ visible: true, reach: 'hub-cloud', engineChoice: 'hub' })
    act(() => ctl.drawn?.onAnswer('granted'))
    expect(await asked).toBe('granted')
    await settle()
    // The answered sheet stays mounted, hidden, so it can animate out.
    expect(ctl.drawn).toMatchObject({ visible: false, reach: 'hub-cloud' })
    expect(made.writes()).toBe(1)
  })

  it('is declined when the sheet is dismissed', async () => {
    const made = rig()
    render(React.createElement(AssistantConsentHost))
    made.shell.setPerson('hub-a:alice')
    made.shell.start()
    await settle()
    const asked = made.shell.attach().requestConsent(WANT)
    await settle()
    act(() => ctl.drawn?.onAnswer('declined'))
    expect(await asked).toBe('declined')
    expect(made.writes()).toBe(0)
  })

  it('declines an open request and ends the engines when the shell unmounts', async () => {
    const made = rig()
    const view = render(React.createElement(AssistantConsentHost))
    made.shell.setPerson('hub-a:alice')
    made.shell.start()
    await settle()
    const asked = made.shell.attach().requestConsent(WANT)
    await settle()
    expect(ctl.drawn?.visible).toBe(true)
    view.unmount()
    expect(await asked).toBe('declined')
    expect(made.disposed()).toBe(1)
    expect(made.writes()).toBe(0)
    // No host is left: a later request is refused without a sheet.
    expect(await made.shell.attach().requestConsent(WANT)).toBe('declined')
    expect(made.shell.sheet()).toBeNull()
  })
})
