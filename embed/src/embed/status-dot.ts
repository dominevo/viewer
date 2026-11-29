/**
 * status-dot — the camera-name pill's dot, from the app's own resolver.
 *
 * `cameraStatusKind` (disabled > offline > recording > online) is the app's one
 * pure rule for what a camera's dot says; this maps its kinds onto the page's
 * theme variables the way the app maps them onto its tokens. A sleeping battery
 * camera shows a moon instead of a dot (`sleeping`).
 */
import {
  DISABLED_DOT_COLOR,
  cameraStatusKind,
  type CameraStatusInput,
  type CameraStatusKind,
} from '../../../src/components/camera/camera-status'

export { cameraStatusKind, type CameraStatusInput, type CameraStatusKind }

/** The dot's colour as a CSS value. */
export function statusDotColor(kind: CameraStatusKind): string {
  switch (kind) {
    case 'disabled':
      return DISABLED_DOT_COLOR
    case 'offline':
      return 'var(--color-foreground-disabled)'
    case 'recording-continuous':
      return 'var(--color-danger)'
    case 'recording-events':
      return 'var(--color-info)'
    case 'online':
      return 'var(--color-success)'
    case 'recording-unknown':
      return 'var(--color-foreground-muted)'
  }
}
