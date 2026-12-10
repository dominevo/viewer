import { describe, expect, it } from 'vitest'

import { canChoose, folderCrumbs, isWithinRoot, startLocation, topLocation, typedLocation, upLocation } from '../folder-sheet-model.js'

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

    it('from the filesystem top the trail is the plain one', () => {
      expect(folderCrumbs('/data/series', ['/']).map((c) => c.label)).toEqual(['/', 'data', 'series'])
    })

    it('reads a Windows root with its own separator, and offers nothing above it', () => {
      expect(folderCrumbs('D:\\media\\series', ['D:\\media']).map((c) => c.label)).toEqual(['D:\\media', 'series'])
      expect(folderCrumbs('C:\\media\\series', ['C:\\']).map((c) => c.label)).toEqual(['C:\\', 'media', 'series'])
      expect(upLocation('D:\\media', ['D:\\media'])).toBeNull()
      expect(upLocation('D:\\media\\series', ['D:\\media'])).toEqual({ kind: 'folder', path: 'D:\\media' })
      expect(isWithinRoot('D:\\mediax', 'D:\\media')).toBe(false)
    })

    it('a root the node lists under its real path is the top once the source reports that path', () => {
      // The source hands the sheet the resolved root (`/media` is a link to `/srv/media`).
      expect(folderCrumbs('/srv/media/a', ['/srv/media']).map((c) => c.label)).toEqual(['/srv/media', 'a'])
      expect(upLocation('/srv/media', ['/srv/media'])).toBeNull()
    })
  })
})

describe('folder sheet: a typed path', () => {
  it('leads to the path as written, and nowhere while nothing is typed', () => {
    expect(typedLocation('  /mnt/media ')).toEqual({ kind: 'folder', path: '/mnt/media' })
    expect(typedLocation('D:\\')).toEqual({ kind: 'folder', path: 'D:\\' })
    expect(typedLocation('   ')).toBeNull()
  })

  it('another drive has nothing above it and its own trail', () => {
    expect(upLocation('D:\\', ['C:\\'])).toBeNull()
    expect(upLocation('D:\\films', ['C:\\'])).toEqual({ kind: 'folder', path: 'D:\\' })
    expect(folderCrumbs('D:\\films', ['C:\\']).map((crumb) => crumb.path)).toEqual(['D:\\', 'D:\\films'])
  })
})

describe('folder sheet: when "Choose this folder" is allowed', () => {
  it('picks the listed folder while the field is closed', () => {
    expect(canChoose('/home', null, false)).toBe(true)
  })

  it('refuses at the roots list and while a folder is loading', () => {
    expect(canChoose(null, null, false)).toBe(false)
    expect(canChoose('/home', null, true)).toBe(false)
  })

  it('refuses while the field shows another path (a failed jump left the listing on the previous folder)', () => {
    expect(canChoose('/home', '/no-such-folder', false)).toBe(false)
  })

  it('allows it when the open field names the listed folder', () => {
    expect(canChoose('/home', ' /home ', false)).toBe(true)
  })
})
