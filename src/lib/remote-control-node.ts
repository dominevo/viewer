import type { IconNode } from './icon-nodes.generated.js'

/**
 * The remote-control glyph (a handheld remote: body, round key, four buttons). Lucide has no icon for it, so it is
 * defined here once, as plain data: the viewer's `RemoteControl` draws it and `scripts/generate-catalog-icons.mjs`
 * writes it into the native catalogue under `REMOTE_CONTROL_KEY`, so the Devices widgets' Remote button wears the
 * same glyph.
 */
export const REMOTE_CONTROL_KEY = 'remote-control'

export const REMOTE_CONTROL_NODE: IconNode = [
  ['rect', { x: '7', y: '2', width: '10', height: '20', rx: '3' }],
  ['circle', { cx: '12', cy: '8', r: '2.5' }],
  ['path', { d: 'M10 14h.01' }],
  ['path', { d: 'M14 14h.01' }],
  ['path', { d: 'M10 18h.01' }],
  ['path', { d: 'M14 18h.01' }],
]
