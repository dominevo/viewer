/**
 * proof-host — the `require` of the camera page bundle (planning#909, stage 4): the plugin registry, plus the
 * shell's own modules and packages of `shell-core.ts`. An addon gets the registry alone.
 */
import type { HostRequire } from '../plugins/host-registry.js'
import { SHELL_CORE_PREFIX, type ShellModules } from './shell-core.js'

export interface ShellCoreOffer {
  readonly modules: ShellModules
  readonly packages: ShellModules
  readonly onLoadError: (id: string, error: unknown) => void
}

const own = (offered: ShellModules, id: string): (() => unknown) | undefined =>
  Object.prototype.hasOwnProperty.call(offered, id) ? offered[id] : undefined

export function withShellCore(base: HostRequire, { modules, packages, onLoadError }: ShellCoreOffer): HostRequire {
  return (id) => {
    const inShell = id.startsWith(SHELL_CORE_PREFIX)
    const load = inShell ? own(modules, id.slice(SHELL_CORE_PREFIX.length)) : own(packages, id)
    if (load === undefined) return base(id)
    try {
      return load()
    } catch (error) {
      onLoadError(id, error)
      throw new Error(`module ${id} is not available in this build of the app`)
    }
  }
}
