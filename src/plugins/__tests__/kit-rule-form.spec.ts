/**
 * @vitest-environment jsdom
 *
 * `RuleForm` over the real tree: the draft stays in the sheet, a save sends only what changed, what the hub refused lands
 * on its field, and what this app cannot draw or could not read is said and never sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appRulesContractFixture as fixture } from '@dominevo/types/testing'
import { act, cleanup, fireEvent, screen, waitFor, within, type RenderResult } from '@testing-library/react'
import React from 'react'

import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { readAppRuleSources, type AppRuleKind, type AppRuleKnownTarget, type RuleOutcome, type SourceRule } from '../app-rules-model.js'
import { RuleForm, type RuleFormProps } from '../kit-rule-form.js'

const session = vi.hoisted(() => ({ me: { id: 'u-anna' } as { id: string } | undefined }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ data: session.me }) }))

const DIGEST = {
  ...fixture.listSources.sources[0]?.kinds[0],
  canTest: true,
  form: {
    sections: [
      {
        id: 'what',
        title: 'What it includes',
        fields: [
          { type: 'multiselect', key: 'calendars', label: 'Calendars', description: 'None: all of them.', options: [{ value: 'c1', label: 'Family' }, { value: 'c2', label: 'Work' }] },
          { type: 'multiselect', key: 'calendarsExclude', label: 'Left out', options: [{ value: 'c1', label: 'Family' }, { value: 'c2', label: 'Work' }] },
          { type: 'number', key: 'horizonDays', label: 'Days ahead', min: 1, max: 31, step: 1, required: true },
          { type: 'boolean', key: 'deliverEmpty', label: 'Send when empty' },
          { type: 'colour-wheel', key: 'colour', label: 'Colour' },
          { type: 'info', key: 'note', label: 'Good to know', content: 'Read by the hub.' },
        ],
      },
      {
        id: 'when',
        title: 'When and where',
        fields: [
          { type: 'schedule', key: 'schedule', label: 'Send at', mode: 'times', required: true },
          { type: 'notification-target-multiselect', key: 'targetIds', label: 'Send to', maxItems: 20, required: true },
          { type: 'number', key: 'priority', label: 'Priority', min: 1, max: 5, step: 1 },
        ],
      },
    ],
  },
  defaults: { horizonDays: 7, deliverEmpty: false, priority: 3, schedule: { windows: [{ days: [0, 1, 2, 3, 4, 5, 6], startMinute: 419, endMinute: 420 }] }, targetIds: [] },
}
const OPTIONS = [{ id: 't-phone', label: 'Phone' }, { id: 't-hall', label: 'Hall' }]

function kindFrom(raw: object): AppRuleKind {
  const kind = readAppRuleSources({ sources: [{ addonId: 'calendars', status: 'ok', kinds: [raw] }], targetOptions: [] })?.sources[0]?.kinds[0]
  if (kind === undefined) throw new Error('the kind cannot be read')
  return kind
}
const KIND = kindFrom(DIGEST)
const RULE: SourceRule = {
  id: 'd-1',
  kindId: 'digest',
  name: 'Morning',
  enabled: false,
  ownerUserId: 'u-anna',
  config: { ...DIGEST.defaults, calendars: ['c1', 'c2'], colour: 'red', targetIds: ['t-phone'] },
  rev: 3,
  targets: { kind: 'ids', ids: ['t-phone'] },
  createdAt: 1,
  updatedAt: 2,
}
const PHONE: AppRuleKnownTarget = { id: 't-phone', label: 'Phone', enabled: true }
/** `known` absent: the hub said nothing about these. */
function sentTo(ids: readonly string[], known?: readonly AppRuleKnownTarget[]): SourceRule {
  return { ...RULE, config: { ...RULE.config, targetIds: ids }, targets: { kind: 'ids', ids }, ...(known === undefined ? {} : { knownTargets: known }) }
}
const SAVED: RuleOutcome = { kind: 'saved', rule: RULE }

const onSave = vi.fn<RuleFormProps['onSave']>()
const onDelete = vi.fn<NonNullable<RuleFormProps['onDelete']>>()
const onTest = vi.fn<NonNullable<RuleFormProps['onTest']>>()
const onClose = vi.fn()

function mount(props: Partial<RuleFormProps> = {}): RenderResult {
  return mountScreen(React.createElement(RuleForm, { visible: true, kind: KIND, rule: RULE, targetOptions: OPTIONS, onSave, onDelete, onClose, ...props }))
}
const button = (name: string): HTMLElement => screen.getByRole('button', { name })
const row = (key: string): HTMLElement => screen.getByTestId(`rule-field-${key}`)
const press = (element: HTMLElement): void => void fireEvent.click(element)
const pick = (key: string, value: string): void => press(screen.getByTestId(`rule-pick-${key}-option-${value}`))
const isOff = (element: HTMLElement): boolean => element.getAttribute('aria-disabled') === 'true'
async function save(): Promise<void> {
  await act(async () => press(button('Save')))
}

beforeEach(() => {
  resetStubConnection()
  session.me = { id: 'u-anna' }
  onSave.mockReset().mockResolvedValue(SAVED)
  onDelete.mockReset().mockResolvedValue({ kind: 'done' })
  onTest.mockReset().mockResolvedValue({ kind: 'done' })
  onClose.mockReset()
})
afterEach(cleanup)

describe('what it draws', () => {
  it('every field with its value: counts, numbers, times with their days, destinations by name', () => {
    mount()
    expect(within(row('calendars')).getByText('2')).toBeTruthy()
    expect(within(row('calendarsExclude')).getByText('None')).toBeTruthy()
    expect(within(row('horizonDays')).getByText('7')).toBeTruthy()
    expect(within(row('schedule')).getByText('07:00 every day')).toBeTruthy()
    expect(within(row('targetIds')).getByText('Phone')).toBeTruthy()
    expect(screen.getByText('Read by the hub.')).toBeTruthy()
  })

  it('a field it cannot draw is named, and its value is never sent', async () => {
    mount()
    expect(within(row('colour')).getByText('Not supported in this app. Its value is kept.')).toBeTruthy()
    press(row('priority'))
    pick('priority', '5')
    await save()
    expect(onSave).toHaveBeenCalledWith({ name: 'Morning', enabled: false, config: { priority: 5 } })
  })

  it('a schedule that is more than times is named, not shown as "no time"', () => {
    mount({ rule: { ...RULE, config: { ...RULE.config, schedule: { invert: true, windows: [] } } } })
    expect(within(row('schedule')).getByText('Not supported in this app. Its value is kept.')).toBeTruthy()
    expect(isOff(row('schedule'))).toBe(true)
  })

  it('takes the words and the resting field of the app that knows the kind', () => {
    mount({ fieldHints: { calendars: { emptyText: 'All' }, calendarsExclude: { restsWhile: 'calendars' } } })
    expect(isOff(row('calendarsExclude'))).toBe(true)
    cleanup()
    mount({ rule: null, fieldHints: { calendars: { emptyText: 'All' }, calendarsExclude: { restsWhile: 'calendars' } } })
    expect(within(row('calendars')).getByText('All')).toBeTruthy()
    expect(isOff(row('calendarsExclude'))).toBe(false)
  })
})

describe('the draft', () => {
  it('stays in the sheet: closing drops it, and opening again shows what is stored', async () => {
    mount()
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    press(button('Discard'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
    cleanup()
    mount()
    expect(screen.getByDisplayValue('Morning')).toBeTruthy()
  })

  it('with nothing changed, Save closes and sends nothing', async () => {
    mount()
    await save()
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a new rule needs a name and a destination before it can be saved', async () => {
    mount({ rule: null })
    expect(isOff(button('Save'))).toBe(true)
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: '  ' } })
    press(row('targetIds'))
    pick('targetIds', 't-hall')
    expect(isOff(button('Save'))).toBe(true)
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: ' Evening ' } })
    await save()
    expect(onSave).toHaveBeenCalledWith({ name: 'Evening', enabled: true, config: { targetIds: ['t-hall'] } })
  })

  it('a new rule says quietly that it has no destination, and as an error once the person was at that field', () => {
    mount({ rule: null })
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    const said = (): HTMLElement => screen.getByTestId('rule-nothing-sent')
    expect(said().textContent).toBe('No destination: nothing is sent')
    expect(screen.queryByRole('alert')).toBeNull()
    const quiet = getComputedStyle(said()).color
    expect(quiet).toBe(getComputedStyle(within(row('horizonDays')).getByText('7')).color)
    expect(isOff(button('Save'))).toBe(true)
    press(row('targetIds'))
    pick('targetIds', 't-hall')
    pick('targetIds', 't-hall')
    expect(within(screen.getByTestId('rule-form')).getByRole('alert').textContent).toBe('No destination: nothing is sent')
    expect(getComputedStyle(said()).color).not.toBe(quiet)
    expect(isOff(button('Save'))).toBe(true)
  })

  it('opening the destinations and leaving them empty is enough for the error', () => {
    mount({ rule: null })
    press(row('targetIds'))
    expect(within(screen.getByTestId('rule-form')).getByRole('alert')).toBeTruthy()
  })

  it('a stored rule with a required choice left empty says so at once and stops the save', () => {
    mount({ rule: { ...RULE, config: { ...RULE.config, targetIds: [] }, targets: { kind: 'ids', ids: [] } } })
    expect(within(screen.getByTestId('rule-form')).getByRole('alert').textContent).toBe('No destination: nothing is sent')
    expect(isOff(button('Save'))).toBe(true)
  })

  it('a message under a field belongs to it: the line between two fields comes after the message', () => {
    mount({ rule: null })
    const line = (element: Element | null): string => (element === null ? '' : getComputedStyle(element).borderBottomWidth)
    const field = screen.getByTestId('rule-nothing-sent').parentElement
    expect(line(field)).toBe('1px')
    expect([...(field?.querySelectorAll('*') ?? [])].map(line)).not.toContain('1px')
  })

  it('a field in hiding does not stop the save', () => {
    const hidden = { type: 'multiselect', key: 'tags', label: 'Tags', options: [], required: true, showWhen: { field: 'deliverEmpty', equals: true } }
    mount({ kind: kindFrom({ ...DIGEST, form: { sections: [{ id: 'a', title: 'A', fields: [hidden, { type: 'boolean', key: 'deliverEmpty', label: 'Send when empty' }] }] } }) })
    expect(screen.queryByTestId('rule-field-tags')).toBeNull()
    expect(isOff(button('Save'))).toBe(false)
  })
})

describe('the destinations', () => {
  it('unread: said, not changeable, and not sent', async () => {
    mount({ targetOptions: null })
    expect(within(row('targetIds')).getByText('Destinations could not be read. Yours are kept as they are.')).toBeTruthy()
    expect(isOff(row('targetIds'))).toBe(true)
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    await save()
    expect(onSave).toHaveBeenCalledWith({ name: 'Evening', enabled: false, config: {} })
  })

  it('unread, with none chosen: that is all it says, and only a new rule has to wait', () => {
    mount({ targetOptions: null, rule: { ...RULE, config: { ...RULE.config, targetIds: [] } } })
    expect(within(row('targetIds')).getByText(/could not be read/)).toBeTruthy()
    expect(screen.queryByText(/nothing is sent/)).toBeNull()
    expect(isOff(button('Save'))).toBe(false)
    cleanup()
    mount({ targetOptions: null, rule: null })
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    expect(isOff(button('Save'))).toBe(true)
  })

  it('one that is gone stays chosen until it is removed, and its id is never shown', async () => {
    mount({ rule: sentTo(['t-gone', 't-phone'], [PHONE]) })
    expect(within(row('targetIds')).getByText('Phone, 1 no longer available')).toBeTruthy()
    press(row('targetIds'))
    expect(screen.queryByText('t-gone')).toBeNull()
    expect(screen.getByTestId('rule-pick-targetIds-option-t-gone').textContent).toBe('No longer available')
    pick('targetIds', 't-hall')
    await save()
    expect(onSave.mock.calls[0]?.[0].config).toEqual({ targetIds: ['t-gone', 't-phone', 't-hall'] })
  })

  it('one that is only missing from the choices has no name, is not called gone, and stays chosen', async () => {
    mount({ rule: sentTo(['t-other', 't-phone']) })
    expect(within(row('targetIds')).getByText('Phone, 1 with an unknown name')).toBeTruthy()
    press(row('targetIds'))
    expect(screen.getByTestId('rule-pick-targetIds-option-t-other').textContent).toBe('Unknown name')
    pick('targetIds', 't-hall')
    await save()
    expect(onSave.mock.calls[0]?.[0].config).toEqual({ targetIds: ['t-other', 't-phone', 't-hall'] })
  })

  it('one the choices lack has its name from the rule, and one that is off says so, chosen or not', () => {
    mount({ rule: sentTo(['t-phone', 't-desk'], [PHONE, { id: 't-desk', label: 'Desk', enabled: false }]), targetOptions: [PHONE, { id: 't-hall', label: 'Hall', enabled: false }, { id: 't-den', label: 'Den' }] })
    expect(within(row('targetIds')).getByText('Phone, Desk (off)')).toBeTruthy()
    press(row('targetIds'))
    const words = ['t-phone', 't-hall', 't-den', 't-desk'].map((id) => screen.getByTestId(`rule-pick-targetIds-option-${id}`).textContent)
    expect(words).toEqual(['Phone', 'Hall (off)', 'Den', 'Desk (off)'])
  })

  it('one picked here and not saved yet is never gone, even when the choices lose it', () => {
    const rule = sentTo(['t-phone'], [PHONE])
    let lose = (): void => undefined
    const Host = (): React.JSX.Element => {
      const [options, setOptions] = React.useState(OPTIONS)
      lose = () => setOptions(OPTIONS.slice(0, 1))
      return React.createElement(RuleForm, { visible: true, kind: KIND, rule, targetOptions: options, onSave, onDelete, onClose })
    }
    mountScreen(React.createElement(Host))
    press(row('targetIds'))
    pick('targetIds', 't-hall')
    expect(within(row('targetIds')).getByText('Phone, Hall')).toBeTruthy()
    act(() => lose())
    expect(within(row('targetIds')).getByText('Phone, 1 with an unknown name')).toBeTruthy()
  })

  it('every chosen one off or gone, and the hub said so: a warning, never an error, and it may be saved', () => {
    mount({ rule: sentTo(['t-phone', 't-gone'], [{ ...PHONE, enabled: false }]) })
    expect(screen.getByTestId('rule-nothing-sent').textContent).toBe('Phone (off), 1 no longer available: nothing is sent')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(isOff(button('Save'))).toBe(false)
  })

  it('one the hub says is gone reads as gone in the row and in the picker, whatever the choices still offer', () => {
    mount({ rule: sentTo(['t-phone'], []) })
    expect(screen.getByTestId('rule-nothing-sent').textContent).toBe('1 no longer available: nothing is sent')
    press(row('targetIds'))
    expect(screen.getByTestId('rule-pick-targetIds-option-t-phone').textContent).toBe('No longer available')
  })

  it('choices that could not be read: what the hub knows of the rule is said, and the picker stays closed', () => {
    mount({ targetOptions: null, rule: sentTo(['t-phone', 't-hall'], [PHONE, { id: 't-hall', label: 'Hall', enabled: false }]) })
    expect(within(row('targetIds')).getByText('Phone, Hall (off)')).toBeTruthy()
    expect(isOff(row('targetIds'))).toBe(true)
    cleanup()
    mount({ targetOptions: null, rule: sentTo(['t-phone'], [{ ...PHONE, enabled: false }]) })
    expect(screen.getByTestId('rule-nothing-sent').textContent).toBe('Phone (off): nothing is sent')
  })

  it('a field whose destinations are all off does not say that nothing is sent while another field reaches somebody', () => {
    const fields = ['targetIds', 'alsoTo'].map((key) => ({ type: 'notification-target-multiselect', key, label: key }))
    const kind = kindFrom({ ...DIGEST, form: { sections: [{ id: 'a', title: 'A', fields }] } })
    const off = { ...PHONE, enabled: false }
    const rule: SourceRule = { ...sentTo(['t-phone', 't-hall'], [off, { id: 't-hall', label: 'Hall', enabled: true }]), config: { targetIds: ['t-phone'], alsoTo: ['t-hall'] } }
    mount({ kind, rule })
    expect(within(row('targetIds')).getByText('Phone (off)')).toBeTruthy()
    expect(screen.queryByTestId('rule-nothing-sent')).toBeNull()
    cleanup()
    // One in a setting this form does not draw counts too.
    mount({ kind, rule: { ...rule, config: { targetIds: ['t-phone'] } } })
    expect(within(row('targetIds')).getByText('Phone (off)')).toBeTruthy()
  })

  it('the warning goes as soon as one that may receive it is picked', () => {
    mount({ rule: sentTo(['t-phone'], [{ ...PHONE, enabled: false }]) })
    press(row('targetIds'))
    pick('targetIds', 't-hall')
    expect(screen.queryByTestId('rule-nothing-sent')).toBeNull()
    expect(within(row('targetIds')).getByText('Phone (off), Hall')).toBeTruthy()
  })

  it('the warning comes as soon as the one that receives is swapped for one that is off', () => {
    mount({ targetOptions: [{ id: 't-phone', label: 'Phone', enabled: true }, { id: 't-hall', label: 'Hall', enabled: false }], rule: sentTo(['t-phone'], [PHONE]) })
    expect(screen.queryByTestId('rule-nothing-sent')).toBeNull()
    press(row('targetIds'))
    pick('targetIds', 't-phone')
    pick('targetIds', 't-hall')
    expect(screen.getByTestId('rule-nothing-sent').textContent).toBe('Hall (off): nothing is sent')
  })

  const EMPTY: SourceRule = { ...RULE, config: { ...RULE.config, targetIds: [] } }

  it('nothing chosen, and the hub says these are the own devices: whose they are, no warning, saved without them', async () => {
    mount({ rule: { ...EMPTY, targets: { kind: 'own-devices' } } })
    expect(within(row('targetIds')).getByText('My phones and tablets only')).toBeTruthy()
    expect(screen.queryByTestId('rule-nothing-sent')).toBeNull()
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    await save()
    expect(onSave).toHaveBeenCalledWith({ name: 'Evening', enabled: false, config: {} })
  })

  it.each([
    ['another person', 'u-ben', { id: 'u-anna' }],
    ['the household', null, { id: 'u-anna' }],
    ['somebody, while it is not known who reads it', 'u-anna', undefined],
  ])('the own devices of a rule of %s are never "my"', (_whose, ownerUserId, me) => {
    session.me = me
    mount({ rule: { ...EMPTY, ownerUserId, targets: { kind: 'own-devices' } } })
    expect(within(row('targetIds')).getByText('Their phones and tablets only')).toBeTruthy()
  })

  it('nothing chosen, and the hub says nobody: a warning where it may stay empty, and never the own devices', () => {
    const fields = [{ type: 'notification-target-multiselect', key: 'targetIds', label: 'Send to' }]
    mount({ kind: kindFrom({ ...DIGEST, form: { sections: [{ id: 'a', title: 'A', fields }] } }), rule: { ...EMPTY, targets: { kind: 'ids', ids: [] } } })
    expect(screen.getByTestId('rule-nothing-sent').textContent).toBe('No destination: nothing is sent')
    expect(screen.queryByText(/phones and tablets/)).toBeNull()
    // Here it may stay empty: a warning, not an error.
    expect(screen.queryByRole('alert')).toBeNull()
    expect(isOff(button('Save'))).toBe(false)
  })
})

describe('the send times', () => {
  it('adds one, gives it a time and its days, and saves both', async () => {
    mount()
    press(row('schedule'))
    press(button('Add a time'))
    press(screen.getByTestId('rule-time-clock'))
    press(button('09'))
    press(button('30'))
    press(button('Done'))
    press(button('Monday'))
    const sheet = screen.getByTestId('rule-times')
    press(within(sheet).getByRole('button', { name: 'Save' }))
    expect(within(row('schedule')).getByText('07:00 every day · 09:30 Tuesday to Sunday')).toBeTruthy()
    await save()
    expect(onSave.mock.calls[0]?.[0].config).toEqual({
      schedule: { windows: [{ days: [0, 1, 2, 3, 4, 5, 6], startMinute: 419, endMinute: 420 }, { days: [0, 2, 3, 4, 5, 6], startMinute: 569, endMinute: 570 }] },
    })
  })

  it('closing its sheet changes nothing, and a required schedule keeps a time', () => {
    mount()
    press(row('schedule'))
    press(button('Remove this time'))
    const sheet = screen.getByTestId('rule-times')
    expect(isOff(within(sheet).getByRole('button', { name: 'Save' }))).toBe(true)
    press(within(sheet).getByRole('button', { name: 'Discard' }))
    expect(within(row('schedule')).getByText('07:00 every day')).toBeTruthy()
  })
})

describe('what the hub answers', () => {
  async function changeAndSave(outcome: RuleOutcome): Promise<void> {
    onSave.mockResolvedValue(outcome)
    mount()
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    await save()
  }

  it('saved: closes', async () => {
    await changeAndSave(SAVED)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('invalid: each message is on its field, one without a field is shown too, and the draft stays', async () => {
    await changeAndSave({ kind: 'invalid', issues: new Map([['schedule.windows.0.days', ['Pick a day.']], ['name', ['Taken.']], ['colour', ['Too red.']], ['elsewhere', ['Odd.']]]) })
    expect(screen.getByTestId('rule-issue-schedule').textContent).toBe('Pick a day.')
    expect(screen.getByTestId('rule-issue-colour').textContent).toBe('Too red.')
    expect(screen.getByText('Taken.')).toBeTruthy()
    expect(screen.getByTestId('rule-message').textContent).toBe('Odd.')
    expect(screen.getByDisplayValue('Evening')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each<[string, RuleOutcome, RegExp]>([
    ['no answer', { kind: 'no-answer' }, /not known whether the change was made/],
    ['conflict', { kind: 'conflict', rule: RULE }, /changed elsewhere/],
    ['not found', { kind: 'not-found' }, /no longer exists/],
    ['refused, in the words of the hub', { kind: 'refused', reason: 'other', code: 'x', message: 'Not today.' }, /^Not today\.$/],
    ['refused without words', { kind: 'refused', reason: 'other', code: 'x', message: '' }, /did not accept/],
  ])('%s: said, never "saved", and the draft stays', async (_name, outcome, words) => {
    await changeAndSave(outcome)
    expect(screen.getByTestId('rule-message').textContent).toMatch(words)
    expect(screen.getByDisplayValue('Evening')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a second press while the first is on its way sends nothing', async () => {
    onSave.mockReturnValue(new Promise(() => undefined))
    mount()
    fireEvent.change(screen.getByLabelText('Name of the notification'), { target: { value: 'Evening' } })
    // Twice before anything is drawn again: the button is not off yet.
    await act(async () => {
      press(button('Save'))
      press(button('Save'))
    })
    await save()
    expect(onSave).toHaveBeenCalledTimes(1)
  })
})

describe('a rule this person only reads', () => {
  it('has no Save and no Delete, opens nothing, and says its destinations are not shown', () => {
    mount({ rule: { ...RULE, readOnly: true, ownerUserId: null, targets: { kind: 'not-shown' }, config: { horizonDays: 2 } }, onTest })
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete notification' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull()
    expect(within(row('targetIds')).getByText('Sent to destinations you cannot see')).toBeTruthy()
    press(row('horizonDays'))
    expect(screen.queryByTestId('rule-pick-horizonDays-option-3')).toBeNull()
  })
})

describe('delete and test', () => {
  it('deletes only after the person confirmed, and closes when it is done', async () => {
    mount()
    press(button('Delete notification'))
    await screen.findByText('Delete “Morning”?')
    const cancel = screen.getAllByRole('button', { name: 'Cancel' }).at(-1)
    if (cancel === undefined) throw new Error('no cancel')
    press(cancel)
    await waitFor(() => expect(screen.queryByText('Delete “Morning”?')).toBeNull())
    expect(onDelete).not.toHaveBeenCalled()
    press(button('Delete notification'))
    await screen.findByText('Delete “Morning”?')
    await act(async () => press(button('Delete')))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('a delete that was not made says so and stays open', async () => {
    onDelete.mockResolvedValue({ kind: 'no-answer' })
    mount()
    press(button('Delete notification'))
    await screen.findByText('Delete “Morning”?')
    await act(async () => press(button('Delete')))
    expect((await screen.findByTestId('rule-message')).textContent).toMatch(/not known whether the change was made/)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a new rule has nothing to delete', () => {
    mount({ rule: null })
    expect(screen.queryByRole('button', { name: 'Delete notification' })).toBeNull()
  })

  it('a test sends every setting of the form, not only what changed', async () => {
    mount({ onTest })
    press(row('priority'))
    pick('priority', '5')
    await act(async () => press(button('Send a test')))
    expect(onTest).toHaveBeenCalledWith({ ...RULE.config, priority: 5 })
    expect(screen.getByTestId('rule-message').textContent).toBe('Test sent.')
  })

  it('a kind that cannot be tested has no test', () => {
    mount({ kind: kindFrom({ ...DIGEST, canTest: false }), onTest })
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull()
  })
})

describe('a typed number that stopped being valid', () => {
  const typed = kindFrom({
    ...DIGEST,
    form: {
      sections: [
        {
          id: 'what',
          title: 'What',
          fields: [
            { type: 'boolean', key: 'deliverEmpty', label: 'Send when empty' },
            { type: 'number', key: 'delay', label: 'Delay', min: 1, max: 500, showWhen: { field: 'deliverEmpty', equals: false } },
          ],
        },
      ],
    },
    defaults: { deliverEmpty: false, delay: 7 },
  })

  it('leaves nothing of what was typed once it is hidden: a valid beginning is not sent', async () => {
    mount({ kind: typed, rule: { ...RULE, config: { deliverEmpty: false, delay: 7 } } })
    fireEvent.change(screen.getByLabelText('Delay'), { target: { value: '50' } })
    fireEvent.change(screen.getByLabelText('Delay'), { target: { value: '5000' } })
    press(screen.getByRole('switch'))
    expect(screen.queryByLabelText('Delay')).toBeNull()
    await save()
    expect(onSave).toHaveBeenCalledWith({ name: 'Morning', enabled: false, config: { deliverEmpty: true } })
  })
})
