/** What the page says about an opening: once each, durations only, nothing after the picture (planning#1652). */
import { describe, expect, it } from 'vitest'

import { coerceLiveOpenReport, type LiveOpenReport, NOTHING_KNOWN } from '../../../../src/live/live-open-report'
import { createLiveOpenReporter } from '../live-open-reporter'
import type { WatchedPeer, WatchedVideo } from '../live-timing'

function setup(served: string | null = 'high') {
  const posts: LiveOpenReport[] = []
  let now = 0
  const reporter = createLiveOpenReporter({ deviceId: 7, post: (r) => posts.push(r), pageNow: () => now })
  if (served !== null) reporter.servedProfile(served)
  return { posts, reporter, at: (ms: number) => void (now = ms) }
}

function fakePeer(ip = '203.0.113.9') {
  const listeners: Array<() => void> = []
  let ice = 'new'
  let connection = 'new'
  let statsCalls = 0
  const entries = [
    { type: 'transport', id: 'T', selectedCandidatePairId: 'P' },
    { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
    { type: 'local-candidate', id: 'L', candidateType: 'relay', protocol: 'udp', address: ip },
    { type: 'remote-candidate', id: 'R', candidateType: 'host', protocol: 'udp', address: ip },
  ]
  const peer: WatchedPeer = {
    get iceConnectionState() {
      return ice
    },
    get connectionState() {
      return connection
    },
    addEventListener: (_type, listener) => void listeners.push(listener),
    removeEventListener: (_type, listener) => void listeners.splice(listeners.indexOf(listener), 1),
    getStats: () => {
      statsCalls += 1
      return Promise.resolve({ forEach: (cb) => entries.forEach((entry) => cb(entry)) })
    },
  }
  const connect = async (): Promise<void> => {
    ice = 'connected'
    connection = 'connected'
    listeners.forEach((listener) => listener())
    await Promise.resolve()
    await Promise.resolve()
  }
  return { peer, connect, stats: () => statsCalls, listeners }
}

function frameVideo() {
  let present: (() => void) | null = null
  const video: WatchedVideo = {
    videoWidth: 640,
    videoHeight: 360,
    requestVideoFrameCallback: (cb) => {
      present = cb
      return 1
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }
  return { video, present: () => present?.() }
}

describe('createLiveOpenReporter', () => {
  it('reports ready, the connection, its path as types only, and the presented frame', async () => {
    const { posts, reporter, at } = setup()
    const { peer, connect } = fakePeer()
    const { video, present } = frameVideo()
    at(100)
    reporter.ready()
    reporter.video(video)
    reporter.peer(peer)
    at(500)
    await connect()
    at(900)
    present()
    expect(posts).toHaveLength(4)
    expect(posts).toEqual(
      expect.arrayContaining([
        { type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 100 },
        { type: 'liveOpen', step: 'connected', deviceId: 7, pageMs: 500 },
        { type: 'liveOpen', step: 'path', deviceId: 7, pageMs: 500, ice: { local: 'relay', remote: 'host', protocol: 'udp' } },
        { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 900, signal: 'frame', served: 'high' },
      ]),
    )
    expect(JSON.stringify(posts)).not.toContain('203.0.113.9')
    // The host reads back exactly what the page wrote.
    expect(posts.map((post) => coerceLiveOpenReport(JSON.parse(JSON.stringify(post))))).toEqual(posts)
  })

  it('a second connection before the picture is reported again; one after it says its path and nothing else', async () => {
    const { posts, reporter } = setup()
    const first = fakePeer()
    const second = fakePeer()
    const late = fakePeer()
    const { video, present } = frameVideo()
    reporter.video(video)
    reporter.peer(first.peer)
    await first.connect()
    reporter.peer(second.peer)
    await second.connect()
    // `connected` then `completed`: one read of the statistics.
    await second.connect()
    expect(second.stats()).toBe(1)
    expect(posts.filter((p) => p.step === 'connected')).toHaveLength(2)
    present()
    expect(first.listeners).toHaveLength(0)
    expect(second.listeners).toHaveLength(0)
    const before = posts.length
    reporter.peer(late.peer)
    await late.connect()
    expect(late.listeners).toHaveLength(0)
    expect(posts.slice(before)).toMatchObject([{ step: 'path', ice: { local: 'relay', remote: 'host', protocol: 'udp' } }])
  })

  it('a connection replaced after the picture, before its path was read, says none', async () => {
    const { posts, reporter } = setup()
    const { video, present } = frameVideo()
    reporter.video(video)
    present()
    const replaced = fakePeer()
    const last = fakePeer()
    reporter.peer(replaced.peer)
    const reading = replaced.connect()
    reporter.peer(last.peer)
    await reading
    expect(replaced.listeners).toHaveLength(0)
    expect(posts.map((p) => p.step)).toEqual(['drawn'])
    await last.connect()
    expect(posts.map((p) => p.step)).toEqual(['drawn', 'path'])
  })

  it('without a frame callback, `playing` with a size stands in and says so; an unsaid profile is null', () => {
    const { posts, reporter } = setup(null)
    const heard = new Map<string, () => void>()
    let width = 0
    reporter.video({
      get videoWidth() {
        return width
      },
      videoHeight: 1,
      addEventListener: (type, listener) => void heard.set(type, listener),
      removeEventListener: (type) => void heard.delete(type),
    })
    heard.get('playing')?.()
    expect(posts).toEqual([])
    width = 640
    heard.get('resize')?.()
    expect(heard.size).toBe(0)
    expect(posts).toEqual([{ type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 0, signal: 'playing', served: null }])
  })
})

describe('two players for one opening', () => {
  it('forgets the profile the first one was served, and says how the picture came', () => {
    const posts: LiveOpenReport[] = []
    const how = { ...NOTHING_KNOWN, codec: 'h265' as const }
    const reporter = createLiveOpenReporter({ deviceId: 7, post: (r) => posts.push(r), pageNow: () => 5, how: () => how })
    reporter.transport('media', null)
    reporter.servedProfile('high')
    reporter.connected(3)
    reporter.trouble('no-connection')
    reporter.transport('webrtc', 'command')
    const { video, present } = frameVideo()
    reporter.video(video)
    present()
    // After the picture nothing of this is news.
    reporter.transport('webrtc', 'sound')
    reporter.connected(9)
    reporter.trouble('frozen')
    expect(posts.map((post) => coerceLiveOpenReport(post))).toEqual([
      { type: 'liveOpen', step: 'transport', deviceId: 7, pageMs: 5, transport: 'media', fallback: null },
      { type: 'liveOpen', step: 'connected', deviceId: 7, pageMs: 3 },
      { type: 'liveOpen', step: 'trouble', deviceId: 7, pageMs: 5, failure: 'no-connection' },
      { type: 'liveOpen', step: 'transport', deviceId: 7, pageMs: 5, transport: 'webrtc', fallback: 'command' },
      { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 5, signal: 'frame', served: null, how },
    ])
  })
})
