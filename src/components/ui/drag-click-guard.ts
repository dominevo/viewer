/**
 * In a browser a press is a `click`, and one follows the release of a mouse however far it went: a drag over a tile would
 * also open the tile. From the moment a drag begins until a pointer goes down again, no click of a pointer gets through.
 */
import { Platform } from 'react-native'

/** The click of a key has no `detail`: it belongs to no drag. */
const swallow = (event: MouseEvent): void => {
  if (event.detail > 0) event.stopPropagation()
}

/** Ends by itself, at the next press: a click always comes after one. */
export function swallowDragClick(): void {
  if (Platform.OS !== 'web') return
  // The same listener added twice is one.
  window.addEventListener('click', swallow, { capture: true })
  window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, { capture: true }), { capture: true, once: true })
}
