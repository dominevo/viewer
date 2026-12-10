import { describe, expect, it } from 'vitest'

import { useLogStore } from '../../lib/logger.js'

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

const listing = (path: string, names: readonly string[] = []): unknown => ({ path, entries: names.map((name) => ({ name, path: `${path}/${name}` })), freeBytes: 1, totalBytes: 2 })

class HubError extends Error {
  readonly data: { readonly code: string }
  constructor(code: string, message: string) {
    super(message)
    this.data = { code }
  }
}

describe('kitPathSource', () => {
  it('starts from the real top of the node, not from the roots a folder may be created in', async () => {
    const { call, seen } = recorder((method, input) => (method === 'browse' ? listing(input.path ?? '', ['data', 'recordings']) : ['/mnt']))
    const source = kitPathSource(call, 'n1')
    await expect(source.roots()).resolves.toEqual(['/'])
    expect(seen).toEqual([{ method: 'browse', input: { nodeId: 'n1', path: '/' } }])
    // A folder outside every allowed root is reached as asked.
    await source.browse('/recordings')
    expect(seen.at(-1)).toEqual({ method: 'browse', input: { nodeId: 'n1', path: '/recordings' } })
  })

  it('a node that refuses the top is browsed from its allowed roots that open, at their real path, and kept inside them', async () => {
    const real: Readonly<Record<string, string>> = { '/mnt': '/mnt', '/media': '/srv/media', '/srv/media': '/srv/media', '/srv/media/a': '/srv/media/a' }
    const { call, seen } = recorder((method, input) => {
      if (method === 'listAllowedRoots') return ['/mnt', '/Volumes', '/media']
      const at = real[input.path ?? '']
      if (at === undefined) throw new Error(`refused: ${input.path}`)
      return listing(at)
    })
    const source = kitPathSource(call, 'hub')
    // `/Volumes` does not exist on the node; `/media` is a link the node lists under `/srv/media`.
    await expect(source.roots()).resolves.toEqual(['/mnt', '/srv/media'])
    await source.browse('/srv/media/a')
    expect(seen.at(-1)?.input.path).toBe('/srv/media/a')
    await source.browse('/etc')
    expect(seen.at(-1)?.input.path).toBe('/mnt')
    await source.browse('/mntx')
    expect(seen.at(-1)?.input.path).toBe('/mnt')
  })

  it('says so when the top fails for another reason, and still falls back to the allowed roots', async () => {
    const { call } = recorder((method, input) => {
      if (method === 'listAllowedRoots') return ['/mnt']
      if (input.path === '/') throw new Error('timed out')
      return listing(input.path ?? '')
    })
    await expect(kitPathSource(call, 'agent-7').roots()).resolves.toEqual(['/mnt'])
    const lines = useLogStore.getState().entries.filter((entry) => entry.level === 'warn' && entry.msg.includes('top of the disk did not open'))
    expect(lines.map((entry) => entry.data)).toContainEqual({ nodeId: 'agent-7', error: 'timed out' })
  })

  it('a hub without the procedures THROWS not-found: that is unavailable, not a failed folder', async () => {
    const source = kitPathSource(async (method) => { throw new HubError('NOT_FOUND', `No procedure found on path "filesystemBrowse.${method}"`) }, 'hub')
    await expect(source.roots()).rejects.toBeInstanceOf(PathBrowseUnavailableError)
  })

  it('a session the hub refuses THROWS forbidden: unavailable, on the roots and on a folder', async () => {
    const source = kitPathSource(async () => { throw new HubError('FORBIDDEN', 'admin only') }, 'hub')
    await expect(source.roots()).rejects.toBeInstanceOf(PathBrowseUnavailableError)
    await expect(source.browse('/data')).rejects.toBeInstanceOf(PathBrowseUnavailableError)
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
