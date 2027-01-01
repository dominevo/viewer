/** planning#1794 — who draws, who is seen and who is heard while the host and the page hand the picture over. */
import { describe, expect, it } from 'vitest'
import { handoff, handoffView, type HandoffEvent, type HandoffPhase } from '../picture-handoff'

const PHASES: readonly HandoffPhase[] = ['host', 'to-page', 'page', 'to-host']
const needs: HandoffEvent = { kind: 'needs-page', needs: true }
const free: HandoffEvent = { kind: 'needs-page', needs: false }
const pageShows: HandoffEvent = { kind: 'page-shows' }
const hostShows: HandoffEvent = { kind: 'host-shows' }

describe('the handoff of the picture', () => {
  it.each([
    ['host', needs, 'to-page'],
    ['host', free, 'host'],
    ['host', pageShows, 'host'],
    ['host', hostShows, 'host'],
    ['to-page', needs, 'to-page'],
    ['to-page', free, 'host'],
    ['to-page', pageShows, 'page'],
    ['to-page', hostShows, 'to-page'],
    ['page', needs, 'page'],
    ['page', free, 'to-host'],
    ['page', pageShows, 'page'],
    ['page', hostShows, 'page'],
    ['to-host', needs, 'page'],
    ['to-host', free, 'to-host'],
    ['to-host', pageShows, 'to-host'],
    ['to-host', hostShows, 'host'],
  ] as const)('%s on %j is %s', (from, event, to) => {
    expect(handoff(from, event)).toBe(to)
  })

  it('never has both heard', () => {
    for (const phase of PHASES) {
      const { isPageHeard, isHostHeard } = handoffView(phase)
      expect(isPageHeard && isHostHeard).toBe(false)
    }
  })

  it('lets the host show through only while its picture is the one there', () => {
    expect(PHASES.filter((phase) => handoffView(phase).isTransparent)).toEqual(['host', 'to-page'])
  })

  it('keeps the page player while either of the two waits for the other', () => {
    expect(PHASES.filter((phase) => handoffView(phase).hasPagePlayer)).toEqual(['to-page', 'page', 'to-host'])
  })
})
