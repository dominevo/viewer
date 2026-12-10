import { describe, expect, it } from 'vitest'

import { folderCrumbs, startLocation, topLocation, upLocation } from '../folder-sheet-model.js'

describe('folder sheet: where it opens', () => {
  it('opens on the stored folder', () => {
    expect(startLocation(' /mnt/media ', ['/mnt', '/data'])).toEqual({ kind: 'folder', path: '/mnt/media' })
  })

  it('with nothing stored, opens inside the only root, else on the list of roots', () => {
    expect(startLocation('', ['/mnt'])).toEqual({ kind: 'folder', path: '/mnt' })
    expect(startLocation('', ['/mnt', '/data'])).toEqual({ kind: 'roots' })
    expect(topLocation([])).toEqual({ kind: 'roots' })
  })
})

describe('folder sheet: where ".." leads', () => {
  it('goes to the parent folder', () => {
    expect(upLocation('/mnt/media/series', ['/mnt'])).toEqual({ kind: 'folder', path: '/mnt/media' })
  })

  it('has no ".." at the only root', () => {
    expect(upLocation('/mnt', ['/mnt'])).toBeNull()
  })

  it('goes from one of several roots back to the list of roots', () => {
    expect(upLocation('/mnt', ['/mnt', '/data'])).toEqual({ kind: 'roots' })
  })

  it('leaves a folder above the roots through its parent, down to the filesystem root', () => {
    expect(upLocation('/opt/x', ['/mnt'])).toEqual({ kind: 'folder', path: '/opt' })
    expect(upLocation('/', ['/mnt'])).toBeNull()
    expect(upLocation('/', ['/mnt', '/data'])).toEqual({ kind: 'roots' })
  })

  describe('the breadcrumb', () => {
    it('starts at the root the folder is in, never above it', () => {
      expect(folderCrumbs('/mnt/media/series', ['/mnt', '/home/user'])).toEqual([
        { label: '/mnt', path: '/mnt' },
        { label: 'media', path: '/mnt/media' },
        { label: 'series', path: '/mnt/media/series' },
      ])
      expect(folderCrumbs('/home/user', ['/mnt', '/home/user'])).toEqual([{ label: '/home/user', path: '/home/user' }])
    })

    it('uses the deepest root and is not fooled by a name that only starts like one', () => {
      expect(folderCrumbs('/mnt/media/a', ['/mnt', '/mnt/media']).map((c) => c.label)).toEqual(['/mnt/media', 'a'])
      expect(folderCrumbs('/mntx/a', ['/mnt']).map((c) => c.path)).toEqual(['/', '/mntx', '/mntx/a'])
    })
  })
})
