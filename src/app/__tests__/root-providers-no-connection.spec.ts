/**
 * RootProviders mounts ABOVE ConnectionProvider (that one lives in app/(app)/_layout.tsx). A component it renders
 * that calls useConnection() throws on mount, and the root error boundary then replaces EVERY screen with the error
 * page — 0.1.187 shipped exactly that with DeviceValueCatalogBridge. This reads the components RootProviders imports
 * and refuses any whose module calls useConnection().
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const rootProviders = resolve(here, '../RootProviders.tsx')

function importedModules(source: string, fromFile: string): readonly string[] {
  const specs = [...source.matchAll(/from '(\.{1,2}\/[^']+)'/g)].map((m) => m[1] ?? '')
  return specs
    .map((spec) => resolve(dirname(fromFile), spec.replace(/\.js$/, '')))
    .flatMap((base) => ['.tsx', '.ts'].map((ext) => base + ext))
    .filter((file) => existsSync(file))
}

describe('RootProviders', () => {
  it('renders no component that needs the hub connection', () => {
    const source = readFileSync(rootProviders, 'utf8')
    const offenders = importedModules(source, rootProviders).filter((file) =>
      /\buseConnection\(\)/.test(readFileSync(file, 'utf8')),
    )
    expect(offenders).toEqual([])
  })
})
