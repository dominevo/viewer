import { describe, expect, it } from 'vitest'

import { chromeSpendsTopInset, hasPluginImmersive, pluginChrome, PLUGIN_IMMERSIVE_PREFIX } from '../plugin-chrome.js'

describe('plugin chrome (planning#956)', () => {
  it('a plugin app always wears the shell strip: nothing it declares replaces the shell bar', () => {
    expect(pluginChrome({ immersive: false })).toEqual({ kind: 'strip' })
  })

  it('only a user\'s fullscreen (immersive) draws no bar at all', () => {
    expect(pluginChrome({ immersive: true })).toEqual({ kind: 'none' })
  })

  it('the top inset is spent by the strip, not by immersive', () => {
    expect(chromeSpendsTopInset({ kind: 'strip' })).toBe(true)
    expect(chromeSpendsTopInset({ kind: 'none' })).toBe(false)
  })

  it('only a plugin-prefixed immersive owner counts as the plugin\'s', () => {
    expect(hasPluginImmersive(['grid-wall'])).toBe(false)
    expect(hasPluginImmersive(['grid-wall', `${PLUGIN_IMMERSIVE_PREFIX}:r1:`])).toBe(true)
  })
})
