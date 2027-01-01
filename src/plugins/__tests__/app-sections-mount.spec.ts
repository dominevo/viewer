/**
 * @vitest-environment jsdom
 *
 * `AppSections` in the tree (host API 4, six entries from host API 32): the bar for 2..6 sections, none for one, the Settings
 * entry only when the user has something in it, the bottom bar at every width, the selector hidden
 * while a pushed screen is mounted, and the active section returning after a remount.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Text } from 'react-native'

import { ThemeProvider } from '../../theme/theme-provider.js'
import '../../app/i18n.js'
import { setTestViewport } from '../../testing/viewport-control.js'
import { createSectionScope, SectionScopeContext, type SectionScope } from '../app-sections-scope.js'
import { registerHostBack, runHostBack } from '../host-back.js'
import { KitFrameContext } from '../kit-frame.js'

vi.stubGlobal('__DEV__', true)
let admin = false
vi.mock('../../data/use-me.js', () => ({ useIsAdmin: () => admin }))
const formProps: object[] = []
vi.mock('../kit-settings-form.js', async () => {
  const { createElement } = await import('react')
  const { Text: T } = await import('react-native')
  return {
    SettingsSchemaForm: (props: object) => {
      formProps.push(props)
      return createElement(T, null, 'schema-form')
    },
  }
})
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

import { BOTTOM_NAV_MAX_WIDTH } from '../../navigation/bottom-nav-metrics.js'
import { AppSections, useAppSectionsHidden, useAppSectionsSettingsAction, useAppSectionsSettingsPlacement, type KitAppSection, type KitAppSettings } from '../AppSections.js'

const text = (s: string): React.ReactElement => React.createElement(Text, null, s)
const sec = (id: string): KitAppSection => ({ id, label: id.toUpperCase(), icon: 'film', render: () => text(`body-${id}`) })
let scope: SectionScope
const tree = (props: React.ComponentProps<typeof AppSections>): React.ReactElement =>
  React.createElement(ThemeProvider, null, React.createElement(SectionScopeContext.Provider, { value: scope }, React.createElement(AppSections, props)))
const sections = (props: React.ComponentProps<typeof AppSections>) => render(tree(props))

beforeEach(() => {
  admin = false
  scope = createSectionScope(null, true)
  setTestViewport({ width: 390, height: 844 })
})
afterEach(cleanup)

describe('AppSections', () => {
  it('draws the bottom bar for two sections and switches the body on a press', () => {
    sections({ sections: [sec('a'), sec('b')] })
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
    expect(screen.getByText('body-a')).toBeTruthy()
    fireEvent.click(screen.getByTestId('app-section-b'))
    expect(screen.getByText('body-b')).toBeTruthy()
  })

  it('draws no selector for one section', () => {
    sections({ sections: [sec('a')] })
    expect(screen.queryByTestId('app-sections-bar')).toBeNull()
    expect(screen.getByText('body-a')).toBeTruthy()
  })

  it('refuses seven sections in development', () => {
    expect(() => sections({ sections: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(sec) })).toThrow(/at most 6/)
  })

  it('draws six sections in the bar', () => {
    sections({ sections: ['a', 'b', 'c', 'd', 'e', 'f'].map(sec) })
    expect(screen.getAllByRole('tab')).toHaveLength(6)
    fireEvent.click(screen.getByTestId('app-section-e'))
    expect(screen.getByText('body-e')).toBeTruthy()
  })

  it('has no Settings entry when the app has nothing for this user', () => {
    sections({ sections: [sec('a'), sec('b')], settings: { schema: { addonId: 'x', cap: 'y' } } })
    expect(screen.queryByTestId('app-section-settings')).toBeNull()
  })

  it('shows Settings last for a non-admin when the app renders rows, and the schema form for an admin', () => {
    const view = sections({ sections: [sec('a'), sec('b')], settings: { render: () => text('app-rows'), schema: { addonId: 'x', cap: 'y' } } })
    fireEvent.click(screen.getByTestId('app-section-settings'))
    expect(screen.getByText('app-rows')).toBeTruthy()
    expect(screen.queryByText('schema-form')).toBeNull()
    view.unmount()
    admin = true
    sections({ sections: [sec('a'), sec('b')], settings: { schema: { addonId: 'x', cap: 'y' } } })
    fireEvent.click(screen.getByTestId('app-section-settings'))
    expect(screen.getByText('schema-form')).toBeTruthy()
  })

  it('hands the schema form the sections and the fields the app picked', () => {
    admin = true
    sections({ sections: [sec('a'), sec('b')], settings: { schema: { addonId: 'x', cap: 'y', sectionIds: ['one'], fieldKeys: ['name'] } } })
    fireEvent.click(screen.getByTestId('app-section-settings'))
    expect(formProps.at(-1)).toEqual({ addonId: 'x', cap: 'y', sectionIds: ['one'], fieldKeys: ['name'] })
  })

  it('keeps the bottom bar on a large window: no side list', () => {
    setTestViewport({ width: 1024, height: 768 })
    sections({ sections: [sec('a'), sec('b')] })
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
    expect(screen.queryByTestId('app-sections-side')).toBeNull()
  })

  it('caps the bar width on a large window and centres it', () => {
    setTestViewport({ width: 1440, height: 900 })
    sections({ sections: [sec('a'), sec('b')] })
    const capped = screen.getByTestId('app-sections-bar').firstElementChild as HTMLElement
    expect(getComputedStyle(capped).maxWidth).toBe(`${String(BOTTOM_NAV_MAX_WIDTH)}px`)
  })

  it('hides the selector while a pushed screen is mounted', () => {
    const Pushed = (): null => {
      useAppSectionsHidden(true)
      return null
    }
    sections({ sections: [sec('a'), { ...sec('b'), render: () => React.createElement(Pushed) }] })
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
    fireEvent.click(screen.getByTestId('app-section-b'))
    expect(screen.queryByTestId('app-sections-bar')).toBeNull()
  })

  it('restores the active section after a remount', () => {
    const first = sections({ sections: [sec('a'), sec('b')] })
    fireEvent.click(screen.getByTestId('app-section-b'))
    first.unmount()
    sections({ sections: [sec('a'), sec('b')] })
    expect(screen.getByText('body-b')).toBeTruthy()
  })

  it('a one-section app reaches Settings through a toolbar action, and Back returns to the section', () => {
    const Root = (): React.ReactElement => {
      const action = useAppSectionsSettingsAction()
      return React.createElement('button', { 'data-testid': 'open-settings', onClick: action?.onPress }, action === null ? 'no-action' : action.label)
    }
    sections({ sections: [{ ...sec('a'), render: () => React.createElement(Root) }], settings: { render: () => text('app-rows') } })
    fireEvent.click(screen.getByTestId('open-settings'))
    expect(screen.getByText('app-rows')).toBeTruthy()
    let went = false
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(true)
    expect(screen.getByTestId('open-settings')).toBeTruthy()
  })
})

describe('AppSections with five sections and Settings (host API 32)', () => {
  const Body = ({ id }: { readonly id: string }): React.ReactElement => {
    const action = useAppSectionsSettingsAction()
    return React.createElement(Text, { testID: `says-${id}` }, `${useAppSectionsSettingsPlacement()}:${action === null ? 'no-action' : action.id}`)
  }
  const some = (count: number): KitAppSection[] => ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, count).map((id) => ({ ...sec(id), render: () => React.createElement(Body, { id }) }))
  const settings = { render: () => text('app-rows') }

  it('draws Settings as the sixth entry, and offers no toolbar action', () => {
    sections({ sections: some(5), settings })
    expect(screen.getAllByRole('tab').map((e) => e.getAttribute('data-testid'))).toEqual(['a', 'b', 'c', 'd', 'e', 'settings'].map((id) => `app-section-${id}`))
    expect(screen.getByTestId('says-a').textContent).toBe('entry:no-action')
  })

  it('tells an app where its Settings is: an entry, the toolbar action, or nowhere', () => {
    const says = (count: number, s?: KitAppSettings): string | null => {
      cleanup()
      scope = createSectionScope(null, true)
      sections({ sections: some(count), ...(s === undefined ? {} : { settings: s }) })
      return screen.getByTestId('says-a').textContent
    }
    expect([1, 2, 4, 5, 6].map((n) => says(n, settings))).toEqual(['action:app-settings', 'entry:no-action', 'entry:no-action', 'entry:no-action', 'action:app-settings'])
    expect(says(5)).toBe('none:no-action')
    expect(says(5, { schema: { addonId: 'x', cap: 'y' } })).toBe('none:no-action')
  })

  it('opens Settings as a section: its title, no Back, the bar still there', () => {
    const onChange = vi.fn()
    sections({ sections: some(5), settings, onChange })
    fireEvent.click(screen.getByTestId('app-section-c'))
    fireEvent.click(screen.getByTestId('app-section-settings'))
    expect(screen.getByText('app-rows')).toBeTruthy()
    const outsideTheBar = screen.getAllByText('Settings').filter((e) => e.closest('[data-testid="app-sections-bar"]') === null)
    expect(outsideTheBar).toHaveLength(1)
    expect(screen.queryByTestId('toolbar-back')).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(6)
    let went = true
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(false)
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['c', 'settings'])
  })

  it('comes back to a remembered Settings with the bar and no Back', () => {
    const first = sections({ sections: some(5), settings })
    fireEvent.click(screen.getByTestId('app-section-settings'))
    first.unmount()
    sections({ sections: some(5), settings, initial: 'b' })
    expect(screen.getByText('app-rows')).toBeTruthy()
    expect(screen.getAllByRole('tab')).toHaveLength(6)
    expect(screen.queryByTestId('toolbar-back')).toBeNull()
    fireEvent.click(screen.getByTestId('app-section-d'))
    expect(screen.getByTestId('says-d')).toBeTruthy()
  })

  it('measures its labels only with six entries: a bar of five is drawn as it was', () => {
    sections({ sections: some(4), settings })
    expect(screen.queryByTestId('app-sections-label-probe')).toBeNull()
    cleanup()
    sections({ sections: some(5), settings })
    expect(screen.getByTestId('app-sections-label-probe').getAttribute('aria-hidden')).toBe('true')
  })
})

describe('AppSections with six sections and Settings (host API 32)', () => {
  const Body = ({ id }: { readonly id: string }): React.ReactElement => {
    const action = useAppSectionsSettingsAction()
    return React.createElement('button', { 'data-testid': `open-settings-${id}`, onClick: action?.onPress }, action === null ? 'no-action' : action.label)
  }
  const six = (): KitAppSection[] => ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ ...sec(id), render: () => React.createElement(Body, { id }) }))
  const settings = { render: () => text('app-rows') }

  it('has no Settings entry: the bar holds the six sections and Settings is the toolbar action', () => {
    sections({ sections: six(), settings })
    expect(screen.getAllByRole('tab')).toHaveLength(6)
    expect(screen.queryByTestId('app-section-settings')).toBeNull()
    expect(screen.getByTestId('open-settings-a').textContent).not.toBe('no-action')
  })

  it('offers no action when the user has nothing in Settings', () => {
    sections({ sections: six(), settings: { schema: { addonId: 'x', cap: 'y' } } })
    expect(screen.getByTestId('open-settings-a').textContent).toBe('no-action')
  })

  it('opens Settings as a pushed screen without the bar, and the host Back returns to the section the person was on', () => {
    const onChange = vi.fn()
    sections({ sections: six(), settings, onChange })
    fireEvent.click(screen.getByTestId('app-section-c'))
    fireEvent.click(screen.getByTestId('open-settings-c'))
    expect(screen.getByText('app-rows')).toBeTruthy()
    expect(screen.queryByTestId('app-sections-bar')).toBeNull()
    let went = false
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(true)
    expect(screen.getByTestId('open-settings-c')).toBeTruthy()
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['c', 'settings', 'c'])
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(false)
  })

  it('returns to that section from the toolbar Back too', () => {
    sections({ sections: six(), settings })
    fireEvent.click(screen.getByTestId('app-section-d'))
    fireEvent.click(screen.getByTestId('open-settings-d'))
    fireEvent.click(screen.getByTestId('toolbar-back'))
    expect(screen.getByTestId('open-settings-d')).toBeTruthy()
    expect(screen.queryByText('app-rows')).toBeNull()
  })

  it('a remount while Settings is open lands on the section, with the bar: nobody is stuck in Settings', () => {
    const first = sections({ sections: six(), settings })
    fireEvent.click(screen.getByTestId('app-section-b'))
    fireEvent.click(screen.getByTestId('open-settings-b'))
    expect(screen.getByText('app-rows')).toBeTruthy()
    first.unmount()
    sections({ sections: six(), settings })
    expect(screen.getByTestId('open-settings-b')).toBeTruthy()
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
  })

  it('an app with Settings and no section left has nowhere to go back to: no Back handler, no toolbar Back', () => {
    sections({ sections: [], settings })
    expect(screen.getByText('app-rows')).toBeTruthy()
    expect(screen.queryByTestId('toolbar-back')).toBeNull()
    let went = true
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(false)
    expect(screen.getByText('app-rows')).toBeTruthy()
  })

  it('when Settings vanishes while open, lands on the section it was opened from, says so, and does not reopen by itself', () => {
    const onChange = vi.fn()
    const tree = (s: KitAppSettings): React.ReactElement => React.createElement(ThemeProvider, null, React.createElement(AppSections, { sections: sixStable, settings: s, onChange }))
    const sixStable = six()
    const adminOnly = { schema: { addonId: 'x', cap: 'y' } }
    admin = true
    const view = render(tree(adminOnly))
    fireEvent.click(screen.getByTestId('app-section-c'))
    fireEvent.click(screen.getByTestId('open-settings-c'))
    expect(screen.getByText('schema-form')).toBeTruthy()
    admin = false
    view.rerender(tree({ ...adminOnly }))
    expect(screen.getByTestId('open-settings-c').textContent).toBe('no-action')
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['c', 'settings', 'c'])
    admin = true
    view.rerender(tree({ ...adminOnly }))
    expect(screen.queryByText('schema-form')).toBeNull()
    expect(screen.getByTestId('open-settings-c').textContent).not.toBe('no-action')
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('registers its Back once per opening: a re-render does not put it above a sub-screen opened inside Settings', () => {
    let subBacks = 0
    const Sub = (): React.ReactElement => {
      React.useEffect(
        () =>
          registerHostBack(() => {
            subBacks += 1
            return true
          }),
        [],
      )
      return text('sub-screen')
    }
    const Rows = (): React.ReactElement => {
      const [open, setOpen] = React.useState(false)
      return open ? React.createElement(Sub) : React.createElement('button', { 'data-testid': 'open-sub', onClick: () => setOpen(true) }, 'open-sub')
    }
    const stable = six()
    const withSub = { render: () => React.createElement(Rows) }
    const tree = (): React.ReactElement => React.createElement(ThemeProvider, null, React.createElement(AppSections, { sections: stable, settings: withSub, onChange: () => undefined }))
    const view = render(tree())
    fireEvent.click(screen.getByTestId('open-settings-a'))
    fireEvent.click(screen.getByTestId('open-sub'))
    view.rerender(tree())
    act(() => {
      runHostBack()
    })
    expect(subBacks).toBe(1)
    expect(screen.getByText('sub-screen')).toBeTruthy()
  })

  it('takes no Back while its frame is hidden behind another app, and takes it again when shown', () => {
    const tree = (visible: boolean): React.ReactElement =>
      React.createElement(ThemeProvider, null, React.createElement(KitFrameContext.Provider, { value: { appId: 'x', visible } }, React.createElement(AppSections, { sections: stable, settings })))
    const stable = six()
    const view = render(tree(true))
    fireEvent.click(screen.getByTestId('app-section-b'))
    fireEvent.click(screen.getByTestId('open-settings-b'))
    view.rerender(tree(false))
    let went = true
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(false)
    expect(screen.getByText('app-rows')).toBeTruthy()
    view.rerender(tree(true))
    act(() => {
      went = runHostBack()
    })
    expect(went).toBe(true)
    expect(screen.getByTestId('open-settings-b')).toBeTruthy()
  })

  it('keeps the persistent node mounted under a pushed Settings, with no bar footprint while it is open', async () => {
    const { useBottomNavInset } = await import('../../navigation/bottom-nav-inset.js')
    let mounts = 0
    const Persistent = (): React.ReactElement => {
      const [count] = React.useState(() => ++mounts)
      return React.createElement(Text, { testID: 'persistent-inset' }, `${String(count)}:${String(useBottomNavInset())}`)
    }
    sections({ sections: six(), settings, persistent: React.createElement(Persistent) })
    const inset = (): number => Number(screen.getByTestId('persistent-inset').textContent?.split(':')[1])
    expect(inset()).toBeGreaterThanOrEqual(60)
    fireEvent.click(screen.getByTestId('open-settings-a'))
    expect(screen.getByText('app-rows')).toBeTruthy()
    expect(inset()).toBe(0)
    fireEvent.click(screen.getByTestId('toolbar-back'))
    expect(inset()).toBeGreaterThanOrEqual(60)
    expect(mounts).toBe(1)
  })

  it('a Settings remembered from a five-section bar still has its way back when the app comes back with six', () => {
    const first = sections({ sections: six().slice(0, 5), settings, initial: 'b' })
    fireEvent.click(screen.getByTestId('app-section-settings'))
    first.unmount()
    sections({ sections: six(), settings, initial: 'b' })
    expect(screen.getByText('app-rows')).toBeTruthy()
    expect(screen.queryByTestId('app-sections-bar')).toBeNull()
    fireEvent.click(screen.getByTestId('toolbar-back'))
    expect(screen.getByTestId('open-settings-b')).toBeTruthy()
  })
})

describe('AppSections bottom inset (planning#1241)', () => {
  it('runs the body to the window edge and hands the bar footprint to scrollers', async () => {
    const { useBottomNavInset } = await import('../../navigation/bottom-nav-inset.js')
    const Probe = (): React.ReactElement => React.createElement(Text, { testID: 'probe' }, String(useBottomNavInset()))
    sections({ sections: [{ id: 'a', label: 'A', icon: 'film', render: () => React.createElement(Probe) }, sec('b')] })
    expect(Number(screen.getByTestId('probe').textContent)).toBeGreaterThanOrEqual(60)
    const content = screen.getByTestId('probe').parentElement
    expect(content?.style.paddingBottom ?? '').toBe('')
  })
})

describe('AppSections persistent slot (host API 9)', () => {
  it('stays mounted across section switches: one mount, state kept', () => {
    let mounts = 0
    const Persistent = (): React.ReactElement => {
      const [count] = React.useState(() => ++mounts)
      return React.createElement(Text, { testID: 'persistent-probe' }, `mount-${String(count)}`)
    }
    sections({ sections: [sec('a'), sec('b')], persistent: React.createElement(Persistent) })
    expect(screen.getByTestId('persistent-probe').textContent).toBe('mount-1')
    fireEvent.click(screen.getByTestId('app-section-b'))
    fireEvent.click(screen.getByTestId('app-section-a'))
    expect(screen.getByText('body-a')).toBeTruthy()
    expect(mounts).toBe(1)
    expect(screen.getByTestId('persistent-probe').textContent).toBe('mount-1')
  })

  it('receives the bottom bar footprint and can hide the bar through useAppSectionsHidden', async () => {
    const { useBottomNavInset } = await import('../../navigation/bottom-nav-inset.js')
    let hide = false
    const Persistent = (): React.ReactElement => {
      useAppSectionsHidden(hide)
      return React.createElement(Text, { testID: 'persistent-inset' }, String(useBottomNavInset()))
    }
    const view = sections({ sections: [sec('a'), sec('b')], persistent: React.createElement(Persistent) })
    expect(Number(screen.getByTestId('persistent-inset').textContent)).toBeGreaterThanOrEqual(60)
    expect(screen.getByTestId('app-sections-bar')).toBeTruthy()
    hide = true
    view.rerender(React.createElement(ThemeProvider, null, React.createElement(AppSections, { sections: [sec('a'), sec('b')], persistent: React.createElement(Persistent) })))
    expect(screen.queryByTestId('app-sections-bar')).toBeNull()
  })

  it('draws no slot when none is given', () => {
    sections({ sections: [sec('a'), sec('b')] })
    expect(screen.queryByTestId('app-sections-persistent')).toBeNull()
  })
})

describe('AppSections Settings as tabs (host API 39)', () => {
  it('draws `tabs` in the settings frame and ignores `render` and `schema`', () => {
    admin = true
    sections({
      sections: [sec('a'), sec('b')],
      settings: { tabs: [{ id: 'you', label: 'You', render: () => text('tab-you') }, { id: 'more', label: 'More', render: () => text('tab-more') }], render: () => text('old-rows'), schema: { addonId: 'x', cap: 'y' } },
    })
    fireEvent.click(screen.getByTestId('app-section-settings'))
    expect(screen.getByText('tab-you')).toBeTruthy()
    expect(screen.queryByText('old-rows')).toBeNull()
    expect(screen.queryByText('schema-form')).toBeNull()
    fireEvent.click(screen.getByText('More'))
    expect(screen.getByText('tab-more')).toBeTruthy()
  })

  it('has a Settings entry for tabs alone', () => {
    sections({ sections: [sec('a'), sec('b')], settings: { tabs: [{ id: 'you', label: 'You', render: () => text('tab-you') }] } })
    expect(screen.getByTestId('app-section-settings')).toBeTruthy()
  })
})
