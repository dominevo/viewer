import { describe, expect, it } from 'vitest'

import { appIconImageUrl } from '../app-icons.js'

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
