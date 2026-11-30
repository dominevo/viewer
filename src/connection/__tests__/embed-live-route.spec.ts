/**
 * #800: a consumer of the hub URL must use the route the connection layer
 * resolved as live, never the saved profile URL (a dead domain answered 404
 * and the grid iframe's stream-broker calls failed CORS, tiles black).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { buildGridEmbedConfig } from '../../grid-embed/embed-config.js'
import { buildPlayerEmbedConfig } from '../../live/embed-player-config.js'
import { pickLiveHubUrl } from '../live-hub-url.js'

const DEAD_PROFILE = 'https://camstack.example.top'
const LIVE = 'https://192.0.2.9:4443'

describe('embed config serverUrl', () => {
  it('the grid embed is handed the live route, not the stale profile URL', () => {
    const config = buildGridEmbedConfig({
      serverUrl: pickLiveHubUrl(LIVE, DEAD_PROFILE) ?? '',
      token: 't',
      deviceIds: [1],
      options: { showName: true, quality: 'auto', layout: 'auto' },
      muted: true,
      paused: false,
    } as Parameters<typeof buildGridEmbedConfig>[0])
    expect(config.serverUrl).toBe(LIVE)
  })

  it('the single-camera embed is handed the live route too', () => {
    const config = buildPlayerEmbedConfig({
      serverUrl: pickLiveHubUrl(LIVE, DEAD_PROFILE) ?? '',
      token: 't',
      deviceId: 1,
    } as Parameters<typeof buildPlayerEmbedConfig>[0])
    expect(config.serverUrl).toBe(LIVE)
  })
})

describe('no hub-dialling consumer reads the stored profile URL', () => {
  const FILES = [
    'src/grid-embed/GridLiveEmbed.tsx',
    'src/grid-embed/GridLiveEmbed.web.tsx',
    'src/live/LiveViewWebView.tsx',
    'src/live/LiveView.web.tsx',
    'src/device-embed/DeviceCardEmbed.tsx',
    'src/device-embed/DeviceCardEmbed.web.tsx',
    'src/apps/EmbeddedApp.tsx',
    'src/app/LiveLogShipping.tsx',
  ]
  it.each(FILES)('%s', (file) => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain('useLiveHubUrl()')
    expect(source).not.toMatch(/server\??\.serverUrl/)
  })

  it('the clientlog shipping is wired to the live route, inside the connection', () => {
    expect(readFileSync('app/(app)/_layout.tsx', 'utf8')).toContain('<LiveLogShipping />')
    expect(readFileSync('src/app/LoggerBridge.tsx', 'utf8')).not.toMatch(/configureLogShipping\(\{/)
  })
})
