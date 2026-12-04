import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { controlsReadyAnswer, muteInjectScript } from '../mute-inject.js'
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

  it.each([true, false])('the answer carries the CURRENT mute (muted=%s), native and web', (muted) => {
    const answer = controlsReadyAnswer(muted)
    expect(answer.script).toBe(muteInjectScript(muted))
    expect(answer.script).toContain(`setMuted(${muted})`)
    expect(answer.command).toEqual({ kind: 'setMuted', value: muted })
  })

  it('both hosts route controlsReady through that answer with their live mute ref', () => {
    // The viewer cannot mount components; the value logic is the function above,
    // this pins that each host feeds it its CURRENT ref and nothing else.
    expect(read('live/LiveViewWebView.tsx')).toContain('controlsReadyAnswer(mutedRef.current)')
    expect(read('live/LiveViewWebView.tsx')).toContain('controlsReadyAnswer(mutedRef.current).script')
    expect(read('live/LiveView.web.tsx')).toContain('controlsReadyAnswer(mutedRef.current).command')
  })
})
