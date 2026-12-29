/**
 * A component whose code loads the first time it is drawn, and that can be drawn again after a load that failed.
 *
 * `React.lazy` keeps a rejection for good: on the web one lost request would leave the component unavailable until the
 * page is reloaded. The new attempt is not made here at the rejection, which React answers by rendering again: that
 * would load for ever. It is made by who draws the block, with `useNewTry`, once each time it starts to draw it.
 */
import { createElement, lazy, useState, type ComponentType, type LazyExoticComponent } from 'react'

export interface LazyBlockControls {
  /** Loads the code before it is needed. Rejects as the load does; a later draw or preload tries again. */
  readonly preload: () => Promise<void>
  /** The next draw loads again, if the last load failed. Called through {@link useNewTry}. */
  readonly renew: () => void
}

/** For who draws a block: a mount is a new try. Call it OUTSIDE the `Suspense` around the block, whose inside restarts while it loads. */
export function useNewTry(renew: (() => void) | undefined): void {
  useState(() => renew?.())
}

export type LazyBlock<Props extends object> = ComponentType<Props> & LazyBlockControls

export function lazyBlock<Props extends object>(load: () => Promise<ComponentType<Props>>): LazyBlock<Props> {
  type Code = { readonly default: ComponentType<Props> }
  let code: Promise<Code> | null = null
  const read = (): Promise<Code> => {
    code ??= load().then(
      (component) => ({ default: component }),
      (error: unknown) => {
        code = null
        throw error
      },
    )
    return code
  }

  let failed = false
  const attempt = (): LazyExoticComponent<ComponentType<Props>> =>
    lazy(() => read().catch((error: unknown) => {
      failed = true
      throw error
    }))
  let drawn = attempt()

  const Block = (props: Props): React.JSX.Element => createElement<Props>(drawn, props)
  return Object.assign(Block, {
    preload: async (): Promise<void> => { await read() },
    renew: (): void => {
      if (!failed) return
      failed = false
      drawn = attempt()
    },
  })
}
