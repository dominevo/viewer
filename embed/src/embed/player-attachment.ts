/**
 * player-attachment — one camera lent to the player page by its host, until it is given back (planning#1368).
 *
 * The React tree under an attachment is keyed by it, so everything a component holds goes with it. This is what React
 * does not take down by itself: what the player is still about to say, and what the platform plays outside the tree.
 */
import type { System } from '@dominevo/sdk'
import type { QueryClient } from '@tanstack/react-query'
import { emitHost, setLogDeviceTag } from './host-bridge'
import { stopHighlightTones } from './highlight-sound'
import type { EmbedConfig } from './player-config'
import type { HostBox } from './use-host-box'

type HeldPeer = Pick<RTCPeerConnection, 'close' | 'signalingState'>

export interface PlayerAttachment {
  /** The React key: two attachments never share a component, even for the same camera. */
  readonly key: string
  readonly config: EmbedConfig
  readonly box?: HostBox
  readonly system: System
  readonly queryClient: QueryClient
  /** Tell the host something about this camera. Says nothing once the camera has been given back. */
  readonly post: (msg: unknown) => void
  /** Every open connection made for this camera: one being prepared behind the picture is known to nobody else. */
  readonly holdPeer: (pc: HeldPeer) => void
  /** Call before the player unmounts: its teardown is not news for the host, and must not be heard. */
  readonly release: () => void
  readonly isReleased: () => boolean
}

export type PlayerAttachmentInput = Pick<PlayerAttachment, 'key' | 'config' | 'box' | 'system' | 'queryClient'>

/** What a video says when it enters or leaves picture in picture, on either platform. */
const PRESENTATION_EVENTS = ['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture'] as const

/**
 * The host has its own listeners on the video (`PIP_MODE_WATCH_SCRIPT`), and the event comes after the window has
 * closed, when the page may be on the next camera. Capturing listeners run first, whoever was added before.
 */
function silencePresentation(video: HTMLVideoElement): void {
  for (const name of PRESENTATION_EVENTS) {
    video.addEventListener(name, (event) => event.stopImmediatePropagation(), { capture: true })
  }
}

/**
 * A video that is in picture in picture, or playing sound, may go on after it has left the document, so it is stopped
 * first. Without its stream it holds no frame either.
 */
function stopVideo(video: HTMLVideoElement): void {
  silencePresentation(video)
  if (video.webkitPresentationMode === 'picture-in-picture') video.webkitSetPresentationMode?.('inline')
  if (document.pictureInPictureElement === video) {
    void document.exitPictureInPicture().catch(() => {
      /* already closed by the viewer */
    })
  }
  video.muted = true
  video.pause()
  video.srcObject = null
  // The media connection's picture is an address, not a stream.
  if (video.hasAttribute('src')) {
    video.removeAttribute('src')
    video.load()
  }
}

export function createPlayerAttachment(input: PlayerAttachmentInput): PlayerAttachment {
  let released = false
  const peers = new Set<HeldPeer>()
  return {
    ...input,
    post: (msg) => {
      if (!released) emitHost(msg)
    },
    isReleased: () => released,
    holdPeer: (pc) => {
      if (released) return pc.close()
      // Closing a connection raises no event on it, so the closed ones go when the next is made: with the hub away
      // the player makes one per retry, for as long as the page is open.
      peers.forEach((held) => {
        if (held.signalingState === 'closed') peers.delete(held)
      })
      peers.add(pc)
    },
    release: () => {
      released = true
      peers.forEach((pc) => pc.close())
      peers.clear()
      document.querySelectorAll('video').forEach(stopVideo)
      stopHighlightTones()
      setLogDeviceTag(null)
    },
  }
}
