// @vitest-environment jsdom
/**
 * The launch gate with the REAL notes panel (planning#1777): the newer-build question waits for the panel to report it
 * is gone, so a panel that never says so (`onClosed` not wired to its frame) leaves the question unasked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import AsyncStorage from '@react-native-async-storage/async-storage'

import { setTestPlatform } from '../../testing/platform-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { ConfirmProvider } from '../../components/ui/confirm.js'
import { WhatsNewGate } from '../WhatsNewGate.js'
import '../i18n.js'

const LATEST = { version: '9.9.9', buildNumber: 999, runtimeVersion: '9.9.9', channel: 'testflight', publishedAt: '2027-01-01T00:00:00.000Z', storeAppId: '1' }

vi.mock('../../data/use-native-release.js', () => ({ useNativeRelease: () => ({ data: LATEST }) }))
vi.mock('../running-bundle.js', () => ({ runningBuildNumber: () => 1 }))
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.262', ios: {} } } }))

const TITLE = /A newer app build is available/

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(async () => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  await AsyncStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the newer-build question after the real notes panel', () => {
  it('is asked once the panel is closed and gone', async () => {
    await AsyncStorage.setItem('dominevo.v2.whats-new.seen', '0.1.200')
    render(React.createElement(ThemeProvider, null, React.createElement(ConfirmProvider, null, React.createElement(WhatsNewGate, null))))
    await pass(10_000)
    expect(screen.queryByText(TITLE)).toBeNull()

    await act(async () => {
      fireEvent.click(screen.getByText('OK'))
    })
    await pass(2_000)
    expect(screen.getByText(TITLE)).toBeTruthy()
  })
})
