/**
 * The device search is keyed by the hub it was asked of, and a previous answer stands in for the next one only inside
 * the same hub (planning#1353).
 */
import { describe, expect, it } from 'vitest'
import { deviceSearchKey, sameHubKey } from '../use-device-search.js'

describe('deviceSearchKey', () => {
  it('differs per hub for the same query, and per query for the same hub', () => {
    const query = { limit: 200 }
    expect(deviceSearchKey(query, 'hub-a')).not.toEqual(deviceSearchKey(query, 'hub-b'))
    expect(deviceSearchKey(query, 'hub-a')).toEqual(deviceSearchKey(query, 'hub-a'))
    expect(deviceSearchKey({ text: 'x' }, 'hub-a')).not.toEqual(deviceSearchKey(query, 'hub-a'))
  })
})

describe('placeholder data across hubs', () => {
  it('is kept for the same hub and dropped for another', () => {
    const previous = deviceSearchKey({ text: 'k' }, 'hub-a')
    expect(sameHubKey(previous, 'hub-a')).toBe(true)
    expect(sameHubKey(previous, 'hub-b')).toBe(false)
    expect(sameHubKey(undefined, 'hub-a')).toBe(false)
  })
})
