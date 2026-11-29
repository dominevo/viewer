import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The single view draws every indicator in the EMBED (one component, shared
 * with the wall tile). The host draws none: a second copy over the picture is
 * how an indicator showed twice. The host keeps only what takes a touch — the
 * control groups — and says how much room they take.
 */
const read = (...p: string[]): string => readFileSync(join(process.cwd(), ...p), 'utf8')

const INDICATORS = [
  'CameraNameTag',
  'DoorbellBadge',
  'AudioLevelMeter',
  'OccupancyBadge',
  'MotionBadge',
  'StreamStatsOverlay',
  'LiveViewersBadge',
  'DeviceInfoOverlay',
  'OverlayReadouts',
  'useReadoutEntries',
]

describe('the host renders no indicator nodes over the single view', () => {
  const chrome = read('src', 'components', 'camera', 'overlay', 'ChromeLayer.tsx')
  const controls = read('src', 'components', 'camera', 'StreamOverlayControls.tsx')
  const screen = read('src', 'screens', 'CameraDetailScreen.tsx')

  it.each(INDICATORS)('%s is not mounted by the chrome layer, the controls or the screen', (name) => {
    for (const [file, src] of [['ChromeLayer', chrome], ['StreamOverlayControls', controls], ['CameraDetailScreen', screen]] as const) {
      expect(src, `${file} mentions ${name}`).not.toMatch(new RegExp(`<${name}\\b|import[^;]*\\b${name}\\b`))
    }
  })

  it('the chrome layer stacks only the two control groups', () => {
    expect(chrome).toContain("id: 'controlsLeft'")
    expect(chrome).toContain("id: 'controlsRight'")
    expect(chrome.match(/\bid: '/g)).toHaveLength(2)
  })

  it('the screen hands the picture to the embed, and says how much corner its controls take', () => {
    expect(screen).toContain('overlayBridge={overlayBridge}')
    expect(screen).toContain('onReserve: setReservedSlots')
  })
})
