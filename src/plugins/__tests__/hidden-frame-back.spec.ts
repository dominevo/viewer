/**
 * @vitest-environment jsdom
 *
 * Android's Back while a plugin frame is hidden (planning#1691): nothing of the app may take it, and the listeners of what is
 * on screen, registered before the app's, get it. The listener under test is the library's own file, run as it ships.
 */
import { act, cleanup, render } from '@testing-library/react'
import { BaseNavigationContainer, createNavigatorFactory, useNavigationBuilder } from '@react-navigation/core'
import { StackActions, StackRouter } from '@react-navigation/routers'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = () => boolean | null | undefined
const back = vi.hoisted(() => ({ handlers: [] as (() => boolean | null | undefined)[] }))
const BackHandler = vi.hoisted(() => ({
  addEventListener: (_event: string, handler: () => boolean | null | undefined) => {
    back.handlers.push(handler)
    return { remove: () => void back.handlers.splice(back.handlers.indexOf(handler), 1) }
  },
}))
vi.mock('react-native', async (orig) => ({ ...(await orig<Record<string, unknown>>()), BackHandler }))
vi.mock('react-native-video', () => ({ default: () => null }))
vi.mock('../viewer-kit.js', () => ({}))
vi.mock('@react-navigation/native-stack', () => ({}))
vi.mock('@react-navigation/native', async () => {
  const react = await import('react')
  const core = await import('@react-navigation/core')
  const file = resolve(__dirname, '../../../node_modules/@react-navigation/native/lib/module/useBackButton.native.js')
  const module: { exports: { useBackButton?: (ref: unknown) => void } } = { exports: {} }
  // Its two imports become parameters (esbuild does not run under jsdom).
  const code = readFileSync(file, 'utf8').replace(/^import .*$/gm, '').replace(/^export function useBackButton/m, 'module.exports.useBackButton = function')
  new Function('React', 'BackHandler', 'module', code)(react, BackHandler, module)
  const useBackButton = module.exports.useBackButton
  if (useBackButton === undefined) throw new Error('the library moved its Back listener')
  // As the library's own container: the same ref for its listener and for the caller.
  const NavigationContainer = react.forwardRef<unknown, { readonly children: React.ReactNode }>(function Container(props, ref) {
    const own = react.useRef(null)
    useBackButton(own)
    react.useImperativeHandle(ref, () => own.current)
    return react.createElement(core.BaseNavigationContainer, { ref: own, children: props.children })
  })
  return { ...core, NavigationContainer }
})

import { hostRequire } from '../host-modules.js'
import { KitFrameContext } from '../kit-frame.js'
import { RememberingNavigationContainer } from '../remembering-navigation.js'

/** The button: newest listener first, until one takes it. */
const press = (): void => act(() => void [...back.handlers].reverse().some((handler) => handler() === true))

function Stack({ children }: { readonly children: React.ReactNode }): React.ReactElement {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { children })
  return React.createElement(NavigationContent, null, descriptors[state.routes[state.index]?.key ?? '']?.render())
}
const { Navigator, Screen } = createNavigatorFactory(Stack)()
const Page = (): null => null
const nav = React.createRef<React.ComponentRef<typeof RememberingNavigationContainer>>()
const frame = (visible: boolean): React.ReactElement =>
  React.createElement(KitFrameContext.Provider, { value: { appId: 'media', visible } },
    React.createElement(RememberingNavigationContainer, { ref: nav, children: React.createElement(Navigator, null, React.createElement(Screen, { name: 'list', component: Page }), React.createElement(Screen, { name: 'title', component: Page })) }))

let routePops = 0
beforeEach(() => {
  back.handlers.length = 0
  routePops = 0
  // The shell's router listens first: the app is mounted after it.
  BackHandler.addEventListener('hardwareBackPress', () => { routePops += 1; return true })
})
afterEach(cleanup)

describe('the navigation of an app', () => {
  it('on screen it takes Back; hidden it gets nothing and the route pops; on screen again it goes on from where it was', () => {
    const view = render(frame(true))
    act(() => nav.current?.dispatch(StackActions.push('title')))
    act(() => nav.current?.dispatch(StackActions.push('title')))
    press()
    expect([nav.current?.getRootState()?.routes.length, routePops]).toEqual([2, 0])

    view.rerender(frame(false))
    press()
    expect([nav.current?.getRootState()?.routes.length, routePops]).toEqual([2, 1])

    view.rerender(frame(true))
    press()
    expect([nav.current?.getRootState()?.routes.length, routePops]).toEqual([1, 1])
  })
})

describe('an app that listens by itself', () => {
  it('its BackHandler is silent while its frame is hidden', () => {
    let shown = false
    const taken: Handler = vi.fn(() => true)
    const reactNative = Object(hostRequire(() => shown)('react-native'))
    // A bundler's interop copies the own names of a CommonJS module: every one must still be there.
    expect(Object.getOwnPropertyNames(reactNative)).toEqual(expect.arrayContaining(['View', 'Platform', 'BackHandler']))
    const subscription: { remove: () => void } = Reflect.get(reactNative, 'BackHandler').addEventListener('hardwareBackPress', taken)
    press()
    expect(taken).not.toHaveBeenCalled()
    expect(routePops).toBe(1)
    shown = true
    press()
    expect(taken).toHaveBeenCalledTimes(1)
    expect(routePops).toBe(1)
    subscription.remove()
    press()
    expect(routePops).toBe(2)
  })
})
