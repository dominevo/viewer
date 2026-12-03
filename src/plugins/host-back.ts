/**
 * host-back — how a plugin's own navigation answers the shell strip's Back. The plugin registers a
 * handler through the kit's `useHostBack`; the handler answers whether it went back inside the
 * plugin (`true`) or has no history left (`false`, and the strip leaves the app). The most recently
 * registered handler runs; a plugin that registers none always leaves.
 */
export type HostBackHandler = () => boolean;

const handlers: HostBackHandler[] = [];

/** Register `handler`; the returned function removes it. */
export function registerHostBack(handler: HostBackHandler): () => void {
  handlers.push(handler);
  return () => {
    const at = handlers.lastIndexOf(handler);
    if (at >= 0) handlers.splice(at, 1);
  };
}

/** Ask the plugin to go back; `false` when none is registered, it has nothing to go back to, or it threw. */
export function runHostBack(): boolean {
  const handler = handlers[handlers.length - 1];
  if (handler === undefined) return false;
  try {
    return handler();
  } catch {
    return false;
  }
}
