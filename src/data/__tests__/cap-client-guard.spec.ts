import { createTRPCClient, httpLink } from '@trpc/client'
import { describe, expect, it } from 'vitest'
import { isCapClient } from '../cap-query.js'

// The tRPC client is a Proxy over a FUNCTION: a guard that accepts only objects refuses the real client
// (the watch pairing answered "no connection to the hub" on a connected phone, planning#1242).
describe('isCapClient', () => {
  it('accepts the real tRPC client, whose typeof is function', () => {
    const client: unknown = createTRPCClient({ links: [httpLink({ url: 'http://127.0.0.1:1' })] })
    expect(typeof client).toBe('function')
    expect(isCapClient(client)).toBe(true)
  })

  it('refuses null, undefined and primitives', () => {
    expect(isCapClient(null)).toBe(false)
    expect(isCapClient(undefined)).toBe(false)
    expect(isCapClient('client')).toBe(false)
  })
})
