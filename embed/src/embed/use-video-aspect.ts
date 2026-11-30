/**
 * use-video-aspect — the shape of the picture a `<video>` is actually showing.
 *
 * The boxes are normalised to the FRAME, and the player letterboxes a stream
 * that is not the box's shape, so they are placed on the picture rather than on
 * the box (`pictureRectIn`). The app learns that shape from the stream's stats
 * (`src/live/stream-aspect`); the page has the element itself, which knows its
 * decoded size the moment metadata arrives and again whenever the stream
 * renegotiates a new one (`resize`). An element that has not decoded a frame
 * yet reads as 16:9 (`aspectOfSize`), the same default the app uses.
 */
import { useEffect, useState } from 'react'
import { aspectOfSize } from '../../../src/live/aspect-of'

export function useVideoAspect(video: HTMLVideoElement | null): number {
  const [aspect, setAspect] = useState(() => aspectOfSize(video?.videoWidth, video?.videoHeight))
  useEffect(() => {
    if (video === null) return
    const read = (): void => setAspect(aspectOfSize(video.videoWidth, video.videoHeight))
    read()
    video.addEventListener('loadedmetadata', read)
    video.addEventListener('resize', read)
    return () => {
      video.removeEventListener('loadedmetadata', read)
      video.removeEventListener('resize', read)
    }
  }, [video])
  return aspect
}
