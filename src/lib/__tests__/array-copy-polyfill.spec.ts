import { describe, expect, it } from 'vitest'
import { installArrayCopyMethods } from '../array-copy-polyfill'

/** A fresh prototype-like object: Array methods the engine lacks, none inherited. */
function bare(): Record<string, unknown> {
  const proto: Record<string, unknown> = {}
  installArrayCopyMethods(proto)
  return proto
}

function call<T>(proto: Record<string, unknown>, name: string, self: ArrayLike<T>, ...args: unknown[]): unknown {
  const fn = proto[name]
  if (typeof fn !== 'function') throw new Error(`${name} not installed`)
  return fn.apply(self, args)
}

describe('installArrayCopyMethods', () => {
  it('installs all four on an object lacking them, non-enumerable', () => {
    const proto: Record<string, unknown> = {}
    expect(installArrayCopyMethods(proto)).toEqual(['toSorted', 'toReversed', 'toSpliced', 'with'])
    expect(Object.keys(proto)).toEqual([])
    expect(typeof proto.toSorted).toBe('function')
  })

  it('never replaces a native implementation', () => {
    const native = () => 'native'
    const proto = { toSorted: native }
    const added = installArrayCopyMethods(proto)
    expect(proto.toSorted).toBe(native)
    expect(added).not.toContain('toSorted')
  })

  it('toSorted returns a sorted copy, with and without a comparator', () => {
    const p = bare()
    const src = [3, 1, 2]
    expect(call(p, 'toSorted', src)).toEqual([1, 2, 3])
    expect(call(p, 'toSorted', src, (a: number, b: number) => b - a)).toEqual([3, 2, 1])
    expect(src).toEqual([3, 1, 2])
    expect(() => call(p, 'toSorted', src, 'nope')).toThrow(TypeError)
  })

  it('toReversed returns a reversed copy', () => {
    const src = [1, 2, 3]
    expect(call(bare(), 'toReversed', src)).toEqual([3, 2, 1])
    expect(src).toEqual([1, 2, 3])
  })

  it('toSpliced removes and inserts on a copy, negative start counts from the end', () => {
    const p = bare()
    const src = [1, 2, 3, 4]
    expect(call(p, 'toSpliced', src, 1, 2, 'a', 'b', 'c')).toEqual([1, 'a', 'b', 'c', 4])
    expect(call(p, 'toSpliced', src, -1, 1)).toEqual([1, 2, 3])
    expect(call(p, 'toSpliced', src, 2)).toEqual([1, 2])
    expect(call(p, 'toSpliced', src)).toEqual([1, 2, 3, 4])
    expect(src).toEqual([1, 2, 3, 4])
  })

  it('with replaces one index on a copy, negative index from the end, RangeError out of range', () => {
    const p = bare()
    const src = [1, 2, 3]
    expect(call(p, 'with', src, 0, 9)).toEqual([9, 2, 3])
    expect(call(p, 'with', src, -1, 9)).toEqual([1, 2, 9])
    expect(src).toEqual([1, 2, 3])
    expect(() => call(p, 'with', src, 3, 9)).toThrow(RangeError)
    expect(() => call(p, 'with', src, -4, 9)).toThrow(RangeError)
  })

  it('the real Array.prototype is left callable', () => {
    expect([2, 1].toSorted()).toEqual([1, 2])
  })
})
