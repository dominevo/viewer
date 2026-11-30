/** Which name the shared row shows: the app's rename, else the hub's, never an id composed by the page. */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TileCameraName, type DeviceIdentity } from '../TileIdentityIndicators'

vi.mock('@dominevo/ui-library', async (orig) => ({ ...(await orig<object>()) }))
afterEach(cleanup)

const identity: DeviceIdentity = { name: 'Hub porch', online: true, disabled: false, features: [], recordingMode: null, sleeping: false }
const show = (text: string | undefined) => {
  render(<TileCameraName deviceId={7} identity={identity} text={text} fallbackPrefix="Camera" />)
  return screen.getByTestId('tile-camera-name').textContent
}

describe('TileCameraName', () => {
  it('shows the rename the app sent', () => expect(show('Front door')).toContain('Front door'))
  it('with no text, the hub identity wins — not "Camera 7"', () => {
    const t = show(undefined)
    expect(t).toContain('Hub porch')
    expect(t).not.toContain('Camera 7')
  })
})
