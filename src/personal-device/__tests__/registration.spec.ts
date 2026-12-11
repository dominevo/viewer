import { describe, expect, it, vi } from 'vitest'
import type { PersonalDeviceIdentity } from '../../notifications/registration/hub-relay-provider.js'
import type { OwnDevice, PersonalDeviceHubApi } from '../hub-calls.js'
import { adoptOwnDevice, listOwnDevices, registerThisDevice, removeThisDevice, type RegistrationDeps } from '../registration.js'

const identity: PersonalDeviceIdentity = {
  installationId: async () => 'inst-now',
  describe: () => ({ kind: 'phone', model: 'Pixel 9', osName: 'Android', osVersion: '16', appVersion: '0.1.63' }),
}

function device(deviceId: number, installationId: string, name: string): OwnDevice {
  return { deviceId, installationId, name, kind: 'phone', model: 'Pixel', lastReportAt: null }
}

function deps(over: Partial<PersonalDeviceHubApi> = {}, ensure = vi.fn<RegistrationDeps['ensureDevice']>(async () => ({ ok: true, value: 42 }))): RegistrationDeps & { ensure: typeof ensure } {
  const hub: PersonalDeviceHubApi = {
    listMine: async () => ({ ok: true, value: [] }),
    adopt: async (id) => ({ ok: true, value: id }),
    report: async () => ({ ok: true, value: { accepted: true } }),
    unregister: async () => ({ ok: true, value: true }),
    places: async () => ({ ok: true, value: [] }),
    ...over,
  }
  return { hub, ensureDevice: ensure, identity, ensure }
}

describe('registration reuses the push device record', () => {
  it('registers through the same ensureDevice call, with the installation id and the confirmed name', async () => {
    const d = deps()
    expect(await registerThisDevice(d, '  Alice phone ')).toEqual({ kind: 'registered', deviceId: 42 })
    expect(d.ensure).toHaveBeenCalledTimes(1)
    expect(d.ensure).toHaveBeenCalledWith(expect.objectContaining({ installationId: 'inst-now', name: 'Alice phone', kind: 'phone' }))
  })

  it('reports a refusal with its reason, never as registered', async () => {
    const d = deps({}, vi.fn<RegistrationDeps['ensureDevice']>(async () => ({ ok: false, reason: 'unreachable', message: 'x' })))
    expect(await registerThisDevice(d, 'p')).toEqual({ kind: 'failed', reason: 'unreachable' })
  })
})

describe('after a reinstall', () => {
  it('lists the other devices of the user and separates this installation', async () => {
    const d = deps({ listMine: async () => ({ ok: true, value: [device(1, 'old', 'Old phone'), device(2, 'inst-now', 'Here')] }) })
    const answer = await listOwnDevices(d)
    expect(answer).toMatchObject({ kind: 'devices', current: { deviceId: 2 } })
    expect(answer.kind === 'devices' && answer.devices.map((x) => x.deviceId)).toEqual([1])
  })

  it('adopts a device for this installation id', async () => {
    const adopt = vi.fn(async (id: number) => ({ ok: true as const, value: id }))
    expect(await adoptOwnDevice(deps({ adopt }), 1)).toEqual({ kind: 'registered', deviceId: 1 })
    expect(adopt).toHaveBeenCalledWith(1, 'inst-now')
  })

  it('a failed list or adopt is a failure with a reason', async () => {
    const fail = async () => ({ ok: false as const, reason: 'unauthorized' as const, message: 'no' })
    expect(await listOwnDevices(deps({ listMine: fail }))).toEqual({ kind: 'failed', reason: 'unauthorized' })
    expect(await adoptOwnDevice(deps({ adopt: fail }), 1)).toEqual({ kind: 'failed', reason: 'unauthorized' })
  })
})

describe('removing', () => {
  it('unregisters at the hub', async () => {
    const unregister = vi.fn(async () => ({ ok: true as const, value: true as const }))
    expect(await removeThisDevice(deps({ unregister }), 5)).toEqual({ kind: 'removed' })
    expect(unregister).toHaveBeenCalledWith(5)
  })
})
