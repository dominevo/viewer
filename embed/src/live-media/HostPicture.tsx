/**
 * HostPicture: in the place of `MediaPicture` while the host can draw the camera's live picture (planning#1794). For
 * the live picture it draws nothing and opens no stream: the host's is under the page. For a recording, a clip and talk
 * it is `MediaPicture`, unseen and unheard until it has its own picture.
 */
import type { ReactElement } from 'react'
import { useSyncExternalStore } from 'react'
import type { HostPictureController } from './host-picture-controller'
import { MediaPicture, type MediaPictureProps } from './MediaPicture'
import { handoffView } from './picture-handoff'

interface PlayerPictureProps extends MediaPictureProps {
  /** `null`: the host draws nothing. */
  readonly picture: HostPictureController | null
}

export function PlayerPicture({ picture, ...page }: PlayerPictureProps): ReactElement | null {
  return picture === null ? <MediaPicture {...page} /> : <HostPicture {...page} picture={picture} />
}

function HostPicture({ picture, ...page }: MediaPictureProps & { readonly picture: HostPictureController }): ReactElement | null {
  const { phase, isPressed } = useSyncExternalStore(picture.subscribe, picture.snapshot)
  const view = handoffView(phase)
  if (!view.hasPagePlayer) return null
  /** What the page's player says of its picture counts while that is the one there. */
  const isThere = (): boolean => picture.snapshot().phase === 'page'
  return (
    <div data-testid="page-picture" style={{ position: 'absolute', inset: 0, opacity: view.isTransparent ? 0 : 1 }}>
      <MediaPicture
        {...page}
        isMuted={page.isMuted || !view.isPageHeard}
        isAsked={page.isAsked || isPressed}
        onState={(state) => {
          const isDrawn = state.state === 'playing'
          // A failure is the page's to show as well: the host's picture would hide it.
          if (isDrawn || state.state === 'error' || state.state === 'trying-again') picture.pageShows()
          if (isThere()) page.onState(state)
          if (isDrawn) page.talk.talks.arrived(page.deviceId)
        }}
        onServed={(served) => {
          if (isThere()) page.onServed(served)
        }}
        onSoundNote={(note) => {
          if (isThere()) page.onSoundNote(note)
        }}
      />
    </div>
  )
}
