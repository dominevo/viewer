/**
 * gated-back — Android's Back belongs to the app on screen (planning#1691).
 *
 * Listeners of the hardware Back run newest first until one takes it, and a frame that is hidden (kept, under a page of the
 * shell, or aside for a page it opened) is still mounted: its listeners would take the press of whatever is on screen. A
 * plugin can listen in two ways, and both come from the host: `BackHandler` of the `react-native` it is given, and the
 * `NavigationContainer` it is given, whose own listener goes back only when the container says it can.
 */
import type { NavigationContainerRef, ParamListBase } from '@react-navigation/native'
import type { BackHandler } from 'react-native'

/** Is this frame the one on screen? Asked at each press. */
export type AnswersBack = () => boolean

type HostBackHandler = typeof BackHandler

/** `reactNative` as a plugin gets it: the same module, with a `BackHandler` that is silent while the frame is hidden. */
export function withGatedBack(reactNative: { readonly BackHandler: HostBackHandler }, answersBack: AnswersBack): object {
  const real = reactNative.BackHandler
  const gated: HostBackHandler = {
    ...real,
    addEventListener: (event, handler) => real.addEventListener(event, (press) => (answersBack() ? handler(press) : false)),
  }
  // Descriptors, not a spread: most of the module is lazy getters, and a spread would load every one.
  return Object.create(Object.getPrototypeOf(reactNative), {
    ...Object.getOwnPropertyDescriptors(reactNative),
    BackHandler: { value: gated, enumerable: true, configurable: true, writable: true },
  })
}

const gatedContainers = new WeakSet<object>()

/**
 * Makes a container say it cannot go back while its frame is hidden. The library offers no way to turn its listener off, and
 * that listener asks this very object, so the answer is changed on it; `goBack` and the state are untouched.
 */
export function gateContainerBack(container: Pick<NavigationContainerRef<ParamListBase>, 'canGoBack'>, answersBack: AnswersBack): void {
  if (gatedContainers.has(container)) return
  gatedContainers.add(container)
  const canGoBack = container.canGoBack
  container.canGoBack = () => answersBack() && canGoBack()
}
