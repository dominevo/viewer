/**
 * The hub calls are typed from the generated cap definitions. Compile-time
 * proof: `tsc` (the TypeScript Check gate) fails when one of the
 * `@ts-expect-error` lines below stops being an error — i.e. when `capQuery`
 * goes back to accepting plain strings.
 */
import { describe, expect, it } from 'vitest'
import { capMutate, capMutateOrThrow, capQuery } from '../cap-query.js'
import type { CapInput, CapOutput } from '../cap-types.js'

declare const client: Record<string, unknown>

function compileTimeOnly(): void {
  // The router key, a real method, its input.
  void capQuery(client, 'deviceManager', 'listAll', { projection: 'slim' })
  // Injected by the hub for a cap that declares `status`: part of the surface.
  void capQuery(client, 'motion', 'getStatus', { deviceId: 1 })
  void capMutateOrThrow(client, 'mediaLibrary', 'getItem', { itemId: 'x' })
  void capMutate(client, 'mediaLibrary', 'getItem', { itemId: 'x' })

  // @ts-expect-error the kebab cap name is not the router key
  void capQuery(client, 'device-manager', 'listAll', { projection: 'slim' })
  // @ts-expect-error no such router
  void capQuery(client, 'noSuchCap', 'listAll')
  // @ts-expect-error no such method on this cap
  void capQuery(client, 'deviceManager', 'listEverything', {})
  // @ts-expect-error wrong input value
  void capQuery(client, 'deviceManager', 'listAll', { projection: 'huge' })
  // @ts-expect-error a required input field is missing
  void capQuery(client, 'mediaLibrary', 'getItem', {})
  // @ts-expect-error the writes are typed too
  void capMutateOrThrow(client, 'mediaLibrary', 'getItem', { itemId: 3 })
  // @ts-expect-error a plain string name is not a router key
  void capQuery(client, String('deviceManager'), 'listAll', {})

  // The answer is the method's `z.output` (or null), not `unknown`.
  const rows = capQuery(client, 'deviceManager', 'listAll', { projection: 'slim' })
  const typed: Promise<CapOutput<'deviceManager', 'listAll'> | null> = rows
  // @ts-expect-error the answer is not a string
  const wrong: Promise<string | null> = rows
  void typed
  void wrong
  const input: CapInput<'mediaLibrary', 'getItem'> = { itemId: 'x' }
  void input
}

describe('hub calls are typed from the generated cap definitions', () => {
  it('compiles only with a router key, a real method and its input', () => {
    expect(typeof compileTimeOnly).toBe('function')
  })
})
