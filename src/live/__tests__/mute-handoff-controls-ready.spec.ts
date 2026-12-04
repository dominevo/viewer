import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { muteInjectScript } from '../mute-inject.js'
import { parseRecordingHostMessage } from '../../recording/recording-messages.js'

/**
 * planning#937 — the host's mute is injected into `window.__dominevoEmbed`,
 * which does not exist until the page mounts: an unmute that lands earlier is a
 * silent no-op and the embed's enforcer re-mutes the video. The embed announces
 * `controlsReady`; the host answers with the CURRENT mute.
 */
const read = (rel: string): string => readFileSync(join(process.cwd(), 'src', rel), 'utf8')

describe('mute handoff on controlsReady', () => {
  it('the announcement parses', () => {
    expect(parseRecordingHostMessage(JSON.stringify({ type: 'controlsReady' }))).toEqual({
      type: 'controlsReady',
    })
  })

  it('the script is guarded (a no-op before the surface exists) and carries the value', () => {
    expect(muteInjectScript(false)).toContain(
      'window.__dominevoEmbed&&window.__dominevoEmbed.setMuted&&window.__dominevoEmbed.setMuted(false)',
    )
    expect(muteInjectScript(true)).toContain('setMuted(true)')
  })

  it('the native host answers controlsReady with the current mute and logs it with the device', () => {
    const src = read('live/LiveViewWebView.tsx')
    expect(src).toContain("rec.type === 'controlsReady'")
    expect(src).toContain('muteInjectScript(current)')
    expect(src).toContain("'mute sent to embed (controls ready)'")
  })

  it('the web host answers it too', () => {
    const src = read('live/LiveView.web.tsx')
    expect(src).toContain("rec.type === 'controlsReady'")
    expect(src).toContain("{ kind: 'setMuted', value: mutedRef.current }")
  })
})
