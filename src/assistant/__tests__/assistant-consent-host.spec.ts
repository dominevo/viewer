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
import { EYES, PHOTO_DESTINATION, fakeAiLog, fakeConsentStore, fakeHubEngine, flush, hubChat, hubReady, type FakeSchema } from '../../plugins/__tests__/kit-ai-fakes.js'
import type { AssistantConsentSheetProps } from '../AssistantConsentSheet.js'
import { AssistantConsentHost } from '../AssistantConsentHost.js'

interface Control {
  shell: AiShell<FakeSchema> | null
  drawn: AssistantConsentSheetProps | null
}
const ctl = vi.hoisted((): Control => ({ shell: null, drawn: null }))
const PERSON = vi.hoisted(() => 'hub-a:alice')

// As the real hook does, the host tells the owner who is signed in from an effect: at launch, before any app asks.
vi.mock('../../plugins/kit-ai.js', async () => {
  const { useEffect } = await import('react')
  return {
    kitAiShell: () => ctl.shell,
    useKitAiPerson: (shell: AiShell<FakeSchema>) => {
      useEffect(() => shell.setPerson(PERSON), [shell])
      return PERSON
    },
  }
})
vi.mock('../AssistantConsentSheet.js', () => ({
  AssistantConsentSheet: (props: AssistantConsentSheetProps) => {
    ctl.drawn = props
    return null
  },
}))

const WANT: AiRequirement = { task: 'generate', languages: ['de'] }

interface RigCost {
  readonly settingsReads: number
  readonly consentReads: number
  readonly timers: number
  readonly lines: number
}

interface Rig {
  readonly shell: AiShell<FakeSchema>
  readonly loads: () => number
  readonly disposed: () => number
  readonly writes: () => number
  /** Everything a launch could cost: store reads, timers armed, lines written. */
  readonly cost: () => RigCost
}

function rig(): Rig {
  let loads = 0
  let disposed = 0
  let settingsReads = 0
  const log = fakeAiLog()
  const clock = fakeAiTimers()
  const consent = fakeConsentStore()
  const chat = hubChat({ images: { destination: { ...PHOTO_DESTINATION, provider: 'Another local' }, ability: EYES, maxTotalBytes: 1500 } })
  const hub = fakeHubEngine(hubReady('hub-cloud', { chat }), { chat: true, takesImages: true })
  const shell = createAiShell<FakeSchema>({
    loadEngines: () => {
      loads += 1
      return { engines: [hub.engine], subscribe: () => () => undefined, use: () => undefined, dispose: () => void (disposed += 1) }
    },
    consentStore: consent.store,
    settings: {
      read: async () => {
        settingsReads += 1
        return { enabled: true, engineChoice: 'hub' }
      },
      write: async () => undefined,
    },
    validate: () => true,
    now: () => 0,
    log: log.sink,
    timers: clock.timers,
    nativeModals: false,
  })
  ctl.shell = shell
  return {
    shell,
    loads: () => loads,
    disposed: () => disposed,
    writes: () => consent.writes.length,
    cost: () => ({ settingsReads, consentReads: consent.reads(), timers: clock.armed(), lines: log.lines.length }),
  }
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
  it('draws nothing, loads nothing, reads no store and writes no line by being mounted with a person signed in', async () => {
    const made = rig()
    const view = render(React.createElement(AssistantConsentHost))
    await settle()
    expect(ctl.drawn).toBeNull()
    expect(made.loads()).toBe(0)
    expect(made.cost()).toEqual({ settingsReads: 0, consentReads: 0, timers: 0, lines: 0 })
    // Nor does leaving cost anything: there is nothing to stop.
    view.unmount()
    expect(made.cost()).toEqual({ settingsReads: 0, consentReads: 0, timers: 0, lines: 0 })
    expect(made.disposed()).toBe(0)
  })

  it('draws the request of the owner, and Continue is the only grant', async () => {
    const made = rig()
    render(React.createElement(AssistantConsentHost))
    made.shell.setPerson('hub-a:alice')
    made.shell.start()
    await settle()
    const asked = made.shell.attach('app-a').requestConsent(WANT)
    await settle()
    expect(ctl.drawn).toMatchObject({ visible: true, facts: { reach: 'hub-cloud', photos: 0, destinations: [], fellBack: false } })
    act(() => ctl.drawn?.onAnswer('granted'))
    expect(await asked).toBe('granted')
    await settle()
    // The answered sheet stays mounted, hidden, so it can animate out.
    expect(ctl.drawn).toMatchObject({ visible: false, facts: { reach: 'hub-cloud' } })
    expect(made.writes()).toBe(1)
  })

  it('is told when photos go with the text, and only then', async () => {
    for (const images of [false, true]) {
      const made = rig()
      const view = render(React.createElement(AssistantConsentHost))
      made.shell.setPerson('hub-a:alice')
      made.shell.start()
      await settle()
      const asked = made.shell.attach('app-a').requestConsent({ task: 'chat', languages: ['de'], images })
      await settle()
      expect(ctl.drawn).toMatchObject({ visible: true, facts: { reach: 'hub-local', photos: images ? 1 : 0, destinations: [{ provider: images ? 'Another local' : 'Local' }] } })
      act(() => ctl.drawn?.onAnswer('declined'))
      expect(await asked).toBe('declined')
      view.unmount()
    }
  })

  it('is declined when the sheet is dismissed', async () => {
    const made = rig()
    render(React.createElement(AssistantConsentHost))
    made.shell.setPerson('hub-a:alice')
    made.shell.start()
    await settle()
    const asked = made.shell.attach('app-a').requestConsent(WANT)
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
    const asked = made.shell.attach('app-a').requestConsent(WANT)
    await settle()
    expect(ctl.drawn?.visible).toBe(true)
    view.unmount()
    expect(await asked).toBe('declined')
    expect(made.disposed()).toBe(1)
    expect(made.writes()).toBe(0)
    // No host is left: a later request is refused without a sheet.
    expect(await made.shell.attach('app-a').requestConsent(WANT)).toBe('declined')
    expect(made.shell.sheet()).toBeNull()
  })
})
