/**
 * @vitest-environment jsdom
 *
 * A commanded device whose state is not known keeps the present row, with its commands, until the state arrives
 * (planning#1465); a known one takes the Row; an offline one takes the Row, disabled; a sensor always takes the Row.
 */
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { DOOR_ID, FIXTURE_DESIGNS, FIXTURE_TILES } from '../fixtures/row-fixtures.js'
import { itemOf, mount } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const LOCK = FIXTURE_TILES[DOOR_ID]
if (LOCK === undefined) throw new Error('fixture lock missing')
const withState = (state: string, primary = LOCK.primary) => ({ ...LOCK, kind: 'lock' as const, state, primary })

function mountLock(tile: typeof LOCK, online = true): ReturnType<typeof mount> {
  return mount([itemOf(DOOR_ID, () => {}, online)], { designs: FIXTURE_DESIGNS, tiles: { [DOOR_ID]: tile } })
}

describe('a lock with no known state', () => {
  it('keeps the present row while its state is unknown', async () => {
    mountLock(withState('unknown', null))
    await screen.findByTestId(`fallback-${DOOR_ID}`)
    expect(screen.queryByTestId(`device-row-${DOOR_ID}`)).toBeNull()
  })

  it('keeps the present row while it is jammed with no primary', async () => {
    mountLock(withState('jammed', null))
    await screen.findByTestId(`fallback-${DOOR_ID}`)
  })

  it('takes the Row once the state is known', async () => {
    mountLock(withState('locked'))
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(screen.queryByTestId(`fallback-${DOOR_ID}`)).toBeNull()
  })

  it('takes the Row, disabled, when offline', async () => {
    const hub = mountLock(withState('offline', null), false)
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(screen.queryByTestId(`fallback-${DOOR_ID}`)).toBeNull()
    expect(screen.getByTestId(`device-row-state-${DOOR_ID}`).textContent).toContain('Offline')
    expect(hub.calls.runs).toHaveLength(0)
  })
})

describe('the other kinds with no known state', () => {
  const unknown = (kind: (typeof LOCK)['kind']) => ({ ...LOCK, kind, state: 'unknown', primary: null })

  it.each(['light', 'switch', 'valve', 'alarm', 'climate', 'vacuum', 'media'] as const)('keeps the present row for a %s', async (kind) => {
    mountLock(unknown(kind))
    await screen.findByTestId(`fallback-${DOOR_ID}`)
    expect(screen.queryByTestId(`device-row-${DOOR_ID}`)).toBeNull()
  })

  it.each(['sensor-measurement', 'cover'] as const)('takes the Row for a %s, which loses no command', async (kind) => {
    mountLock(unknown(kind))
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(screen.queryByTestId(`fallback-${DOOR_ID}`)).toBeNull()
  })
})
