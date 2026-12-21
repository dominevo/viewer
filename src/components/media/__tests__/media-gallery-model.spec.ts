import { describe, expect, it } from 'vitest'
import {
  defaultSelectionId,
  formatClock,
  fullscreenItems,
  fullscreenMediaKind,
  galleryActions,
  galleryDetail,
  kindNameKey,
  orderGalleryItems,
  posterOf,
  resolveSelectionId,
  selectionAfterDelete,
  type GalleryActionId,
  type GalleryItem,
  type GalleryKind,
} from '../media-gallery-model.js'

const item = (id: string, kind: GalleryKind, extra: Partial<GalleryItem> = {}): GalleryItem => ({ id, kind, ...extra })
const ids = (list: readonly GalleryItem[]): string[] => list.map((i) => i.id)
const actionIds = (list: ReturnType<typeof galleryActions>): GalleryActionId[] => list.map((a) => a.id)

describe('orderGalleryItems', () => {
  it('sorts live, still, gif, clip, audio, crop whatever the input order', () => {
    const input = [item('c', 'crop'), item('a', 'audio'), item('k', 'clip'), item('g', 'gif'), item('s', 'still'), item('l', 'live')]
    expect(ids(orderGalleryItems(input))).toEqual(['l', 's', 'g', 'k', 'a', 'c'])
  })

  it('keeps the given order inside one kind and does not mutate the input', () => {
    const input = [item('c2', 'clip'), item('s', 'still'), item('c1', 'clip')]
    expect(ids(orderGalleryItems(input))).toEqual(['s', 'c2', 'c1'])
    expect(ids(input)).toEqual(['c2', 's', 'c1'])
  })
})

describe('defaultSelectionId', () => {
  it('is the first still, even when a live view and a clip come before it', () => {
    expect(defaultSelectionId(orderGalleryItems([item('l', 'live'), item('k', 'clip'), item('s', 'still')]))).toBe('s')
  })

  it('never preselects live while a recorded file exists', () => {
    expect(defaultSelectionId(orderGalleryItems([item('l', 'live'), item('k', 'clip')]))).toBe('k')
  })

  it('falls back to live only when it is the only file', () => {
    expect(defaultSelectionId([item('l', 'live')])).toBe('l')
  })

  it('is null for no files', () => {
    expect(defaultSelectionId([])).toBeNull()
  })
})

describe('resolveSelectionId', () => {
  const ordered = orderGalleryItems([item('s', 'still'), item('k', 'clip')])
  it('keeps a pick that still exists', () => {
    expect(resolveSelectionId(ordered, 'k')).toBe('k')
  })
  it('drops a pick that disappeared back to the default', () => {
    expect(resolveSelectionId(ordered, 'gone')).toBe('s')
    expect(resolveSelectionId(ordered, null)).toBe('s')
  })
})

describe('posterOf', () => {
  it('is the first still that is not missing', () => {
    const ordered = orderGalleryItems([item('s1', 'still', { missing: { reason: 'retention' } }), item('s2', 'still'), item('k', 'clip')])
    expect(posterOf(ordered)?.id).toBe('s2')
  })
})

describe('selectionAfterDelete', () => {
  const ordered = orderGalleryItems([item('s', 'still'), item('k', 'clip'), item('a', 'audio')])
  it('moves to the next file', () => {
    expect(selectionAfterDelete(ordered, 's')).toBe('k')
    expect(selectionAfterDelete(ordered, 'k')).toBe('a')
  })
  it('moves to the previous one when the last was deleted', () => {
    expect(selectionAfterDelete(ordered, 'a')).toBe('k')
  })
  it('is null when nothing is left', () => {
    expect(selectionAfterDelete([item('s', 'still')], 's')).toBeNull()
  })
})

describe('galleryActions', () => {
  const ready = { load: 'ready', canDelete: true } as const

  it('a recorded file offers share, save, full screen and a danger delete', () => {
    const actions = galleryActions(item('s', 'still'), ready)
    expect(actionIds(actions)).toEqual(['share', 'save', 'fullscreen', 'delete'])
    expect(actions.map((a) => a.disabled)).toEqual([false, false, false, false])
    expect(actions.find((a) => a.id === 'delete')?.danger).toBe(true)
  })

  it('a missing file: share, save and full screen are disabled and delete is not drawn', () => {
    const actions = galleryActions(item('s', 'still', { missing: { reason: 'retention' } }), ready)
    expect(actionIds(actions)).toEqual(['share', 'save', 'fullscreen'])
    expect(actions.every((a) => a.disabled)).toBe(true)
  })

  it('a live view: share and save are disabled, delete is not drawn', () => {
    const actions = galleryActions(item('l', 'live'), ready)
    expect(actionIds(actions)).toEqual(['share', 'save', 'fullscreen'])
    expect(actions.find((a) => a.id === 'share')?.disabled).toBe(true)
    expect(actions.find((a) => a.id === 'save')?.disabled).toBe(true)
  })

  it('a person who may not delete never sees delete', () => {
    expect(actionIds(galleryActions(item('s', 'still'), { load: 'ready', canDelete: false }))).toEqual(['share', 'save', 'fullscreen'])
  })

  it('while loading: three disabled actions, no delete', () => {
    const actions = galleryActions(null, { load: 'loading', canDelete: true })
    expect(actionIds(actions)).toEqual(['share', 'save', 'fullscreen'])
    expect(actions.every((a) => a.disabled)).toBe(true)
  })

  it('after a failed read: no actions at all', () => {
    expect(galleryActions(item('s', 'still'), { load: 'unknown', canDelete: true })).toEqual([])
  })
})

describe('full screen', () => {
  it('pages through everything but the live view', () => {
    expect(ids(fullscreenItems(orderGalleryItems([item('l', 'live'), item('s', 'still'), item('k', 'clip')])))).toEqual(['s', 'k'])
  })

  it('draws a still as an image, a clip as video, audio as audio', () => {
    expect(fullscreenMediaKind(item('s', 'still', { url: 'u' }))).toBe('image')
    expect(fullscreenMediaKind(item('g', 'gif', { url: 'u' }))).toBe('image')
    expect(fullscreenMediaKind(item('k', 'clip', { url: 'u' }))).toBe('video')
    expect(fullscreenMediaKind(item('a', 'audio', { url: 'u' }))).toBe('audio')
  })

  it('a missing file or one without bytes is unavailable', () => {
    expect(fullscreenMediaKind(item('s', 'still', { url: 'u', missing: { reason: 'retention' } }))).toBe('unavailable')
    expect(fullscreenMediaKind(item('k', 'clip'))).toBe('unavailable')
  })
})

describe('galleryDetail', () => {
  const words = { kindName: 'Clip', missing: 'missing', notRecorded: 'not recorded' }
  it('label, time, size, source', () => {
    expect(galleryDetail(item('k', 'clip', { label: 'Front door', time: '10:02', size: '1.2 MB', source: 'Porch' }), words)).toEqual({
      title: 'Front door',
      parts: ['10:02', '1.2 MB', 'Porch'],
    })
  })
  it('falls back to the kind name and says missing instead of a size', () => {
    expect(galleryDetail(item('k', 'clip', { time: '10:02', size: '1.2 MB', missing: { reason: 'retention' } }), words)).toEqual({
      title: 'Clip',
      parts: ['10:02', 'missing'],
    })
  })
  it('a live view: source and not recorded', () => {
    expect(galleryDetail(item('l', 'live', { source: 'Porch', time: '10:02' }), words).parts).toEqual(['Porch', 'not recorded'])
  })
})

describe('formatClock', () => {
  it('is m:ss, and 0:00 for nonsense', () => {
    expect(formatClock(75)).toBe('1:15')
    expect(formatClock(9.9)).toBe('0:09')
    expect(formatClock(Number.NaN)).toBe('0:00')
    expect(formatClock(-3)).toBe('0:00')
  })
})

describe('kindNameKey', () => {
  it('names a crop by whose it is', () => {
    expect(kindNameKey({ kind: 'crop', cropOf: 'person' })).toBe('v2.kit.gallery.kind.personCrop')
    expect(kindNameKey({ kind: 'crop', cropOf: 'face' })).toBe('v2.kit.gallery.kind.faceCrop')
    expect(kindNameKey({ kind: 'crop' })).toBe('v2.kit.gallery.kind.crop')
    expect(kindNameKey({ kind: 'clip', cropOf: 'face' })).toBe('v2.kit.gallery.kind.clip')
  })
})
