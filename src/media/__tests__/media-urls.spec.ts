import { describe, expect, it } from 'vitest'
import { absoluteMediaPath } from '../../data/event-media-url.js'
import { buildMediaUrls, videoPlaybackSupported } from '../media-urls.js'

const HUB = 'https://hub.example:4443'

describe('useMediaUrls (buildMediaUrls)', () => {
  it('same-origin web: thumb-auth withholds the bearer, so no header is sent', () => {
    const urls = buildMediaUrls({ serverUrl: HUB, bearer: null }, absoluteMediaPath)
    expect(urls.headers).toBeUndefined()
    expect(urls.resolve('/media/p/1.jpg')).toBe(`${HUB}/media/p/1.jpg`)
  })

  it('native: the bearer becomes the Authorization header', () => {
    expect(buildMediaUrls({ serverUrl: HUB, bearer: 'tok' }, absoluteMediaPath).headers).toEqual({ Authorization: 'Bearer tok' })
  })

  it('never invents a credential: a null path or a missing hub resolves to null', () => {
    const urls = buildMediaUrls({ serverUrl: null, bearer: null }, absoluteMediaPath)
    expect(urls.resolve(null)).toBeNull()
    expect(urls.resolve('/x')).toBeNull()
  })
})

describe('videoPlaybackSupported', () => {
  it('native always plays', () => {
    expect(videoPlaybackSupported({ platform: 'ios', serverUrl: HUB, pageOrigin: null })).toBe(true)
  })
  it('same-origin web plays (the session cookie authenticates the video)', () => {
    expect(videoPlaybackSupported({ platform: 'web', serverUrl: HUB, pageOrigin: HUB })).toBe(true)
  })
  it('cross-origin web cannot authenticate a <video>, so it is refused explicitly', () => {
    expect(videoPlaybackSupported({ platform: 'web', serverUrl: HUB, pageOrigin: 'https://other.example' })).toBe(false)
  })
})
