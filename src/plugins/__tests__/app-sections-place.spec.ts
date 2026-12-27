/**
 * @vitest-environment jsdom
 *
 * The section an app was left on (planning#1685): it is the app's, whatever `stateKey` the app mounts its bar under,
 * it outlives the process, and a section the app or a link asks for wins over it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Text } from 'react-native'

import { createPlaceMemory, type PlaceMemory, type SectionMemory } from '../../apps/place-memory.js'
import type { KvStore } from '../../connection/server-store.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import '../../app/i18n.js'
import { setTestViewport } from '../../testing/viewport-control.js'
import { createSectionScope, SectionScopeContext, type SectionScope } from '../app-sections-scope.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../../data/use-me.js', () => ({ useIsAdmin: () => false }))
vi.mock('../kit-settings-form.js', () => ({ SettingsSchemaForm: () => null }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

import { AppSections, SECTION_AWAITED_MS, type KitAppSection } from '../AppSections.js'

const TOKEN = `h.${Buffer.from(JSON.stringify({ userId: 'person-a' })).toString('base64')}.s`
const sec = (id: string, render?: () => React.ReactElement): KitAppSection => ({ id, label: id.toUpperCase(), icon: 'film', render: render ?? (() => React.createElement(Text, null, `body-${id}`)) })
const ABC = ['a', 'b', 'c'].map((id) => sec(id))

let disk: Map<string, string>
let kv: KvStore
let run: PlaceMemory

/** The process is new: only what is on disk is left. */
async function restart(): Promise<void> {
  await run?.flush()
  run = createPlaceMemory(kv)
  await run.session('hub', TOKEN)?.ready()
}
function memory(): SectionMemory {
  const session = run.session('hub', TOKEN)
  if (session === null) throw new Error('nobody is signed in')
  return session.section('addon', 'app')
}
/** One load of the app's bundle, opened plainly or by a link. */
const opened = (by: 'person' | 'link' = 'person'): SectionScope => createSectionScope(memory(), by === 'person')

type Props = React.ComponentProps<typeof AppSections>
const tree = (scope: SectionScope, props: Props, key?: string): React.ReactElement =>
  React.createElement(ThemeProvider, null, React.createElement(SectionScopeContext.Provider, { value: scope }, React.createElement(AppSections, { ...props, ...(key === undefined ? {} : { key }) })))
const press = (id: string): void => void fireEvent.click(screen.getByTestId(`app-section-${id}`))
const shown = (id: string): boolean => screen.queryByText(`body-${id}`) !== null

beforeEach(async () => {
  disk = new Map()
  kv = {
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => void disk.set(key, value),
    removeItem: async (key) => void disk.delete(key),
  }
  run = createPlaceMemory(kv)
  await restart()
  setTestViewport({ width: 390, height: 844 })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the section a person left', () => {
  it('is shown after a restart', async () => {
    render(tree(opened(), { sections: ABC, stateKey: 'x' }))
    press('b')
    cleanup()
    await restart()
    render(tree(opened(), { sections: ABC, stateKey: 'x' }))
    expect(shown('b')).toBe(true)
  })

  it('is the same one under a key made for this run', async () => {
    render(tree(opened(), { sections: ABC, stateKey: 'run-1' }))
    press('c')
    cleanup()
    await restart()
    render(tree(opened(), { sections: ABC, stateKey: 'run-2' }))
    expect(shown('c')).toBe(true)
  })

  it('is the default when nothing is stored, and that is not written', async () => {
    render(tree(opened(), { sections: ABC, initial: 'b' }))
    expect(shown('b')).toBe(true)
    cleanup()
    await run.flush()
    expect(disk.size).toBe(0)
  })

  it('gives way to the default when the app has it no more', () => {
    memory().remember('gone')
    render(tree(opened(), { sections: ABC, initial: 'b' }))
    expect(shown('b')).toBe(true)
  })

  it('tells the app, which may hold the section itself', () => {
    memory().remember('c')
    const onChange = vi.fn()
    render(tree(opened(), { sections: ABC, onChange }))
    expect(onChange.mock.calls).toEqual([['c']])
  })
})

describe('a section offered a moment later', () => {
  it('is shown when it comes, unless the person has picked one', () => {
    memory().remember('c')
    const view = render(tree(opened(), { sections: ABC.slice(0, 2) }))
    expect(shown('a')).toBe(true)
    view.rerender(tree(opened(), { sections: ABC }))
    expect(shown('c')).toBe(true)
    cleanup()
    const again = render(tree(opened(), { sections: ABC.slice(0, 2) }))
    press('b')
    again.rerender(tree(opened(), { sections: ABC }))
    expect(shown('b')).toBe(true)
  })

  it('does not move the person once the app has been open for a while', () => {
    vi.useFakeTimers()
    memory().remember('c')
    const view = render(tree(opened(), { sections: ABC.slice(0, 2) }))
    act(() => void vi.advanceTimersByTime(SECTION_AWAITED_MS))
    view.rerender(tree(opened(), { sections: ABC }))
    expect(shown('a')).toBe(true)
    expect(memory().recall()).toBe('c')
  })
})

describe('a section that is asked for', () => {
  it('by the link that opened the app wins, and is where the person is now', () => {
    memory().remember('c')
    render(tree(opened('link'), { sections: ABC, initial: 'b' }))
    expect(shown('b')).toBe(true)
    expect(memory().recall()).toBe('b')
  })

  it('by the app, with a new key, wins over what it showed before', () => {
    const scope = opened()
    const view = render(tree(scope, { sections: ABC, stateKey: 'one' }, 'one'))
    press('c')
    view.rerender(tree(scope, { sections: ABC, stateKey: 'two', initial: 'b' }, 'two'))
    expect(shown('b')).toBe(true)
    expect(memory().recall()).toBe('b')
  })

  it('by a new key on a bar that stays mounted is shown too', () => {
    const scope = opened()
    const view = render(tree(scope, { sections: ABC, stateKey: 'one' }))
    press('c')
    view.rerender(tree(scope, { sections: ABC, stateKey: 'two', initial: 'b' }))
    expect(shown('b')).toBe(true)
    // Back to the first place of the app: as it was left.
    view.rerender(tree(scope, { sections: ABC, stateKey: 'one' }))
    expect(shown('c')).toBe(true)
  })

  it('by a second link, equal to one from before, wins over what the person did after it', () => {
    const view = render(tree(opened('link'), { sections: ABC, stateKey: 'link-b', initial: 'b' }))
    press('c')
    view.rerender(tree(opened('link'), { sections: ABC, stateKey: 'link-a', initial: 'a' }))
    view.rerender(tree(opened('link'), { sections: ABC, stateKey: 'link-b', initial: 'b' }))
    expect(shown('b')).toBe(true)
  })

  it('by the app after it was brought back from behind another one', () => {
    const view = render(tree(opened(), { sections: ABC, stateKey: 'one' }))
    press('c')
    const back = opened()
    view.rerender(tree(back, { sections: ABC, stateKey: 'one' }))
    expect(shown('c')).toBe(true)
    view.rerender(tree(back, { sections: ABC, stateKey: 'two', initial: 'b' }))
    expect(shown('b')).toBe(true)
  })
})

describe('a remembered section that breaks', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))
  afterEach(() => vi.restoreAllMocks())
  const broken = [sec('a'), sec('b', () => React.createElement(() => { throw new Error('boom') }))]

  it('is dropped, and the app opens on its default', () => {
    memory().remember('b')
    render(tree(opened(), { sections: broken }))
    expect(shown('a')).toBe(true)
    expect(memory().recall()).not.toBe('b')
  })

  it('is the app’s own failure when the person picked it', () => {
    render(tree(opened(), { sections: broken }))
    expect(() => press('b')).toThrow('boom')
  })
})
