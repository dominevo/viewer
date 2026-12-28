/**
 * @vitest-environment jsdom
 *
 * Nothing a person does to a rule from Alerts loses what the app has no control for: attached audio,
 * the live view's kind and quality, one pause for every camera, a text per destination, the condition
 * on a service (planning#1504). The hub here replaces `conditions` whole, except `serviceValue`.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { inputToForm } from '../../../components/notifications/rule-editor.js'
import { NcRuleSchema, NcViewerRuleSchema } from '../../../data/notification-center.js'
import { alertCamera, alertRule, alertsHub, field, mergeRulePatch } from '../../../testing/alerts-hub.js'
import { hubCalls } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'
import { ruleSaveRequest } from '../../notifications/rule-editor/rule-draft-source.js'
import { CameraAlertsScreen } from '../CameraAlertsScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

afterEach(cleanup)

const RICH = alertRule('rich', 'Person at the door', {
  conditions: {
    classes: ['person'],
    devices: [1],
    serviceValue: { ref: { service: 'sample', value: 'level' }, operator: 'gt', value: 3 },
  },
  media: { image: 'crop', audio: true, live: true, liveTransport: 'hls', liveProfile: 'mid' },
  throttle: { cooldownSec: 120, scope: 'rule', granularity: 'per-class' },
  targetOverrides: { t2: { template: { title: 'For you', body: 'Someone is there' }, priority: 5 } },
})

describe('a rule changed from the app keeps every field', () => {
  it('its switch sends the state alone, and the stored rule differs in nothing else', async () => {
    const hub = alertsHub({ rules: [RICH], cameras: [alertCamera(1, 'Porch')] })
    mountScreen(React.createElement(CameraAlertsScreen, { deviceId: 1 }), { hub: hub.responses })
    await screen.findByTestId('alert-rule-rich')
    fireEvent.click(screen.getByRole('switch', { name: 'Person at the door' }))
    await waitFor(() => expect(hub.rules()[0]).toEqual({ ...RICH, enabled: false }))
    const sent = hubCalls().filter((call) => field(call.input, 'action') === 'nc.updateRule').map((call) => field(call.input, 'input'))
    expect(sent).toEqual([{ ruleId: 'rich', patch: { enabled: false } }])
  })

  it('a save of the editor it opens gives the same rule back', () => {
    const stored = NcViewerRuleSchema.parse(RICH)
    const request = ruleSaveRequest({ ...inputToForm(stored), name: 'Person at the gate' }, stored, { ownTargetIds: ['t1', 't2'] })
    if (request.mode !== 'update') throw new Error('an edit is an update')
    const saved = mergeRulePatch(RICH, request.patch, request.clear)
    expect(NcRuleSchema.parse(saved)).toEqual({ ...NcRuleSchema.parse(RICH), name: 'Person at the gate' })
  })
})
