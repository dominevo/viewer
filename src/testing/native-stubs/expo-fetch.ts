/** Mount harness stub: the streaming fetch is the runtime's own, looked up per call so a spec can replace it. */
export const fetch: typeof globalThis.fetch = (input, init) => globalThis.fetch(input, init)
