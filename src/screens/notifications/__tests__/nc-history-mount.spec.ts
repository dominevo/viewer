/**
 * @vitest-environment jsdom
 *
 * The Notification Center's History tab (planning#1071), mounted over the real
 * hooks with only the wire faked.
 *
 * What only a mount can say:
 *  - History is the FIRST segment and the one showing on open;
 *  - a non-admin never sends `allUsers`; an admin sends it only after choosing
 *    "Everyone";
 *  - the next page starts at the last row's `createdAt` + `id`, and a
 *    `truncated` answer resumes at `resumeUntil`;
 *  - a failed read is an error state, never the empty state (D315).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen as dom, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { resetStubConnection } from '../../../testing/connection-stub.js'
import { NotificationCenterScreen } from '../NotificationCenterScreen.js'
import { NC_HISTORY_PAGE_SIZE } from '../../../data/nc-history.js'
import { resetRulesStripKeyForTests } from '../use-rules-strip-key.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: (): void => undefined }))

afterEach(() => {
  cleanup()
  resetStubConnection()
  resetRulesStripKeyForTests()
})

const BASE = 1_800_000_000_000

function row(index: number, over: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  const createdAt = BASE - index * 60_000
  return {
    id: `e-${index}`,
    ruleId: 'r1',
    ruleName: 'Front door',
    delivery: 'immediate',
    targetId: 't1',
    deviceId: 3,
    recordKind: 'track-end',
    recordId: `rec-${index}`,
    status: 'sent',
    attempts: 1,
    createdAt,
    updatedAt: createdAt,
    subject: { className: 'person', zones: [], timestamp: createdAt },
    ...over,
  }
}

function field(input: unknown, key: string): unknown {
  return input !== null && typeof input === 'object' && key in input ? Reflect.get(input, key) : undefined
}

type HistoryAnswer = (input: unknown) => unknown

function hub(isAdmin: boolean, history: HistoryAnswer) {
  return {
    'auth.me': { id: 'u1', username: 'user', isAdmin },
    'deviceManager.listAll': [],
    'integrationInstances.listInstances': [],
    'addons.custom': (input?: unknown): unknown => {
      const action = field(input, 'action')
      if (action === 'nc.listHistory') return history(field(input, 'input'))
      if (action === 'nc.listRules') return { rules: [] }
      if (action === 'nc.listTimelapseRules') return { rules: [] }
      if (action === 'nc.listSummaryRules') return { rules: [], canAuthor: true }
      throw new Error(`NOT_FOUND: ${String(action)}`)
    },
  }
}

function mount(isAdmin: boolean, history: HistoryAnswer) {
  return mountScreen(React.createElement(NotificationCenterScreen, { embedded: true }), { hub: hub(isAdmin, history) })
}

function historyInputs(): readonly unknown[] {
  return hubCalls()
    .filter((c) => field(c.input, 'action') === 'nc.listHistory')
    .map((c) => field(c.input, 'input'))
}

describe('History tab', () => {
  it('is the first segment and the section shown on open', async () => {
    mount(false, () => ({ entries: [row(0, { title: 'Person at the door' })] }))
    expect(await dom.findByText('Person at the door')).toBeTruthy()
    expect(dom.getByTestId('nc-section-history').style.display).not.toBe('none')
    expect(dom.queryByTestId('nc-section-rules')).toBeNull()
    const first = dom.getAllByText('History')[0]
    const second = dom.getAllByText('Rules')[0]
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a non-admin never sends allUsers and is offered no scope control', async () => {
    mount(false, () => ({ entries: [row(0)] }))
    await dom.findByTestId('nc-history-row-e-0')
    expect(dom.queryByText('Everyone')).toBeNull()
    const inputs = historyInputs()
    expect(inputs.length).toBeGreaterThan(0)
    for (const input of inputs) expect(field(input, 'allUsers')).toBeUndefined()
  })

  it('an admin asks for everyone only after choosing Everyone', async () => {
    mount(true, () => ({ entries: [row(0)] }))
    await dom.findByTestId('nc-history-row-e-0')
    for (const input of historyInputs()) expect(field(input, 'allUsers')).toBeUndefined()
    fireEvent.click(await dom.findByText('Everyone'))
    await waitFor(() => expect(historyInputs().some((i) => field(i, 'allUsers') === true)).toBe(true))
  })

  it('pages with the last row cursor, and resumes a truncated answer at resumeUntil', async () => {
    const full = Array.from({ length: NC_HISTORY_PAGE_SIZE }, (_, i) => row(i))
    const last = full[full.length - 1]
    mount(false, (input) => {
      const until = field(input, 'until')
      if (until === undefined) return { entries: full }
      if (until === last.createdAt) return { entries: [row(500)], truncated: true, resumeUntil: BASE - 900_000_000 }
      return { entries: [row(600)] }
    })
    fireEvent.click(await dom.findByTestId('nc-history-more'))
    await dom.findByTestId('nc-history-row-e-500')
    const second = historyInputs()[1]
    expect(field(second, 'until')).toBe(last.createdAt)
    expect(field(second, 'untilId')).toBe(last.id)
    fireEvent.click(await dom.findByTestId('nc-history-more'))
    await dom.findByTestId('nc-history-row-e-600')
    const third = historyInputs()[2]
    expect(field(third, 'until')).toBe(BASE - 900_000_000)
    expect(field(third, 'untilId')).toBeUndefined()
  })

  it('a failed read is an error with a retry, never the empty state', async () => {
    mount(false, () => {
      throw new Error('hub unreachable')
    })
    expect(await dom.findByTestId('nc-history-retry')).toBeTruthy()
    expect(dom.queryByTestId('nc-history-empty')).toBeNull()
  })

  it('refetches when the History section is shown again', async () => {
    mount(false, () => ({ entries: [row(0)] }))
    await dom.findByTestId('nc-history-row-e-0')
    const before = historyInputs().length
    fireEvent.click(dom.getAllByText('Rules')[0])
    fireEvent.click(dom.getAllByText('History')[0])
    await waitFor(() => expect(historyInputs().length).toBeGreaterThan(before))
  })

  it('an empty first page with a resume cursor keeps walking and is never the empty state', async () => {
    mount(false, (input) =>
      field(input, 'until') === undefined
        ? { entries: [], truncated: true, resumeUntil: BASE - 5 }
        : { entries: [row(7)] },
    )
    await dom.findByTestId('nc-history-row-e-7')
    expect(dom.queryByTestId('nc-history-empty')).toBeNull()
    expect(field(historyInputs()[1], 'until')).toBe(BASE - 5)
  })

  it('a row this build cannot decode does not move the cursor off the last wire row', async () => {
    const page = Array.from({ length: NC_HISTORY_PAGE_SIZE }, (_, i) => row(i))
    const broken: Readonly<Record<string, unknown>> = { ...page[NC_HISTORY_PAGE_SIZE - 1], status: 'not-a-status' }
    const wire = [...page.slice(0, NC_HISTORY_PAGE_SIZE - 1), broken]
    mount(false, (input) => (field(input, 'until') === undefined ? { entries: wire } : { entries: [row(900)] }))
    fireEvent.click(await dom.findByTestId('nc-history-more'))
    await dom.findByTestId('nc-history-row-e-900')
    const second = historyInputs()[1]
    expect(field(second, 'until')).toBe(field(broken, 'createdAt'))
    expect(field(second, 'untilId')).toBe(field(broken, 'id'))
  })

  it('an answered empty list says so', async () => {
    mount(false, () => ({ entries: [] }))
    expect(await dom.findByTestId('nc-history-empty')).toBeTruthy()
    expect(dom.queryByTestId('nc-history-retry')).toBeNull()
  })
})
