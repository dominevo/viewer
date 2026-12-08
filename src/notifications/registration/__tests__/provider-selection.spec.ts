import { describe, expect, it, vi } from 'vitest'
import { FakeRegistrationProvider } from '../fake-provider.js'
import type { PushRegistrationProvider } from '../provider.js'
import { selectRegistrationProvider } from '../provider-selection.js'

const real = new FakeRegistrationProvider()

function select(overrides: Partial<Parameters<typeof selectRegistrationProvider>[0]> = {}) {
  const create = vi.fn((): PushRegistrationProvider => real)
  const provider = selectRegistrationProvider({
    dev: false,
    fakeFlag: undefined,
    hubSupportsPush: true,
    appAttestSupported: true,
    createHubRelayProvider: create,
    ...overrides,
  })
  return { provider, create }
}

describe('registration provider selection', () => {
  it('the real provider needs the hub push methods AND App Attest', () => {
    expect(select().provider).toBe(real)
    expect(select({ hubSupportsPush: false }).provider).toBeNull()
    expect(select({ appAttestSupported: false }).provider).toBeNull()
  })

  it('builds the real provider only when it is chosen', () => {
    const none = select({ appAttestSupported: false })
    expect(none.create).not.toHaveBeenCalled()
    expect(select().create).toHaveBeenCalledTimes(1)
  })

  it('only a development build with the flag gets the fake, ahead of the real one', () => {
    expect(select({ dev: true, fakeFlag: '1' }).provider).toBeInstanceOf(FakeRegistrationProvider)
    expect(select({ dev: true, fakeFlag: '1' }).create).not.toHaveBeenCalled()
    expect(select({ dev: false, fakeFlag: '1', hubSupportsPush: false }).provider).toBeNull()
    expect(select({ dev: true, fakeFlag: undefined, hubSupportsPush: false }).provider).toBeNull()
  })
})
