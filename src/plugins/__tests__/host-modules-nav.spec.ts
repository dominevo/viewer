/**
 * @vitest-environment jsdom
 *
 * What a plugin's `require` returns for navigation and video is the host's remembering versions:
 * that is what makes the memory (#942) reach a plugin that was written without knowing about it.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native-video', async () => {
  const react = await import('react')
  return { default: react.forwardRef(() => null) }
})
vi.mock('../viewer-kit.js', () => ({}))
vi.mock('expo-image', () => ({}))
vi.mock('expo-linear-gradient', () => ({}))
vi.mock('@react-navigation/native-stack', () => ({}))
vi.mock('@react-navigation/native', async () => {
  const react = await import('react')
  return { NavigationContainer: () => null, NavigationIndependentTree: () => null, NavigationRouteContext: react.createContext(undefined) }
})

import { hostRequire } from '../host-modules.js'
import { MarkingVideo } from '../marking-video.js'
import { RememberingNavigationContainer } from '../remembering-navigation.js'

describe('hostRequire', () => {
  it('hands plugins the remembering NavigationContainer, the rest of the module untouched', () => {
    const mod = hostRequire(() => true)('@react-navigation/native')
    if (typeof mod !== 'object' || mod === null) throw new Error('module missing')
    expect(Reflect.get(mod, 'NavigationContainer')).toBe(RememberingNavigationContainer)
    expect(typeof Reflect.get(mod, 'NavigationIndependentTree')).not.toBe('undefined')
  })

  it('hands plugins the marking Video as the default export of react-native-video', () => {
    const mod = hostRequire(() => true)('react-native-video')
    if (typeof mod !== 'object' || mod === null) throw new Error('module missing')
    expect(Reflect.get(mod, 'default')).toBe(MarkingVideo)
  })
})
