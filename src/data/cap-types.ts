/**
 * The hub's cap surface as TYPES, derived from the generated cap definitions in
 * `@dominevo/types`: router key → method → `z.input` / `z.output`.
 *
 * Type-only: nothing here exists at runtime, so no Zod and no cap definition is
 * bundled. The client indexes its tRPC router by the cap's ROUTER KEY
 * (`mediaLibrary`), not the cap's kebab name (`media-library`).
 */
import type * as Types from '@dominevo/types'
import type { z } from 'zod'

/** Every router key of the hub client (`mediaLibrary`, `deviceManager`, …). */
export type CapRouterKey = keyof Types.CapabilityRouterMap

/** The generated definition of the cap behind a router key (`<key>Capability`). */
type CapDefinition<K extends CapRouterKey> = `${K}Capability` extends keyof typeof Types
  ? (typeof Types)[`${K}Capability`]
  : never

type DeclaredMethods<D> = D extends { readonly methods: infer M } ? M : unknown
/** `getStatus` is injected by the hub for a cap that declares a `status` block. */
type StatusMethods<D> = D extends { readonly status: object } ? typeof Types.DEVICE_STATUS_METHOD : unknown
/** The three settings-contribution methods are injected for `exposesDeviceSettings`. */
type SettingsMethods<D> = D extends { readonly exposesDeviceSettings: true }
  ? typeof Types.DEVICE_SETTINGS_CONTRIBUTION_METHODS
  : unknown

/** The methods the hub mounts for a cap: declared ones plus the injected ones. */
export type CapMethods<K extends CapRouterKey> = DeclaredMethods<CapDefinition<K>> &
  StatusMethods<CapDefinition<K>> &
  SettingsMethods<CapDefinition<K>>

/** A method name of the cap behind router key `K`. */
export type CapMethodOf<K extends CapRouterKey> = keyof CapMethods<K> & string

type MethodSchema<K extends CapRouterKey, M extends CapMethodOf<K>> = CapMethods<K>[M]

/**
 * A call input is only READ by the helper, so a `readonly` array (the
 * viewer's own view models are `readonly` throughout) is as good as a mutable
 * one: Zod's `z.input` spells `number[]`, which would refuse it.
 */
type DeepReadonly<T> = T extends readonly (infer E)[]
  ? readonly DeepReadonly<E>[]
  : T extends object
    ? { readonly [P in keyof T]: DeepReadonly<T[P]> }
    : T

/** What the caller passes: the method's `z.input`, read-only. */
export type CapInput<K extends CapRouterKey, M extends CapMethodOf<K>> =
  MethodSchema<K, M> extends { readonly input: infer I extends z.ZodType } ? DeepReadonly<z.input<I>> : never

/** What the hub answers: the method's `z.output`. */
export type CapOutput<K extends CapRouterKey, M extends CapMethodOf<K>> =
  MethodSchema<K, M> extends { readonly output: infer O extends z.ZodType } ? z.output<O> : never

/** The `(input?, options?)` tail of a typed call: `input` is optional only when the method takes `void`. */
export type CapCallTail<K extends CapRouterKey, M extends CapMethodOf<K>, O> =
  undefined extends CapInput<K, M> ? [input?: CapInput<K, M>, options?: O] : [input: CapInput<K, M>, options?: O]
