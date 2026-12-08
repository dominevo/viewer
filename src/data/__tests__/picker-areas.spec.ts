/**
 * Reading the hub's areas for the device pickers (planning#961).
 *
 * The tree walks stand in for `@dominevo/types`' `areaIncludes` / `areaPath`
 * (the bare entry may not be imported for a value here): a parent includes its
 * descendants, a path runs root first, and a corrupt cycle terminates.
 */
import { describe, expect, it } from 'vitest'
import { answeredAreas, areaIncludes, areaPath, parsePickerAreas } from '../use-picker-areas.js'

const AREAS = [
  { id: 'casa', name: 'Casa', parentId: null },
  { id: 'terra', name: 'Piano terra', parentId: 'casa' },
  { id: 'sala', name: 'Sala', parentId: 'terra' },
  { id: 'garden', name: 'Garden', parentId: null },
]

describe('areaIncludes', () => {
  it('is the area and every descendant', () => {
    expect([...areaIncludes(AREAS, 'casa')].sort()).toEqual(['casa', 'sala', 'terra'])
    expect([...areaIncludes(AREAS, 'garden')]).toEqual(['garden'])
  })
  it('includes nothing for an unknown id', () => {
    expect(areaIncludes(AREAS, 'nope').size).toBe(0)
  })
  it('terminates on a cycle', () => {
    const cyclic = [
      { id: 'a', name: 'A', parentId: 'b' },
      { id: 'b', name: 'B', parentId: 'a' },
    ]
    expect([...areaIncludes(cyclic, 'a')].sort()).toEqual(['a', 'b'])
    expect(areaPath(cyclic, 'a').map((area) => area.id)).toEqual(['b', 'a'])
  })
})

describe('areaPath', () => {
  it('runs from the root down to the area', () => {
    expect(areaPath(AREAS, 'sala').map((area) => area.name)).toEqual(['Casa', 'Piano terra', 'Sala'])
  })
  it('is empty for an unknown id', () => {
    expect(areaPath(AREAS, 'nope')).toEqual([])
  })
})

describe('parsePickerAreas', () => {
  it('keeps a usable area, trimming its name and normalising its parent', () => {
    expect(parsePickerAreas([{ id: 'a', name: ' Casa ', parentId: '' }, { id: 'b', name: 'B', parentId: 'a' }])).toEqual([
      { id: 'a', name: 'Casa', parentId: null },
      { id: 'b', name: 'B', parentId: 'a' },
    ])
  })
  it('drops what cannot be selected or named, and anything that is not a list', () => {
    expect(parsePickerAreas([{ id: '', name: 'x' }, { id: 'c', name: '  ' }, 3, null, { id: 'd', name: 'D' }]).map((a) => a.id)).toEqual(['d'])
    expect(parsePickerAreas(undefined)).toEqual([])
    expect(parsePickerAreas({ areas: [] })).toEqual([])
  })
})

describe('answeredAreas', () => {
  it('carries the two walks over the answered list', () => {
    const read = answeredAreas(AREAS)
    if (read.state !== 'answered') throw new Error('expected an answered read')
    expect(read.path('terra').map((area) => area.id)).toEqual(['casa', 'terra'])
    expect(read.includes('terra').has('sala')).toBe(true)
  })
})
