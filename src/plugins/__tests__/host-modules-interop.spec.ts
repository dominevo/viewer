/**
 * @vitest-environment node
 *
 * A plugin bundle is built by esbuild, which compiles `import Video from 'react-native-video'`
 * to `__toESM(require(id)).default`: it reads `.default` only when the module says `__esModule`.
 * Metro defines that flag NON-enumerable, so a spread of the host module dropped it and the
 * plugin got the whole module object ("Element type is invalid … got: object", planning#1058).
 */
import { transformSync } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({ BackHandler: { addEventListener: () => ({ remove: () => undefined }) } }))
vi.mock('react-native-safe-area-context', () => ({}))
vi.mock('@tanstack/react-query', () => ({}))
vi.mock('react-native-video', () => {
  const mod = { default: function NativeVideo() { return null } }
  Object.defineProperty(mod, '__esModule', { value: true, enumerable: false })
  return mod
})
vi.mock('react-native-svg', () => {
  const mod = { default: function SvgRoot() { return null }, Svg: function Svg() { return null }, Path: function Path() { return null } }
  Object.defineProperty(mod, '__esModule', { value: true, enumerable: false })
  return mod
})
vi.mock('../viewer-kit.js', () => ({}))
vi.mock('expo-image', () => ({}))
vi.mock('expo-linear-gradient', () => ({}))
vi.mock('@react-navigation/native-stack', () => ({}))
vi.mock('@react-navigation/native', () => ({ NavigationContainer: function NativeContainer() { return null } }))
vi.mock('../marking-video.js', () => ({ MarkingVideo: function MarkingVideo() { return null } }))
vi.mock('../remembering-navigation.js', () => ({
  RememberingNavigationContainer: function RememberingNavigationContainer() { return null },
}))

import * as NativeSvg from 'react-native-svg'

import { hostRequire } from '../host-modules.js'
import { MarkingVideo } from '../marking-video.js'
import { RememberingNavigationContainer } from '../remembering-navigation.js'

/** Evaluate `source` as a plugin bundle would: esbuild CJS output over the host's require. */
function runAsPlugin(source: string): Record<string, unknown> {
  const { code } = transformSync(source, { format: 'cjs', loader: 'ts' })
  const module: { exports: Record<string, unknown> } = { exports: {} }
  new Function('require', 'module', 'exports', code)(hostRequire(() => true), module, module.exports)
  return module.exports
}

describe('host modules through a bundler interop', () => {
  it('`import Video from react-native-video` is the marking Video', () => {
    expect(runAsPlugin("import Video from 'react-native-video'; export const V = Video").V).toBe(MarkingVideo)
  })

  it('a named NavigationContainer import is the remembering one', () => {
    expect(
      runAsPlugin("import { NavigationContainer } from '@react-navigation/native'; export const N = NavigationContainer").N,
    ).toBe(RememberingNavigationContainer)
  })

  it('the drawing library is the viewer\'s own copy, by name and by default (host API 37)', () => {
    const app = runAsPlugin("import Root, { Svg, Path } from 'react-native-svg'; export const all = [Root, Svg, Path]")
    expect(app.all).toEqual([NativeSvg.default, NativeSvg.Svg, NativeSvg.Path])
  })
})
