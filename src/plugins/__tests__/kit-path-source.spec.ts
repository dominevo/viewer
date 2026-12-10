import { describe, expect, it } from 'vitest'

import { kitPathSource, parsePathListing, PathBrowseUnavailableError, type PathBrowseCall, type PathBrowseInput, type PathBrowseMethod } from '../kit-path-source.js'

interface Seen {
  readonly method: PathBrowseMethod
  readonly input: PathBrowseInput
}

function recorder(answer: (method: PathBrowseMethod, input: PathBrowseInput) => unknown): { readonly call: PathBrowseCall; readonly seen: Seen[] } {
  const seen: Seen[] = []
  return {
    seen,
    call: async (method, input) => {
      seen.push({ method, input })
      return answer(method, input)
    },
  }
}

describe('kitPathSource', () => {
  it('reads the roots from the allowed roots of the node it was made for', async () => {
    const { call, seen } = recorder(() => ['/mnt', '', 7, '/data'])
    await expect(kitPathSource(call, 'n1').roots()).resolves.toEqual(['/mnt', '/data'])
    expect(seen).toEqual([{ method: 'listAllowedRoots', input: { nodeId: 'n1' } }])
  })

  it('browses a path on that node and keeps only well-formed folders', async () => {
    const { call, seen } = recorder(() => ({
      path: '/mnt/media',
      entries: [{ name: 'series', path: '/mnt/media/series' }, { name: 'broken' }, 'x'],
      freeBytes: 10,
      totalBytes: 20,
    }))
    await expect(kitPathSource(call, 'hub').browse('/mnt/media')).resolves.toEqual({
      path: '/mnt/media',
      entries: [{ name: 'series', path: '/mnt/media/series' }],
      freeBytes: 10,
      totalBytes: 20,
    })
    expect(seen).toEqual([{ method: 'browse', input: { nodeId: 'hub', path: '/mnt/media' } }])
  })

  it('a hub that answers nothing is unavailable, never an empty folder or no roots', async () => {
    const source = kitPathSource(recorder(() => null).call, 'hub')
    await expect(source.roots()).rejects.toBeInstanceOf(PathBrowseUnavailableError)
    await expect(source.browse('/')).rejects.toBeInstanceOf(PathBrowseUnavailableError)
  })

  it('a refused read stays the hub\'s own error', async () => {
    const source = kitPathSource(async () => { throw new Error('EACCES: /root') }, 'hub')
    await expect(source.browse('/root')).rejects.toThrow('EACCES: /root')
  })

  it('offers no folder creation', () => {
    expect(kitPathSource(recorder(() => null).call, 'hub').createDir).toBeUndefined()
  })
})

describe('parsePathListing', () => {
  it('reads unknown sizes as null and refuses an answer that is not a listing', () => {
    expect(parsePathListing({ path: '/a', entries: [] })).toEqual({ path: '/a', entries: [], freeBytes: null, totalBytes: null })
    expect(() => parsePathListing({ entries: [] })).toThrow('unexpected folder listing')
    expect(() => parsePathListing('nope')).toThrow('unexpected folder listing')
  })
})
