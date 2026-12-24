/** The status rows of the Assistant page, from the engines as the owner reads them (planning#1520). */
import { describe, expect, it } from 'vitest'

import type { AiEngineSnapshot, AiHubEngineStatus } from '../../plugins/kit-ai-engine.js'
import { assistantEngineRows } from '../assistant-engine-rows.js'
import { assistantStateKey } from '../assistant-status-model.js'

const hub = (status: AiHubEngineStatus): AiEngineSnapshot => ({ id: 'hub', place: 'hub', tasks: ['generate', 'translate'], status })

describe('the hub row', () => {
  it('a hub that was not asked says why, and never looks like an answer on its way', () => {
    const excluded = assistantEngineRows([hub({ state: 'not-in-use' })], true).hub
    const off = assistantEngineRows([hub({ state: 'not-in-use' })], false).hub
    expect(excluded).toEqual({ state: 'unavailable', reason: 'excluded-by-choice' })
    expect(off).toEqual({ state: 'unavailable', reason: 'switched-off' })
    expect(assistantStateKey('hub', excluded)).toBe('v2.assistant.state.excludedByChoice')
    expect(assistantStateKey('hub', off)).toBe('v2.assistant.state.switchedOff')
  })

  it('a hub that was asked and has not answered is the loading look, which has no word', () => {
    const waiting = assistantEngineRows([hub({ state: 'unknown' })], true).hub
    expect(waiting).toEqual({ state: 'unknown' })
    expect(assistantStateKey('hub', waiting)).toBeNull()
  })

  it('says what the hub answered, and not-supported for an engine the shell does not have', () => {
    expect(assistantEngineRows([hub({ state: 'unavailable', reason: 'hub-not-configured' })], true).hub).toEqual({ state: 'unavailable', reason: 'hub-not-configured' })
    expect(assistantEngineRows([], true)).toEqual({
      deviceText: { state: 'unavailable', reason: 'not-supported' },
      deviceTranslation: { state: 'unavailable', reason: 'not-supported' },
      hub: { state: 'unavailable', reason: 'not-supported' },
      translationTags: [],
    })
  })
})
