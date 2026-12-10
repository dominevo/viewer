import { describe, expect, it } from 'vitest'

import { startLocation, topLocation, upLocation } from '../folder-sheet-model.js'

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
})
