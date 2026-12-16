/**
 * `chrome=watch`: the notification content extension's tile shows the video and the speaker, nothing else — no camera
 * name (not even faded in on reveal), no linked-devices button, no PTZ. The default tile is unchanged.
 */
import { cleanup, render, screen } from '@testing-library/react'
import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// What the mocked player reports; each test sets it. A new value re-reports on the next render.
let playerStateForTest = 'playing'
vi.mock('@dominevo/ui-library', async (orig) => ({
  ...(await orig<object>()),
  CameraStreamPlayer: (props: { onStateChange?: (s: string) => void }) => {
    React.useEffect(() => props.onStateChange?.(playerStateForTest), [props])
    return null
  },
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

interface Extra {
  readonly notificationHost?: boolean
  readonly onToggleAudio?: () => void
  readonly audioActive?: boolean
}

function tile(chrome: 'watch' | undefined, showName: boolean, extra: Extra) {
  return (
    <GridTilePlayer
      system={systemStub()}
      deviceId={7}
      name="Porch"
      quality="auto"
      muted
      paused={false}
      showName={showName}
      chrome={chrome}
      audioActive={extra.audioActive ?? false}
      notificationHost={extra.notificationHost}
      micActive={false}
      onTogglePause={vi.fn()}
      onToggleAudio={extra.onToggleAudio ?? vi.fn()}
      onToggleMic={vi.fn()}
      onOpen={vi.fn()}
      ptzSupported
      onPtz={vi.fn()}
      onCellPanel={vi.fn()}
      cellW={640}
      cellH={360}
    />
  )
}

function mount(chrome: 'watch' | undefined, showName = false, extra: Extra = {}) {
  return render(tile(chrome, showName, extra))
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

  describe('notification extension host', () => {
    const nce = (onToggleAudio: () => void, audioActive = false): Extra => ({
      notificationHost: true,
      onToggleAudio,
      audioActive,
    })

    it('no pause control, the speaker is up without a tap, audio-on is asked once', () => {
      playerStateForTest = 'playing'
      const onToggleAudio = vi.fn()
      mount('watch', false, nce(onToggleAudio))
      expect(screen.queryByLabelText('Pause')).toBeNull()
      expect(screen.queryByLabelText('Play')).toBeNull()
      const speaker = screen.getByLabelText('Listen')
      expect(speaker.style.pointerEvents).toBe('auto')
      expect(onToggleAudio).toHaveBeenCalledTimes(1)
      expect(onToggleAudio).toHaveBeenCalledWith(7)
    })

    it('not playing yet: no audio request', () => {
      playerStateForTest = 'connecting'
      const onToggleAudio = vi.fn()
      mount('watch', false, nce(onToggleAudio))
      expect(onToggleAudio).not.toHaveBeenCalled()
    })

    it('a re-render of the same playing tile does not ask again', () => {
      playerStateForTest = 'playing'
      const onToggleAudio = vi.fn()
      const { rerender } = mount('watch', false, nce(onToggleAudio))
      // The page hands the tile a fresh callback on every render.
      rerender(tile('watch', false, nce(() => onToggleAudio())))
      rerender(tile('watch', false, nce(() => onToggleAudio())))
      expect(onToggleAudio).toHaveBeenCalledTimes(1)
    })

    it('playing, disconnected, playing again does not ask twice', () => {
      playerStateForTest = 'playing'
      const onToggleAudio = vi.fn()
      const { rerender } = mount('watch', false, nce(onToggleAudio))
      playerStateForTest = 'disconnected'
      rerender(tile('watch', false, nce(onToggleAudio)))
      playerStateForTest = 'playing'
      rerender(tile('watch', false, nce(onToggleAudio)))
      expect(onToggleAudio).toHaveBeenCalledTimes(1)
    })

    it('audio already on at the first play, then muted by the viewer: never turned back on', () => {
      playerStateForTest = 'playing'
      const onToggleAudio = vi.fn()
      const { rerender } = mount('watch', false, nce(onToggleAudio, true))
      expect(onToggleAudio).not.toHaveBeenCalled()
      rerender(tile('watch', false, nce(onToggleAudio, false)))
      expect(onToggleAudio).not.toHaveBeenCalled()
    })

    it('any other host: pause control, speaker inside the fading controls, no auto audio', () => {
      playerStateForTest = 'playing'
      const onToggleAudio = vi.fn()
      mount('watch', false, { onToggleAudio })
      expect(screen.queryByLabelText('Pause')).not.toBeNull()
      expect(screen.getByLabelText('Listen').style.pointerEvents).toBe('none')
      expect(onToggleAudio).not.toHaveBeenCalled()
    })
  })
})
