/**
 * last-picture: the frame a video shows now, to be drawn while another player comes up in its place. `null` when there
 * is none, or the browser does not give it.
 */
const JPEG_QUALITY = 0.85

export function lastPictureOf(video: HTMLVideoElement | null): string | null {
  if (video === null || video.videoWidth < 2 || video.videoHeight < 2) return null
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  try {
    const context = canvas.getContext('2d')
    if (context === null) return null
    context.drawImage(video, 0, 0)
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  } catch {
    return null
  }
}
