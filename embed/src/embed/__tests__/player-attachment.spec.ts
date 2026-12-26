import { createSystem } from '@dominevo/sdk'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stopHighlightTones } from '../highlight-sound'
import { createPlayerAttachment, type PlayerAttachment } from '../player-attachment'

vi.mock('../highlight-sound', () => ({ stopHighlightTones: vi.fn() }))

const system = createSystem({ serverUrl: 'https://hub.test', token: 't', useWebSocket: false })

function attachment(): PlayerAttachment {
  return createPlayerAttachment({
    key: 'k',
    config: { serverUrl: 'https://hub.test', token: 't', deviceId: 7, target: { kind: 'adaptive' }, muted: true },
    system,
    queryClient: new QueryClient(),
  })
}

class Peer {
  signalingState: RTCSignalingState = 'stable'
  close = vi.fn(() => {
    this.signalingState = 'closed'
  })
}

afterEach(() => vi.clearAllMocks())

describe('the connections held for a camera', () => {
  it('lets go of those that closed, however many retries fail while the hub is away', () => {
    const camera = attachment()
    const opening = new Peer()
    camera.holdPeer(opening)
    const failed = Array.from({ length: 500 }, () => {
      const peer = new Peer()
      camera.holdPeer(peer)
      peer.close()
      return peer
    })
    camera.release()
    // Released, it closes what it still holds: never more than the newest of the closed ones.
    expect(failed.filter((peer) => peer.close.mock.calls.length > 1).length).toBeLessThanOrEqual(1)
    expect(opening.close).toHaveBeenCalledOnce()
  })

  it('closes one that turns up after the camera has gone', () => {
    const camera = attachment()
    camera.release()
    const late = new Peer()
    camera.holdPeer(late)
    expect(late.close).toHaveBeenCalledOnce()
  })
})

it('a highlight tone does not go on after its camera', () => {
  const camera = attachment()
  expect(stopHighlightTones).not.toHaveBeenCalled()
  camera.release()
  expect(stopHighlightTones).toHaveBeenCalledOnce()
})
