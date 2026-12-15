/**
 * `chrome=watch`: the notification content extension's tile shows the video and the speaker, nothing else — no camera
 * name (not even faded in on reveal), no linked-devices button, no PTZ. The default tile is unchanged.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@dominevo/ui-library', async (orig) => ({
  ...(await orig<object>()),
  CameraStreamPlayer: () => null,
  useLiveEvent: () => undefined,
  useDeviceWebrtc: () => ({
    handleOffer: vi.fn(),
    getIceServers: vi.fn(),
    addIceCandidate: vi.fn(),
    getIceCandidates: vi.fn(),
    closeSession: vi.fn(),
  }),
}))
vi.mock('../../embed/use-tile-highlight', () => ({ useTileHighlight: () => null }))

import { GridTilePlayer } from '../GridTilePlayer'

afterEach(cleanup)

const systemStub = (): never => {
  const trpc = new Proxy(() => undefined, {
    get: () => trpc,
    apply: () => Promise.resolve([]),
  })
  return { trpcClient: trpc, serverUrl: 'https://hub.example.com' } as never
}

function mount(chrome: 'watch' | undefined, showName = false) {
  return render(
    <GridTilePlayer
      system={systemStub()}
      deviceId={7}
      name="Porch"
      quality="auto"
      muted
      paused={false}
      showName={showName}
      chrome={chrome}
      audioActive={false}
      micActive={false}
      onTogglePause={vi.fn()}
      onToggleAudio={vi.fn()}
      onToggleMic={vi.fn()}
      onOpen={vi.fn()}
      ptzSupported
      onPtz={vi.fn()}
      onCellPanel={vi.fn()}
      cellW={640}
      cellH={360}
    />,
  )
}

describe('GridTilePlayer chrome', () => {
  it('default tile: PTZ and linked-devices buttons and the name row', () => {
    mount(undefined, true)
    expect(screen.queryByLabelText('PTZ')).not.toBeNull()
    expect(screen.queryByLabelText('Linked devices')).not.toBeNull()
    expect(screen.queryByTestId('tile-camera-name')).not.toBeNull()
  })

  it('chrome=watch: no name, no linked-devices bulb, no PTZ; the speaker stays', () => {
    mount('watch')
    expect(screen.queryByTestId('tile-camera-name')).toBeNull()
    expect(screen.queryByLabelText('Linked devices')).toBeNull()
    expect(screen.queryByLabelText('More actions')).toBeNull()
    expect(screen.queryByLabelText('PTZ')).toBeNull()
    expect(screen.queryByLabelText('Listen')).not.toBeNull()
  })

  it('chrome=watch hides the name even when names=1', () => {
    mount('watch', true)
    expect(screen.queryByTestId('tile-camera-name')).toBeNull()
  })
})
