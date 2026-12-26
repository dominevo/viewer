/**
 * @vitest-environment jsdom
 *
 * The charts of a device, opened from its page against a stand-in hub: who may read them, and what each choice asks for.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { isControlDragActive } from '../../../../components/ui/control-drag-lock.js'
import { DeviceDetailBody } from '../../../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../../../testing/hub-stub.js'
import { deliverLayoutTo } from '../../../../testing/layout-control.js'
import { mountScreen } from '../../../../testing/mount.js'
import { cover } from '../../../fixtures/device-models.js'
import { samplePast } from '../../../fixtures/past-operations.js'
import { ChartCard } from '../ChartCard.js'
import { inOrder, parseSeries } from '../series.js'
import { rawAnswer, rawPoint, rawSeries, sampleHistory, sampleSeries } from '../../../fixtures/past-values.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () => (await import('../../../../testing/connection-stub.js')).connectionStubModule())

interface Asked {
  readonly key: string
  readonly from: number
  readonly to: number
}
const isAsked = (v: unknown): v is Asked => typeof v === 'object' && v !== null && 'key' in v && 'from' in v && 'to' in v
const asked = (): readonly Asked[] => hubCalls().filter((c) => c.path === 'deviceHistory.query').map((c) => c.input).filter(isAsked)
const days = (a: Asked): number => Math.round((a.to - a.from) / 86_400_000)
const history = (input?: unknown): unknown => (isAsked(input) ? sampleHistory(input.key, input.from, input.to) : null)
const card = (key: string): string => `device-chart-${key}|`
const TEMP = 'cap:climate-control.currentTemp'

/** What a hub that keeps the values for administrators answers anyone else. */
const refuse = (): never => {
  throw Object.assign(new Error('forbidden'), { data: { code: 'FORBIDDEN' } })
}

function openPage(hub: HubResponses = {}, admin = true): void {
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: cover.deviceId, deviceName: cover.name }), {
    hub: {
      'auth.me': { id: 'u9', username: 'reader', isAdmin: admin },
      'deviceManager.listAll': [{ id: cover.deviceId, name: cover.name, type: cover.type, online: true, features: [] }],
      'heroLayout.getHeroModel': cover,
      'deviceTransitions.listTransitions': samplePast(Date.now()),
      'deviceHistory.listSeries': sampleSeries(Date.now()),
      'deviceHistory.query': history,
      ...hub,
    },
  })
}
async function openCharts(hub: HubResponses = {}, admin = true): Promise<void> {
  openPage(hub, admin)
  fireEvent.click(await screen.findByTestId('device-page-open-history'))
}

afterEach(cleanup)

describe('who may read the values', () => {
  it('an administrator gets a card for each', async () => {
    await openCharts()
    expect((await screen.findByTestId(`${card(TEMP)}-plot`)).getAttribute('aria-label')).toMatch(/Temperature: \d+.*°C/)
    expect(screen.getAllByTestId(/^device-chart-[^|]*\|$/)).toHaveLength(5)
  })

  it('a person who is not an administrator gets the same cards: the hub decides, for this device', async () => {
    await openCharts({}, false)
    expect(await screen.findByTestId(`${card(TEMP)}-plot`)).toBeTruthy()
    expect(hubCalls().filter((c) => c.path === 'deviceHistory.listSeries').map((c) => c.input)).toEqual([{ deviceId: cover.deviceId }])
  })

  it('a person the hub refuses is told so, starts from the operations, and no value is asked for', async () => {
    await openCharts({ 'deviceHistory.listSeries': refuse }, false)
    expect(await screen.findByTestId('device-operations')).toBeTruthy()
    fireEvent.click(screen.getByText('Charts'))
    expect(screen.getByTestId('device-charts-refused')).toBeTruthy()
    expect(screen.queryByTestId('device-charts-retry')).toBeNull()
    expect(asked()).toEqual([])
  })

  it('who is asking does not have to be known: the hub answers for the session', async () => {
    await openCharts({ 'auth.me': () => { throw new Error('timeout') } })
    expect(await screen.findByTestId(`${card(TEMP)}-plot`)).toBeTruthy()
  })

  it('a list that fails is an error with a retry, an empty one says nothing is recorded', async () => {
    await openCharts({ 'deviceHistory.listSeries': () => { throw new Error('boom') } })
    expect(await screen.findByTestId('device-charts-retry')).toBeTruthy()
    expect(screen.queryByTestId('device-charts-empty')).toBeNull()
    cleanup()
    await openCharts({ 'deviceHistory.listSeries': [] })
    expect(await screen.findByTestId('device-charts-empty')).toBeTruthy()
  })
})

describe('the last day on the page', () => {
  it('draws what the device is about', async () => {
    openPage()
    const day = await screen.findByTestId('device-page-day')
    expect(day.textContent).toContain('Temperature, last 24 hours')
    expect(asked().map((a) => [a.key, days(a)])).toEqual([[TEMP, 1]])
  })

  it('is not there where nothing is recorded, nor for who may not read it', async () => {
    openPage({ 'deviceHistory.listSeries': refuse }, false)
    await screen.findByTestId('device-page')
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
    expect(screen.queryByTestId('device-page-day')).toBeNull()
  })
})

describe('the choices', () => {
  it('another period reads another window and draws nothing of the old one meanwhile', async () => {
    let hold = false
    await openCharts({ 'deviceHistory.query': (input?: unknown) => (hold ? new Promise(() => undefined) : history(input)) })
    await screen.findByTestId(`${card(TEMP)}-plot`)
    hold = true
    fireEvent.click(screen.getByText('7 days'))
    await waitFor(() => expect(asked().some((a) => days(a) === 7)).toBe(true))
    expect(screen.queryByTestId(`${card(TEMP)}-plot`)).toBeNull()
  })

  it('chosen days open a row for each end', async () => {
    await openCharts()
    expect(screen.queryByTestId('device-charts-from')).toBeNull()
    fireEvent.click(await screen.findByText('Choose'))
    fireEvent.click(screen.getByTestId('device-charts-from'))
    expect(await screen.findByTestId('datetime-commit')).toBeTruthy()
  })

  it('comparing reads the period just before and says it', async () => {
    await openCharts()
    await screen.findByTestId(`${card(TEMP)}-plot`)
    const now = asked().find((a) => a.key === TEMP)
    fireEvent.click(screen.getByTestId('device-charts-compare'))
    expect((await screen.findByTestId(`${card(TEMP)}-before`)).textContent).toMatch(/Period before: .*°C on average/)
    expect(asked().some((a) => a.key === TEMP && a.to === now?.from && days(a) === 1)).toBe(true)
  })

  it('only the values chosen are drawn', async () => {
    await openCharts()
    await screen.findByTestId(`${card(TEMP)}-plot`)
    fireEvent.click(screen.getByTestId('device-charts-shown'))
    const sheet = await screen.findByTestId('device-charts-values')
    fireEvent.click(within(sheet).getByText('Temperature'))
    fireEvent.click(within(sheet).getByText(/Done|Apply|OK/))
    await waitFor(() => expect(screen.queryByTestId(card(TEMP))).toBeNull())
    expect(screen.getByTestId('device-charts-shown').textContent).toContain('4 of 5')
  })

  it('a device that records dozens starts from a few', async () => {
    const many = Array.from({ length: 20 }, (_, i) => rawSeries(`cap:numeric-sensor.v${i}`, 'gauge'))
    await openCharts({ 'deviceHistory.listSeries': many })
    await waitFor(() => expect(screen.getByTestId('device-charts-shown').textContent).toContain('6 of 20'))
  })
})

describe('one card', () => {
  it('whose words are kept for administrators is not asked for: it says so, with no retry and not as empty', async () => {
    const key = 'cap:enum-sensor.value'
    await openCharts({ 'deviceHistory.listSeries': [rawSeries(key, 'enum', { wordsWithheld: true }), rawSeries(TEMP, 'gauge')] }, false)
    await screen.findByTestId(`${card(TEMP)}-plot`)
    fireEvent.click(screen.getByTestId('device-charts-compare'))
    await screen.findByTestId(`${card(TEMP)}-before`)
    const said = screen.getByTestId(card(key))
    expect(said.textContent).toContain('Only an administrator can read these values')
    expect(said.textContent).not.toMatch(/Nothing recorded|Could not be read|Period before/)
    expect(screen.queryByTestId(`${card(key)}-retry`)).toBeNull()
    expect(asked().map((q) => q.key)).not.toContain(key)
  })

  it('the hub refuses says it the same way: a refusal is not a fault', async () => {
    await openCharts({ 'deviceHistory.query': (input?: unknown) => (isAsked(input) && input.key === TEMP ? refuse() : history(input)) }, false)
    await waitFor(() => expect(screen.getByTestId(card(TEMP)).textContent).toContain('Only an administrator can read these values'))
    expect(screen.queryByTestId(`${card(TEMP)}-retry`)).toBeNull()
  })

  it('whose read was cut says that only the most recent part is drawn, and only then', async () => {
    const CUT = 'Too many points for this period: only the most recent part is drawn'
    const cut = (input?: unknown): unknown => {
      const whole = history(input)
      return isAsked(input) && input.key === TEMP && typeof whole === 'object' ? { ...whole, truncated: true } : whole
    }
    await openCharts({ 'deviceHistory.query': cut }, false)
    await screen.findByTestId(`${card(TEMP)}-plot`)
    await screen.findByTestId(`${card('cap:humidity-sensor.humidity')}-plot`)
    expect(screen.getByTestId(card(TEMP)).textContent).toContain(CUT)
    expect(screen.getAllByText(CUT)).toHaveLength(1)
  })

  it('draws the states a person is given with no list of values and no ordinals', async () => {
    const key = 'cap:presence.state'
    const answer = (input?: unknown): unknown => (isAsked(input) ? rawAnswer('raw', [rawPoint(input.from + 3_600_000, { state: 'Gym' })]) : null)
    await openCharts({ 'deviceHistory.listSeries': [rawSeries(key, 'enum')], 'deviceHistory.query': answer }, false)
    expect((await screen.findByTestId(`${card(key)}-plot`)).getAttribute('aria-label')).toContain('Gym')
  })

  it('keeps its drawing while the next step of the same window is read', async () => {
    let hold = false
    const [series] = inOrder(parseSeries(sampleSeries(0), 'en', 'Energy') ?? [])
    if (series === undefined) throw new Error('no series')
    let move: (minutes: number) => void = () => undefined
    const Moving = (): React.JSX.Element => {
      const [minutes, setMinutes] = React.useState(0)
      move = setMinutes
      const from = 1_800_000_000_000 + minutes * 60_000
      return React.createElement(ChartCard, { deviceId: 1, series, compare: false, window: { from, to: from + 86_400_000 }, now: from + 86_400_000, tone: 'primary' })
    }
    mountScreen(React.createElement(Moving), { hub: { 'deviceHistory.query': (input?: unknown) => (hold ? new Promise(() => undefined) : history(input)) } })
    await screen.findByTestId(`${card(TEMP)}-plot`)
    hold = true
    act(() => move(5))
    await waitFor(() => expect(asked()).toHaveLength(2))
    expect(screen.getByTestId(`${card(TEMP)}-plot`)).toBeTruthy()
  })

  it('that fails leaves the others, with a retry of its own', async () => {
    await openCharts({ 'deviceHistory.query': (input?: unknown) => { if (isAsked(input) && input.key === TEMP) throw new Error('boom'); return history(input) } })
    expect(await screen.findByTestId(`${card(TEMP)}-retry`)).toBeTruthy()
    expect(screen.getByTestId(`${card('cap:humidity-sensor.humidity')}-plot`)).toBeTruthy()
  })

  it('reads the value under the finger, and lets the page scroll', async () => {
    await openCharts()
    const plot = await screen.findByTestId(`${card(TEMP)}-plot`)
    act(() => deliverLayoutTo(plot, { width: 300, height: 72 }))
    fireEvent.mouseDown(plot, { button: 0, buttons: 1, clientX: 150, clientY: 10 })
    expect(screen.getByTestId(card(TEMP)).textContent).toMatch(/Temperature · .*°C · \d\d:\d\d/)
    expect(isControlDragActive()).toBe(false)
    fireEvent.mouseUp(plot, { button: 0 })
    expect(screen.getByTestId(card(TEMP)).textContent).not.toMatch(/°C · \d\d:\d\d/)
  })
})
