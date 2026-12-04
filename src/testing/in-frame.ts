/**
 * in-frame — mount a screen under the shell frame, as the app does.
 *
 * A screen that declares its top bar (`useShellHeader`) draws nothing of it itself: a spec that
 * reaches for one of its controls needs the frame's bar around it. The caller mocks
 * `ConnectionProvider` with `connectionStubModule()` and passes the route as `pathname`.
 */
import React from 'react'

import { ShellFrame } from '../shell/ShellFrame.js'

export function inFrame(element: React.ReactElement): React.ReactElement {
  return React.createElement(ShellFrame, null, element)
}
