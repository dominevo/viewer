import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (...p: string[]): string => readFileSync(join(process.cwd(), 'src', ...p), 'utf8')

/** The player is the WebView embed on every native platform, so the border and
 *  its detection / audio inputs never fork on the platform. */
describe('the single view has one player, on every platform', () => {
  const screen = read('screens', 'CameraDetailScreen.tsx')

  it('no platform flag decides who draws the highlight', () => {
    expect(screen).not.toContain('useWebViewPlayer')
    expect(screen).toContain('highlight={activeEmbedHighlight}')
  })

  it('the host runs no detection or audio subscription for the border', () => {
    expect(screen).toContain('useDetections(deviceId, false)')
    expect(screen).toContain("useAudioActive(deviceId, 'off', cameraHighlight.audioDb)")
  })

  it('the host border draws over recorded playback only', () => {
    expect(screen).toContain('playbackOverlaysVisible && gates.border')
  })
})
