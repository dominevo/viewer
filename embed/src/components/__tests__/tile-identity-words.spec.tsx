/**
 * The identity indicators: what the name pill's dot SAYS (state, not only
 * presence), the camera's doorbell gate, and that no English word is written
 * in the component — they all come from the injected labels.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TileCameraName, TileDeviceInfo, hasDoorbellFeature, type DeviceIdentity } from '../TileIdentityIndicators'
import { DEFAULT_TILE_LABELS, resolveTileLabels } from '../../embed/tile-labels'
import { readoutText } from '../../embed/readout-values'
import { parseDeviceInfo } from '../../embed/device-info'
import { statusDotColor } from '../../embed/status-dot'

afterEach(cleanup)

const base: DeviceIdentity = {
  name: 'Garden',
  online: true,
  disabled: false,
  features: [],
  recordingMode: 'off',
  sleeping: false,
}
const dot = () => screen.getByTestId('tile-camera-name-dot')

describe('the name pill', () => {
  it('shows the dot of the camera STATE, by the app\'s own resolver', () => {
    const cases: readonly [Partial<DeviceIdentity>, string][] = [
      [{ disabled: true }, 'disabled'],
      [{ online: false }, 'offline'],
      [{ recordingMode: 'continuous' }, 'recording-continuous'],
      [{ recordingMode: 'events' }, 'recording-events'],
      [{ recordingMode: 'off' }, 'online'],
      [{ recordingMode: null }, 'recording-unknown'],
    ]
    for (const [patch, kind] of cases) {
      render(<TileCameraName deviceId={1} identity={{ ...base, ...patch }} text={undefined} fallbackPrefix="Camera" />)
      expect(dot().getAttribute('data-kind'), kind).toBe(kind)
      cleanup()
    }
  })

  it('a recording camera is not drawn like one that is merely online', () => {
    expect(statusDotColor('recording-continuous')).not.toBe(statusDotColor('online'))
    expect(statusDotColor('recording-unknown')).not.toBe(statusDotColor('online'))
  })

  it('a sleeping battery camera shows the moon, a disabled one still its dot', () => {
    render(<TileCameraName deviceId={1} identity={{ ...base, sleeping: true }} text={undefined} fallbackPrefix="Camera" />)
    expect(screen.queryByTestId('tile-camera-name-moon')).not.toBeNull()
    expect(screen.queryByTestId('tile-camera-name-dot')).toBeNull()
    cleanup()
    render(
      <TileCameraName deviceId={1} identity={{ ...base, sleeping: true, disabled: true }} text={undefined} fallbackPrefix="Camera" />,
    )
    expect(screen.queryByTestId('tile-camera-name-dot')).not.toBeNull()
  })

  it('writes the client\'s name (a local rename) over the hub\'s, and the injected word when unnamed', () => {
    render(<TileCameraName deviceId={7} identity={base} text="Porta" fallbackPrefix="Camera" />)
    expect(screen.getByTestId('tile-camera-name').textContent).toBe('Porta')
    cleanup()
    render(<TileCameraName deviceId={7} identity={{ ...base, name: '' }} text={undefined} fallbackPrefix="Telecamera" />)
    expect(screen.getByTestId('tile-camera-name').textContent).toBe('Telecamera 7')
  })

  it('draws nothing until it knows anything', () => {
    const { container } = render(<TileCameraName deviceId={7} identity={null} text={undefined} fallbackPrefix="Camera" />)
    expect(container.textContent).toBe('')
  })
})

describe('the doorbell gate', () => {
  it('is the camera feature, and unknown until the hub answered', () => {
    expect(hasDoorbellFeature(null)).toBeNull()
    expect(hasDoorbellFeature(base)).toBe(false)
    expect(hasDoorbellFeature({ ...base, features: ['doorbell-button'] })).toBe(true)
  })
})

describe('the words come from the labels', () => {
  const field = { kind: 'cameraField', sectionId: 's', fieldKey: 'k' } as const
  const readout = { id: 'r', source: field, label: 'L', corner: 'top-left' } as const
  const fields = [{ sectionId: 's', key: 'k', value: true, label: 'L' }] as never

  it('an on/off readout writes the injected words', () => {
    const it = resolveTileLabels({ on: 'Acceso', off: 'Spento' })
    expect(readoutText(readout, fields, { on: it.on, off: it.off })).toBe('Acceso')
    expect(readoutText(readout, fields)).toBe('On')
  })

  it('the offline device pill is the injected word', () => {
    const info = parseDeviceInfo({
      locale: 'it',
      battery: null,
      network: { kind: 'offline', strengthPct: null, label: null },
    })
    render(<TileDeviceInfo info={info} labels={resolveTileLabels({ offline: 'Non in linea' })} />)
    expect(screen.getByTestId('tile-device-info-network').textContent).toBe('Non in linea')
  })

  it('no English default is written inside the indicators or the stack', () => {
    for (const file of ['TileIdentityIndicators.tsx', 'TileOverlayStacks.tsx']) {
      const src = readFileSync(join(__dirname, '..', file), 'utf8')
      for (const word of [DEFAULT_TILE_LABELS.ringing, DEFAULT_TILE_LABELS.offline]) {
        expect(src.includes(`'${word}'`), `'${word}' in ${file}`).toBe(false)
        expect(src.includes(`"${word}"`), `"${word}" in ${file}`).toBe(false)
      }
    }
  })
})
