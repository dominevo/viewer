import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')

/**
 * A plugin's NavigationContainer, its stack navigator and the frame's NavigationIndependentTree must come
 * from ONE navigation package. The router's own copy (`expo-router/...`) keeps its contexts apart: a stack
 * from it registers with the shell's screen and the plugin crashes ("Another navigator is already
 * registered for this container", planning#908).
 */
describe('plugin navigation modules', () => {
  const hostModules = read('../host-modules.ts')
  const frame = read('../PluginAppFrame.tsx')

  it('hands plugins the standalone native stack', () => {
    expect(hostModules).toContain("import * as NativeStack from '@react-navigation/native-stack'")
    expect(hostModules).toContain("'@react-navigation/native-stack': NativeStack")
  })

  it('takes no navigation module from the router copy', () => {
    expect(hostModules).not.toMatch(/from 'expo-router\//)
  })

  it('isolates the plugin with the same package the container comes from', () => {
    expect(hostModules).toContain("import * as ReactNavigation from '@react-navigation/native'")
    expect(frame).toContain("import { NavigationIndependentTree } from '@react-navigation/native'")
  })
})
