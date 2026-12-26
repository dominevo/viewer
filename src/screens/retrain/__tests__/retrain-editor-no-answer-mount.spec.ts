/**
 * @vitest-environment jsdom
 *
 * The retrain editor's two commands with no answer: Save and "All subjects boxed" say what is known, and only a
 * failure of another kind invites another try. And a pick in its `⋯` menu (planning#1632).
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { RetrainEditorScreen } from '../editor/RetrainEditorScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../../data/use-me.js', async (original) => ({
  ...(await original<typeof import('../../../data/use-me.js')>()),
  useHasFeature: () => true,
}))
// Nothing is measured in jsdom: plain header buttons, one of which stands as the menu's anchor.
vi.mock('../../../components/ScreenHeader.js', async () => {
  const { createElement } = await import('react')
  interface Action {
    readonly id: string
    readonly disabled?: boolean
    readonly onPress: () => void
    readonly anchorRef?: { current: unknown }
  }
  return {
    ScreenHeader: ({ actions }: { readonly actions: readonly Action[] }) =>
      createElement('div', null, actions.map((action) => {
        if (action.anchorRef !== undefined) {
          action.anchorRef.current = { measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) => done(0, 0, 10, 10) }
        }
        return createElement('button', { key: action.id, 'data-testid': `header-${action.id}`, disabled: action.disabled, onClick: action.onPress })
      })),
  }
})

const FRAME = {
  frameId: 'f1', deviceId: 101, origin: 'recording', sourceKind: 'recording', sizeBytes: 1, width: 640, height: 360,
  copiedAt: 1, complete: false, revision: 3,
  pipelineBoxes: [{ bbox: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, macroClass: 'person', confidence: 0.9 }],
}

function mount(error: Error): void {
  const fail = (): never => {
    throw error
  }
  mountScreen(React.createElement(RetrainEditorScreen, { frameId: 'f1', deviceId: 101, collectionId: null }), {
    hub: {
      'pipelineAnalytics.listRetrainCorpusPage': { frames: [FRAME], total: 1, page: 0, pageSize: 50 },
      'pipelineAnalytics.listRetrainAnnotations': [],
      'pipelineAnalytics.saveRetrainAnnotations': fail,
      'pipelineAnalytics.setRetrainFrameComplete': fail,
    },
  })
}

beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

const UNKNOWN = 'Connection lost: it is not known whether the command was carried out. Check before trying again.'
const NOT_SENT = 'Not connected: the command was not sent.'

describe('the `⋯` menu of the retrain editor', () => {
  it('a switch turns and keeps the menu up; the action closes it and accepts the drafts', async () => {
    mount(new Error('unused'))
    const save = await screen.findByTestId('header-save')
    fireEvent.click(await screen.findByTestId('header-more'))
    const removed = (): HTMLElement => screen.getByRole('checkbox', { name: 'Show removed' })
    await vi.waitFor(() => expect(screen.getByRole('menuitem', { name: 'Accept all drafts' }).getAttribute('aria-disabled')).not.toBe('true'))
    expect(removed().getAttribute('aria-checked')).toBe('true')
    fireEvent.click(removed())
    expect(removed().getAttribute('aria-checked')).toBe('false')
    expect(save.hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Accept all drafts' }))
    await vi.waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Show removed' })).toBeNull())
    expect(save.hasAttribute('disabled')).toBe(false)
  })
})

describe('the retrain editor', () => {
  it.each([
    [new CommandOutcomeUnknownError(), UNKNOWN],
    [new HubNotConnectedError(), NOT_SENT],
    [new Error('boom'), 'Could not save. Your edits are still here; try again.'],
  ])('says what is known of a save (%s)', async (error, words) => {
    mount(error)
    await vi.waitFor(() => expect(screen.getByText(/Frame 1/)).toBeTruthy(), { timeout: 100 }).catch(() => undefined)
    fireEvent.click(await screen.findByTestId('header-more'))
    fireEvent.click(await screen.findByText('Accept all drafts'))
    await vi.waitFor(() => expect(screen.getByTestId('header-save').hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByTestId('header-save'))
    expect((await screen.findByTestId('retrain-save-failed')).textContent).toBe(words)
  })

  it.each([
    [new CommandOutcomeUnknownError(), UNKNOWN],
    [new HubNotConnectedError(), NOT_SENT],
    [new Error('boom'), 'Could not mark the frame. Try again.'],
  ])('says what is known of "All subjects boxed" (%s)', async (error, words) => {
    mount(error)
    await screen.findByTestId('retrain-toolbar')
    await vi.waitFor(() => {
      fireEvent.click(screen.getByTestId('header-more'))
      expect(screen.getByText('Accept all drafts').closest('[aria-disabled="true"]')).toBeNull()
    })
    fireEvent.click(screen.getByText('All subjects boxed'))
    expect(await screen.findByText(words)).toBeTruthy()
  })
})
