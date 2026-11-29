import { describe, it, expect } from 'vitest'
import { buildTileStacks } from '../tile-stack'
import { tileOverlaySchema } from '../embed-grid-config'

/**
 * One component draws the single view and a wall tile, so the same overlay
 * config must stack the same, and the client's native chrome must push a stack
 * rather than overlap it. The config goes through the page's own schema first,
 * as it does on the wire.
 */
const wire = {
  cameraName: 'top-left',
  doorbell: 'top-left',
  readouts: [
    {
      id: 'dev9.k',
      source: { kind: 'deviceField', deviceId: 9, sectionId: 's', fieldKey: 'k' },
      label: 'Temp',
      corner: 'top-left',
    },
  ],
}
const overlay = tileOverlaySchema.parse(wire)

describe('the single view and a tile with the same config', () => {
  it('stack the name, the doorbell and the pinned readouts identically', () => {
    const single = buildTileStacks(overlay, {}, { controlsVisible: true })
    const tile = buildTileStacks(tileOverlaySchema.parse(JSON.parse(JSON.stringify(wire))), {}, { controlsVisible: true })
    expect(tile).toEqual(single)
    const ids = single.flatMap((s) => s.ids)
    expect(ids).toEqual(expect.arrayContaining(['cameraName', 'doorbell', 'readout:dev9.k']))
  })

  it('the name comes before the doorbell, as the host layer ordered them', () => {
    const ids = buildTileStacks(overlay)[0]?.ids ?? []
    expect(ids.indexOf('cameraName')).toBeLessThan(ids.indexOf('doorbell'))
  })
})

describe('a reserved slot pushes the stack', () => {
  const topLeft = (reserved: Parameters<typeof buildTileStacks>[1]) =>
    buildTileStacks(tileOverlaySchema.parse({ cameraName: 'top-left' }), reserved)[0]?.style

  it('a top anchor starts below what the native chrome takes', () => {
    const free = Number.parseFloat(String(topLeft({})?.top))
    const pushed = Number.parseFloat(String(topLeft({ 'top-left': { width: 90, height: 60 } })?.top))
    expect(pushed).toBe(free + 60)
  })

  it('a slot at another anchor changes nothing', () => {
    expect(topLeft({ 'bottom-right': { width: 90, height: 60 } })).toEqual(topLeft({}))
  })
})

describe('the fade flags follow the host controls', () => {
  it('a faded indicator is gone while the controls are hidden, the rest stay', () => {
    const o = tileOverlaySchema.parse({ cameraName: 'top-left', doorbell: 'top-left', fade: ['doorbell'] })
    expect(buildTileStacks(o, {}, { controlsVisible: true }).flatMap((s) => s.ids)).toContain('doorbell')
    const hidden = buildTileStacks(o, {}, { controlsVisible: false }).flatMap((s) => s.ids)
    expect(hidden).not.toContain('doorbell')
    expect(hidden).toContain('cameraName')
  })
})
