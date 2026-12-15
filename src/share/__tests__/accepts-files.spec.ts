import { describe, expect, it } from 'vitest'

import { parseAcceptsFiles } from '../accepts-files.js'

describe('parseAcceptsFiles', () => {
  it('reads a route, with or without a size limit', () => {
    expect(parseAcceptsFiles({ route: '/upload' })).toEqual({ route: '/upload' })
    expect(parseAcceptsFiles({ route: '/upload/new', maxBytes: 5_000_000 })).toEqual({ route: '/upload/new', maxBytes: 5_000_000 })
    expect(parseAcceptsFiles({ route: '/', maxBytes: 10.9 })).toEqual({ route: '/', maxBytes: 10 })
  })

  it('is null when absent or not an object', () => {
    for (const raw of [undefined, null, 'x', 7, [], true]) expect(parseAcceptsFiles(raw)).toBeNull()
  })

  it('is null for a route that is missing, relative, protocol-relative, or carries a query', () => {
    for (const route of [undefined, '', 'upload', '//host/x', '/a?b=1', '/a#b', '/a b', 4]) expect(parseAcceptsFiles({ route })).toBeNull()
  })

  it('is null for a limit that is present but unreadable: a broken declaration is not "no limit"', () => {
    for (const maxBytes of ['10', 0, -1, Number.NaN, Number.POSITIVE_INFINITY, null]) expect(parseAcceptsFiles({ route: '/u', maxBytes })).toBeNull()
  })
})
