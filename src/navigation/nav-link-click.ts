/**
 * When a click on a bar entry is ours to handle on the web. An entry is a real link
 * (`<a href>`), so a modified or non-primary click (cmd/ctrl/shift/alt, middle button,
 * a `target` other than self) belongs to the browser — a new tab, a new window, a download.
 * Only the plain primary click is taken over, to switch in-app with no page load.
 *
 * Takes any event: a native press event carries none of these fields and counts as plain.
 */
function flag(e: object, key: string): boolean {
  return key in e && Reflect.get(e, key) === true
}

function linkTarget(e: object): unknown {
  const current: unknown = 'currentTarget' in e ? Reflect.get(e, 'currentTarget') : null
  return typeof current === 'object' && current !== null && 'target' in current ? Reflect.get(current, 'target') : null
}

export function isPlainPrimaryClick(e: object): boolean {
  if (flag(e, 'defaultPrevented')) return false
  if (flag(e, 'metaKey') || flag(e, 'ctrlKey') || flag(e, 'shiftKey') || flag(e, 'altKey')) return false
  const button: unknown = 'button' in e ? Reflect.get(e, 'button') : null
  if (typeof button === 'number' && button !== 0) return false
  const target = linkTarget(e)
  return target == null || target === '' || target === '_self' || target === 'self'
}
