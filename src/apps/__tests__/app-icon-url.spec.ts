import { describe, expect, it } from 'vitest'

import { appIconDrawing, appIconImageUrl, appIconRequest } from '../app-icons.js'

describe('appIconImageUrl', () => {
  const icon = { kind: 'image', asset: 'assets/viewer/favicon.svg', darkAsset: 'assets/viewer/favicon-dark.svg' } as const
  it('serves the asset from the addon package, and the dark variant on a dark surface', () => {
    expect(appIconImageUrl('https://hub.example/', 'pipeline-orchestrator', icon, false)).toBe(
      'https://hub.example/api/addon-assets/pipeline-orchestrator/assets/viewer/favicon.svg',
    )
    expect(appIconImageUrl('https://hub.example', 'x', icon, true)).toBe('https://hub.example/api/addon-assets/x/assets/viewer/favicon-dark.svg')
  })
  it('falls back to the light asset when there is no dark one', () => {
    expect(appIconImageUrl('https://h', 'x', { kind: 'image', asset: 'a b.svg' }, true)).toBe('https://h/api/addon-assets/x/a%20b.svg')
  })
})

describe('appIconRequest — authenticated like a snapshot', () => {
  const icon = { kind: 'image', asset: 'a.svg', darkAsset: 'd.svg' } as const
  it('attaches the bearer on web too, and on native', () => {
    for (const platform of ['web', 'ios', 'android']) {
      expect(appIconRequest(platform, 'https://h', 'x', icon, false, 'tok').headers).toEqual({ Authorization: 'Bearer tok' })
    }
  })
  it('sends no header without a token', () => {
    expect(appIconRequest('web', 'https://h', 'x', icon, false, null).headers).toBeUndefined()
  })
  it('chooses the dark asset on a dark surface', () => {
    expect(appIconRequest('ios', 'https://h', 'x', icon, true, null).uri).toBe('https://h/api/addon-assets/x/d.svg')
  })
})

describe('appIconDrawing', () => {
  it('draws the image until it fails, then the glyph', () => {
    const icon = { kind: 'image', asset: 'a.svg' } as const
    expect(appIconDrawing(icon, false)).toEqual({ kind: 'image' })
    expect(appIconDrawing(icon, true)).toEqual({ kind: 'glyph', name: 'layers' })
    expect(appIconDrawing({ kind: 'glyph', name: 'camera' }, false)).toEqual({ kind: 'glyph', name: 'camera' })
  })
})
