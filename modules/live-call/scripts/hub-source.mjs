/**
 * The hub's own TypeScript, bundled for Node: the vectors and the bench speak with its code, not with a copy of it.
 * `HUB_DIR` (or `--hub`) names a checkout of the server repository that has the media protocol.
 */
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const PROTOCOL = 'packages/types/src/media-protocol/index.ts'

export function hubDir(named = process.env.HUB_DIR) {
  if (named === undefined || !existsSync(path.join(named, PROTOCOL))) {
    console.error('name a checkout of the server that has the media protocol: --hub <dir>, or HUB_DIR')
    process.exit(2)
  }
  return path.resolve(named)
}

/** The checkout's own types, from source: a build of them may be older than the checkout. */
const typesFromSource = (hub) => ({
  name: 'types-from-source',
  setup(build) {
    build.onResolve({ filter: /^@dominevo\/types$/ }, () => ({ path: path.join(hub, 'packages/types/src/index.ts') }))
  },
})

/** Imports `source`, a module whose import paths begin at the checkout. */
export async function importFromHub(hub, source, { external = [] } = {}) {
  const work = mkdtempSync(path.join(tmpdir(), 'live-call-hub-'))
  try {
    const outfile = path.join(work, 'hub.mjs')
    await build({
      stdin: { contents: source, resolveDir: hub, loader: 'ts' },
      bundle: true, format: 'esm', platform: 'node', target: 'node22', outfile, external, logLevel: 'error',
      plugins: [typesFromSource(hub)],
      // Dependencies in CommonJS ask for Node's own modules with `require`.
      banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    })
    // What stays outside is found where the checkout has it.
    symlinkSync(path.join(hub, 'node_modules'), path.join(work, 'node_modules'))
    return await import(pathToFileURL(outfile).href)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
