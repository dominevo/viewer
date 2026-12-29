import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { clearElectedOrigins, recordElectedOrigin } from '../../connection/trusted-origins.js'
import { hubImageSource, hubRequestHeaders } from '../hub-image-source.js'

const HUB = 'https://hub.test:8443'
const URL_ = `${HUB}/addon/provider-x/clip-thumb/3628/c325d136`
const FOREIGN = 'https://elsewhere.test/clip-thumb/3628/c325d136'
const BEARER = { Authorization: 'Bearer tok' }

afterEach(() => clearElectedOrigins())

describe('hubImageSource', () => {
  it('attaches the session credential to a hub URL', () => {
    // Without it the hub answers 401 and expo-image reports a bare onError —
    // a black tile with nothing to read (2026-09-21).
    expect(hubImageSource(URL_, 'tok', HUB)).toEqual({ uri: URL_, headers: BEARER })
  })

  it('a foreign absolute address is drawn WITHOUT the credential, whoever named it', () => {
    expect(hubImageSource(FOREIGN, 'tok', HUB)).toEqual({ uri: FOREIGN })
    expect(hubImageSource('https://hub.test:9999/x.jpg', 'tok', HUB)).toEqual({ uri: 'https://hub.test:9999/x.jpg' })
  })

  it('an address elected for the connected hub keeps it; with no hub nothing does', () => {
    recordElectedOrigin(HUB, 'https://elsewhere.test')
    expect(hubImageSource(FOREIGN, 'tok', HUB)).toEqual({ uri: FOREIGN, headers: BEARER })
    expect(hubImageSource(URL_, 'tok', null)).toEqual({ uri: URL_ })
  })

  it('never attaches one to a data: URI or a local file — nothing is being asked of a server', () => {
    expect(hubImageSource('data:image/jpeg;base64,AAAA', 'tok', HUB)).toEqual({ uri: 'data:image/jpeg;base64,AAAA' })
    expect(hubImageSource('file:///cache/still.jpg', 'tok', HUB)).toEqual({ uri: 'file:///cache/still.jpg' })
  })

  it('omits the header rather than sending an empty one when there is no token', () => {
    expect(hubImageSource(URL_, null, HUB)).toEqual({ uri: URL_ })
    expect(hubImageSource(URL_, '', HUB)).toEqual({ uri: URL_ })
  })
})

describe('hubRequestHeaders — the header a notifier icon and a clip are fetched with', () => {
  it('the hub address gets the Bearer, a foreign absolute address gets none', () => {
    expect(hubRequestHeaders(`${HUB}/addon/notifiers/icons/kind-a`, 'tok', HUB)).toEqual(BEARER)
    expect(hubRequestHeaders('https://elsewhere.test/icon.png', 'tok', HUB)).toBeUndefined()
    expect(hubRequestHeaders(`${HUB}/addon/x/clips/1.mp4`, 'tok', HUB)).toEqual(BEARER)
    expect(hubRequestHeaders('https://elsewhere.test/clips/1.mp4', 'tok', HUB)).toBeUndefined()
  })

  it('no address, no token, no hub: none', () => {
    expect(hubRequestHeaders(null, 'tok', HUB)).toBeUndefined()
    expect(hubRequestHeaders(URL_, null, HUB)).toBeUndefined()
    expect(hubRequestHeaders(URL_, 'tok', null)).toBeUndefined()
  })
})

/**
 * Each surface that draws an address a hub answer may have named builds its
 * header through the one resolver, with the hub it is connected to, and writes
 * no credential of its own.
 */
describe('the surfaces ask the resolver', () => {
  const SRC = join(process.cwd(), 'src')
  const read = (...parts: string[]): string =>
    readFileSync(join(SRC, ...parts), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')

  it.each([
    ['NotifierIcon', ['components', 'notifications', 'NotifierIcon.tsx'], 'hubRequestHeaders(uri, token, serverUrl)'],
    ['ClipStageView', ['components', 'camera', 'clips', 'ClipStageView.tsx'], 'hubRequestHeaders(url, token, serverUrl)'],
    ['RetrainFrameThumb', ['screens', 'retrain', 'RetrainFrameThumb.tsx'], 'hubImageSource(absoluteUrl(serverUrl, thumbUrl), token, serverUrl)'],
    ['RetrainEditorScreen', ['screens', 'retrain', 'editor', 'RetrainEditorScreen.tsx'], 'hubImageSource(absoluteUrl(serverUrl, frame.imageUrl), token, serverUrl)'],
  ])('%s', (_name, path, call) => {
    const src = read(...path)
    expect(src).toContain(call)
    expect(src).not.toContain('Bearer ')
  })

  it('EventThumb passes the hub to every image it draws', () => {
    const src = read('timeline', 'use-still-picture.tsx') + read('components', 'camera', 'theater', 'EventThumb.tsx')
    const calls = src.match(/hubImageSource\([^)]*\)/g) ?? []
    expect(calls).toHaveLength(3)
    for (const call of calls) expect(call, call).toMatch(/, token, serverUrl\)$/)
  })
})
