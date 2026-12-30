/** The guard on `getSystem()` during a render, on lines of its own and on this repository. */
import { describe, expect, it } from 'vitest'

import { findRenderReads, renderReads } from '../check-live-system.mjs'

const linesOf = (text: string): readonly number[] => renderReads(text, 'src/x.tsx')

describe('check-live-system', () => {
  it.each([
    ['a hook', 'function useUrl() { return c.getSystem()?.serverUrl }'],
    ['an optional controller', 'function useUrl() { return c?.controller.getSystem() }'],
    ['a component', 'const Tile = () => { const s = c.getSystem(); return null }'],
    ['a component in memo', 'const Tile = memo(function () { return c.getSystem() })'],
    ['a memo of a hook', 'function useUrl() { return useMemo(() => c.getSystem(), [c]) }'],
    ['a first value of a state', 'function useUrl() { return React.useState(() => c.getSystem()) }'],
  ])('refuses it in %s', (_where, text) => {
    expect(linesOf(text)).toEqual([1])
  })

  it.each([
    ['an effect', 'function useUrl() { useEffect(() => { c.getSystem() }, [c]) }'],
    ['a callback', 'function useUrl() { return useCallback(() => c.getSystem(), [c]) }'],
    ['a query', 'function useUrl() { return useQuery({ queryFn: async () => c.getSystem() }) }'],
    ['a plain function', 'function read(c) { return c.getSystem() }'],
  ])('leaves it in %s', (_where, text) => {
    expect(linesOf(text)).toEqual([])
  })

  it('finds none in the app', () => {
    expect(findRenderReads(process.cwd())).toEqual([])
  })
})
