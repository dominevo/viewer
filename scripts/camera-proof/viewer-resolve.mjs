/**
 * esbuild resolves the viewer's sources the way Metro does: a relative `.js` specifier is a TypeScript
 * source, and a platform file (`x.ios.tsx`, `x.native.tsx`, `x.web.tsx`) wins over the plain one.
 */
import { existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const { rewriteJsSpecifier } = createRequire(import.meta.url)('../lib/metro-js-specifier.js')

const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.json']

/** The platform suffixes Metro tries, in order; the empty one is the plain file. */
export function platformSuffixes(platform) {
  return platform === 'web' ? ['.web', ''] : [`.${platform}`, '.native', '']
}

/** Every extension esbuild tries for a package file, platform files first. */
export function resolveExtensions(platform) {
  return platformSuffixes(platform).flatMap((suffix) => EXTENSIONS.map((ext) => `${suffix}${ext}`))
}

function isFile(path) {
  return existsSync(path) && statSync(path).isFile()
}

/** The source file a relative specifier of our own tree names, or `null`. */
export function resolveOwn(root, importer, specifier, platform) {
  if (!specifier.startsWith('.')) return null
  const bare = rewriteJsSpecifier(root, importer, specifier) ?? specifier
  const base = resolve(dirname(importer), bare)
  for (const candidate of [base, join(base, 'index')]) {
    for (const ext of resolveExtensions(platform)) if (isFile(`${candidate}${ext}`)) return `${candidate}${ext}`
  }
  return isFile(base) ? base : null
}
