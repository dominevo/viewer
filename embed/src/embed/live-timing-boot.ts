/**
 * First import of `main.tsx`: ES modules evaluate in import order, so this runs before React and the app load.
 * Marks the page's script start for the notification extension's open timeline (a no-op in every other host).
 */
import { postLiveTiming } from './host-bridge'
import { bootBody } from './live-timing'

postLiveTiming(bootBody(Date.now(), performance.now()))
