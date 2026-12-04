import { describe, expect, it } from 'vitest'

import { chromeSpendsTopInset, hasPluginImmersive, pluginChrome, pluginHeaderOf, PLUGIN_IMMERSIVE_PREFIX } from '../plugin-chrome.js'
import type { ShellHeaderOwner } from '../../shell/shell-header-store.js'

const owner = (id: string, spec: ShellHeaderOwner['spec']): ShellHeaderOwner => ({ owner: id, spec })

describe('plugin chrome (planning#908 kit 2)', () => {
  it('a plugin that declares nothing keeps the strip', () => {
    expect(pluginChrome({ header: null, immersive: false })).toEqual({ kind: 'strip' })
  })

  it('a declared header replaces the strip: root and inner forms, optionally an overlay', () => {
    expect(pluginChrome({ header: { form: 'root', title: 'Home' }, immersive: false })).toEqual({ kind: 'bar', form: 'root', overlay: false })
    expect(pluginChrome({ header: { form: 'inner' }, immersive: false })).toEqual({ kind: 'bar', form: 'inner', overlay: false })
    expect(pluginChrome({ header: { form: 'inner', overlay: true }, immersive: false })).toEqual({ kind: 'bar', form: 'inner', overlay: true })
  })

  it('immersive draws no bar at all, declared or not', () => {
    expect(pluginChrome({ header: null, immersive: true })).toEqual({ kind: 'none' })
    expect(pluginChrome({ header: { form: 'inner' }, immersive: true })).toEqual({ kind: 'none' })
  })

  it('the top inset is spent by the strip and a solid bar, not by an overlay bar or immersive', () => {
    expect(chromeSpendsTopInset({ kind: 'strip' })).toBe(true)
    expect(chromeSpendsTopInset({ kind: 'bar', form: 'root', overlay: false })).toBe(true)
    expect(chromeSpendsTopInset({ kind: 'bar', form: 'inner', overlay: true })).toBe(false)
    expect(chromeSpendsTopInset({ kind: 'none' })).toBe(false)
  })

  it('only a claim that carries a form is the plugin\'s: a Viewer screen under the overlay never draws its bar over it', () => {
    const owners = [owner('plugin', { form: 'inner', title: 'Movie' }), owner('viewer', { title: 'Cameras' })]
    expect(pluginHeaderOf(owners)?.title).toBe('Movie')
    expect(pluginHeaderOf([owner('viewer', { title: 'Cameras' })])).toBeNull()
  })

  it('only a plugin-prefixed immersive owner counts as the plugin\'s', () => {
    expect(hasPluginImmersive(['grid-wall'])).toBe(false)
    expect(hasPluginImmersive(['grid-wall', `${PLUGIN_IMMERSIVE_PREFIX}:r1:`])).toBe(true)
  })
})
