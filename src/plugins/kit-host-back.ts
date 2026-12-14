/** `useHostBack` — the plugin's answer to the shell strip's Back. Its own module so it runs under node without the whole kit. */
import { useEffect, useRef } from 'react'

import { registerHostBack } from './host-back.js'
import { useFrameVisible } from './kit-frame.js'

/**
 * Answer the shell strip's Back while this component is mounted. Return `true` when the plugin went
 * back inside itself, `false` to let the strip leave the app. Optional: a plugin without it always leaves.
 */
export function useHostBack(handler: () => boolean): void {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  // A kept (hidden) frame takes no Back: the app on screen answers it.
  const visible = useFrameVisible()
  useEffect(() => (visible ? registerHostBack(() => latest.current()) : undefined), [visible])
}
