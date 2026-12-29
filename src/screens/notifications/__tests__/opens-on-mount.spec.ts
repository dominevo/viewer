/**
 * @vitest-environment jsdom
 *
 * "Opens on" (planning#1715) through the real sections, the real drafts and the real save; only the wire
 * is faked. A hub that predates the field strips it and answers success: the person is told, the editor
 * stays open, and a rule that was just created is edited from then on, never created twice.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, type RenderResult } from '@testing-library/react'
import React, { useEffect } from 'react'

import { NcOpensOnNotKeptError } from '../../../data/nc-errors.js'
import { deviceSearchHub } from '../../../testing/device-search-hub.js'
import { mountScreen } from '../../../testing/mount.js'
import { instanceRows } from '../../../testing/nc-target-rows.js'
import { routerCalls } from '../../../testing/native-stubs/expo-router.js'
import { resetRuleDrafts } from '../../../testing/rule-draft-harness.js'
import { TimelapseEditorScreen } from '../rule-editor/TimelapseEditorScreen.js'
import { AdvancedSection } from '../rule-editor/sections/AdvancedSection.js'
import { useRuleDraft, type UseRuleDraft } from '../rule-editor/use-rule-draft.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
/** A new timelapse opens already filled in: what is tested is what its Save does, not the pickers. */
vi.mock('../../../components/notifications/timelapse-form.js', async (original) => {
  const real = await original<typeof import('../../../components/notifications/timelapse-form.js')>()
  const filled = {
    name: 'Yard', deviceIds: [101], targetIds: ['phone'],
    schedule: { windows: [{ days: [1], startMinute: 0, endMinute: 60 }] },
  }
  return { ...real, emptyTimelapseForm: () => ({ ...real.emptyTimelapseForm(), ...filled }) }
})
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: (): void => undefined }))

type Fields = Readonly<Record<string, unknown>>

function record(value: unknown): Fields {
  return value !== null && typeof value === 'object' ? { ...value } : {}
}

const STAMP = { createdBy: 'me', createdAt: 1, updatedAt: 2, readOnly: false }
const RULE: Fields = {
  ...STAMP, id: 'rule-1', name: 'Front door', enabled: true, delivery: 'immediate', conditions: {},
  targets: [{ targetId: 'phone' }], media: {}, priority: 3,
}
const WINDOW = { windows: [{ days: [1], startMinute: 0, endMinute: 60 }] }
const TIMELAPSE: Fields = {
  ...STAMP, id: 'tl1', name: 'Yard', enabled: true, deviceIds: [101], schedule: WINDOW, cadenceSec: 15,
  framerate: 10, previewMode: 'image', targets: [{ targetId: 'phone' }], priority: 3,
}

interface Hub {
  readonly rule?: Fields
  readonly timelapse?: Fields
  /** A hub that predates the field. */
  readonly old?: boolean
  readonly sent: Fields[]
}

function hub(h: Hub): Fields {
  const answer = (base: Fields, input: Fields): { rule: Fields } => {
    const merged: Fields = { ...base, ...record(input['patch'] ?? input['rule']) }
    const gone = [...(Array.isArray(input['clear']) ? input['clear'] : []), ...(h.old === true ? ['opensOn'] : [])]
    return { rule: Object.fromEntries(Object.entries(merged).filter(([key]) => !gone.includes(key))) }
  }
  return {
    'auth.me': () => ({ id: 'u1', username: 'operator', isAdmin: true }),
    'integrationInstances.listInstances': () =>
      instanceRows([{ id: 'phone', name: 'Phone', kind: 'app', enabled: true, config: {} }]),
    ...deviceSearchHub([{ id: 101, name: 'Gate', type: 'camera', location: 'Yard', caps: ['camera-streams'] }]),
    'addons.custom': (raw?: unknown): unknown => {
      const { action, input } = record(raw)
      if (action === 'nc.listRules') return { rules: [h.rule ?? RULE] }
      if (action === 'nc.getConditionCatalog') return { catalog: [] }
      if (action === 'nc.getRuleAi') return { sections: [] }
      if (action === 'nc.listTimelapseRules') return { rules: h.timelapse ? [h.timelapse] : [] }
      if (action === 'nc.updateRule' || action === 'nc.upsertTimelapseRule') {
        h.sent.push(record(input))
        return answer(action === 'nc.updateRule' ? (h.rule ?? RULE) : (h.timelapse ?? TIMELAPSE), record(input))
      }
      throw new Error(`NOT_FOUND: ${String(action)}`)
    },
  }
}

let latest: UseRuleDraft | null = null

function Advanced(): React.ReactElement | null {
  const editor = useRuleDraft({ id: 'rule-1' })
  useEffect(() => {
    latest = editor
  })
  if (editor.status !== 'ready' || !editor.draft || !editor.kind) return null
  return React.createElement(AdvancedSection, {
    draft: editor.draft, patch: editor.patch, kind: editor.kind, catalog: [], rule: editor.rule,
  })
}

async function press(el: Element): Promise<void> {
  await act(async () => {
    fireEvent.click(el)
  })
}

const optionOf = (screen: RenderResult, name: RegExp): HTMLElement => screen.getByRole('radio', { name })

/** The menu shows once the row it hangs on has been measured. */
async function openList(screen: RenderResult): Promise<void> {
  await press(screen.getByText('Opens on'))
  await screen.findAllByRole('radio')
}

async function choose(screen: RenderResult, name: RegExp): Promise<void> {
  await openList(screen)
  await press(optionOf(screen, name))
}

afterEach(() => {
  cleanup()
  resetRuleDrafts()
  latest = null
})

describe('the row in Advanced', () => {
  const open = async (h: Hub): Promise<RenderResult> => {
    const screen = mountScreen(React.createElement(Advanced), { hub: hub(h) })
    await screen.findByText('Opens on')
    await vi.waitFor(() => expect(latest?.saveBlock).toBeUndefined())
    return screen
  }

  it('lists four choices; one that cannot be shown is disabled and says why', async () => {
    const screen = await open({ sent: [] })
    screen.getByText('Opened notification')
    await openList(screen)
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    expect(optionOf(screen, /^First attachment/).getAttribute('aria-checked')).toBe('true')
    expect(optionOf(screen, /^Live/).getAttribute('aria-disabled')).not.toBe('true')
    const clip = optionOf(screen, /^Clip or GIF/)
    expect(clip.textContent).toContain('sends neither a clip nor a GIF')
    expect(optionOf(screen, /^Debug tools/).textContent).toContain('No destination of this rule has debug tools on.')
    await press(clip)
    expect(latest?.draft?.form.opensOn).toBeUndefined()
  })

  it('offers the debug tools when a destination has them on', async () => {
    const screen = await open({ sent: [], rule: { ...RULE, targetOverrides: { phone: { debugTools: true } } } })
    await choose(screen, /^Debug tools/)
    expect(latest?.draft?.form.opensOn).toBe('debug')
  })

  it('saves the choice, then removes it through `clear`', async () => {
    const sent: Fields[] = []
    const screen = await open({ sent })
    await choose(screen, /^Live/)
    await act(async () => latest?.save())
    expect(sent[0]).toMatchObject({ patch: { opensOn: 'live' } })
    cleanup()
    resetRuleDrafts()

    const again = await open({ sent, rule: { ...RULE, opensOn: 'live' } })
    await choose(again, /^First attachment/)
    await act(async () => latest?.save())
    expect(sent[1]).toMatchObject({ clear: ['opensOn'] })
    expect(record(sent[1]?.['patch'])).not.toHaveProperty('opensOn')
  })

  it('a saved choice that stopped being possible stays, with a warning', async () => {
    const screen = await open({ sent: [], rule: { ...RULE, opensOn: 'clip' } })
    screen.getByText('Clip or GIF')
    screen.getByText(/Until that changes it opens on the first attachment/)
    expect(latest?.draft?.form.opensOn).toBe('clip')
  })

  it('a hub that does not know the field: said, and the draft stays', async () => {
    const screen = await open({ sent: [], old: true })
    await choose(screen, /^Live/)
    await act(async () => {
      await expect(latest?.save()).rejects.toBeInstanceOf(NcOpensOnNotKeptError)
    })
    await vi.waitFor(() => expect(latest?.error).toMatch(/saved without it/))
    expect(latest?.draft?.form.opensOn).toBe('live')
  })
})

describe('the row on a timelapse', () => {
  it('offers live and the video, never the debug tools, and saves the choice alone', async () => {
    const h: Hub = { sent: [], timelapse: TIMELAPSE }
    const screen = mountScreen(React.createElement(TimelapseEditorScreen, { id: 'tl1' }), { hub: hub(h) })
    await screen.findByText('Opens on')
    await openList(screen)
    expect(optionOf(screen, /^Debug tools/).textContent).toContain('no boxes to review')
    await press(optionOf(screen, /^Clip or GIF/))
    await press(screen.getByText('Save changes'))
    await vi.waitFor(() => expect(h.sent).toHaveLength(1))
    expect(h.sent[0]).toMatchObject({ ruleId: 'tl1', patch: { opensOn: 'clip' } })
    expect(Object.keys(record(h.sent[0]?.['patch']))).toEqual(['opensOn'])
  })

  it('an old hub: told, the editor stays open, and choosing the first attachment closes it', async () => {
    const h: Hub = { sent: [], timelapse: TIMELAPSE, old: true }
    const screen = mountScreen(React.createElement(TimelapseEditorScreen, { id: 'tl1' }), { hub: hub(h) })
    await screen.findByText('Opens on')
    const left = routerCalls().length
    await choose(screen, /^Live/)
    await press(screen.getByText('Save changes'))
    await screen.findByText(/saved without it/)
    expect(routerCalls().length).toBe(left)
    await choose(screen, /^First attachment/)
    await press(screen.getByText('Save changes'))
    await vi.waitFor(() => expect(routerCalls().length).toBeGreaterThan(left))
    expect(h.sent).toHaveLength(1)
  })
  it('an old hub and a NEW timelapse: the next Save edits the rule it stored, never a second one', async () => {
    const h: Hub = { sent: [], old: true }
    const screen = mountScreen(React.createElement(TimelapseEditorScreen, { id: 'new' }), { hub: hub(h) })
    await screen.findByText('Opens on')
    await choose(screen, /^Live/)
    await press(screen.getByText('Create rule'))
    await screen.findByText(/saved without it/)
    await press(screen.getByText('Save changes'))
    await vi.waitFor(() => expect(h.sent).toHaveLength(2))
    expect(h.sent[0]).toHaveProperty('rule')
    expect(h.sent[1]).toMatchObject({ ruleId: 'tl1', patch: { opensOn: 'live' } })
  })
})
