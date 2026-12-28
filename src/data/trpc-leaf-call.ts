/** Walk `path` on the tRPC proxy and call its `query` / `mutate` leaf (the proxy is `unknown` at this boundary). */
export async function trpcLeafCall(
  trpcClient: unknown,
  path: readonly string[],
  leaf: 'query' | 'mutate',
  input: unknown,
): Promise<unknown> {
  let node: unknown = trpcClient
  for (const key of path) {
    node = (typeof node === 'object' || typeof node === 'function') && node !== null ? Reflect.get(node, key) : undefined
  }
  const fn: unknown = node != null ? Reflect.get(node, leaf) : undefined
  if (typeof fn !== 'function') throw new Error(`${path.join('.')} unavailable`)
  return await Promise.resolve(Reflect.apply(fn, node, [input]))
}
