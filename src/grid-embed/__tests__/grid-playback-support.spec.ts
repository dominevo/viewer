import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GRID_PLAYBACK_COMMANDS, pageSupportsPlayback } from '../embed-messages.js'
import { GRID_PLAYBACK_COMMANDS as PAGE_COMMANDS } from '../../../embed/src/embed/grid-playback-commands.js'

const ROOT = process.cwd()

describe('the timeline clock follows what the page declares (planning#1199)', () => {
  it('is drawn only for a page that names every verb', () => {
    expect(pageSupportsPlayback(['setDevices', 'setSpans', ...GRID_PLAYBACK_COMMANDS])).toBe(true)
    expect(pageSupportsPlayback(['setDevices', 'setSpans'])).toBe(false)
    expect(pageSupportsPlayback(GRID_PLAYBACK_COMMANDS.slice(1))).toBe(false)
    expect(pageSupportsPlayback(undefined)).toBe(false)
  })

  it('the page and the host agree on the verbs', () => {
    expect([...PAGE_COMMANDS].sort()).toEqual([...GRID_PLAYBACK_COMMANDS].sort())
  })

  it('the page names them in its ready report and answers each one', () => {
    const page = readFileSync(join(ROOT, 'embed', 'src', 'pages', 'EmbedGridPage.tsx'), 'utf8')
    expect(page).toMatch(/\.\.\.GRID_PLAYBACK_COMMANDS/)
    for (const verb of GRID_PLAYBACK_COMMANDS) expect(page, verb).toContain(`case '${verb}':`)
  })

  it('both hosts report it and the screen hides the clock without it', () => {
    for (const f of ['GridLiveEmbed.tsx', 'GridLiveEmbed.web.tsx'])
      expect(readFileSync(join(ROOT, 'src', 'grid-embed', f), 'utf8'), f).toContain('pageSupportsPlayback(msg.commands)')
    const screen = readFileSync(join(ROOT, 'src', 'screens', 'GridViewScreen.tsx'), 'utf8')
    expect(screen).toContain('showTimeline && pagePlayback ? timelineOn : undefined')
  })
})
