// @vitest-environment jsdom
/**
 * The two launch announcements (planning#1777): they never compete, and a newer build counts as announced only once the
 * question was on screen or answered. Stored before it was asked, a notice nobody saw was never asked again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import AsyncStorage from '@react-native-async-storage/async-storage'

import { setTestPlatform } from '../../testing/platform-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { ConfirmProvider } from '../../components/ui/confirm.js'
import { createDialogQueue } from '../../components/ui/dialog-queue.js'
import { DialogQueueContext } from '../../components/ui/DialogHost.js'
import { WhatsNewGate } from '../WhatsNewGate.js'
import '../i18n.js'

const LATEST = { version: '9.9.9', buildNumber: 999, runtimeVersion: '9.9.9', channel: 'testflight', publishedAt: '2027-01-01T00:00:00.000Z', storeAppId: '1' }

vi.mock('../../data/use-native-release.js', () => ({ useNativeRelease: () => ({ data: LATEST }) }))
vi.mock('../running-bundle.js', () => ({ runningBuildNumber: () => 1 }))
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.262', ios: {} } } }))
vi.mock('../WhatsNewModal.js', async () => {
  const react = await import('react')
  const native = await import('react-native')
  return {
    WhatsNewModal: (props: { visible: boolean; onClose: () => void; onClosed?: () => void }) =>
      props.visible
        ? react.createElement(
            native.Pressable,
            {
              onPress: () => {
                props.onClose()
                props.onClosed?.()
              },
            },
            react.createElement(native.Text, null, 'the notes'),
          )
        : null,
  }
})

const SEEN = 'dominevo.v2.whats-new.seen'
const PROMPTED = 'dominevo.v2.native-release.prompted'
const TITLE = /A newer app build is available/

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function mountGate(): void {
  render(React.createElement(ThemeProvider, null, React.createElement(ConfirmProvider, null, React.createElement(WhatsNewGate, null))))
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

describe('the launch announcements', () => {
  it('waits for the boot to settle, then asks about the build', async () => {
    await AsyncStorage.setItem(SEEN, '0.1.262')
    mountGate()
    await pass(1_000)
    expect(screen.queryByText(TITLE)).toBeNull()
    await pass(2_000)
    expect(screen.getByText(TITLE)).toBeTruthy()
    expect(await AsyncStorage.getItem(PROMPTED)).toBe('999')
  })

  it('asks only once the notes are closed', async () => {
    await AsyncStorage.setItem(SEEN, '0.1.200')
    mountGate()
    await pass(10_000)
    expect(screen.getByText('the notes')).toBeTruthy()
    expect(screen.queryByText(TITLE)).toBeNull()
    expect(await AsyncStorage.getItem(PROMPTED)).toBeNull()
    act(() => {
      fireEvent.click(screen.getByText('the notes'))
    })
    await pass(100)
    expect(screen.getByText(TITLE)).toBeTruthy()
    expect(await AsyncStorage.getItem(PROMPTED)).toBe('999')
  })

  it('a question no host could draw is not counted as announced', async () => {
    await AsyncStorage.setItem(SEEN, '0.1.262')
    const queue = createDialogQueue()
    render(React.createElement(ThemeProvider, null, React.createElement(DialogQueueContext.Provider, { value: queue }, React.createElement(WhatsNewGate, null))))
    await pass(10_000)
    expect(queue.getSnapshot().head?.kind).toBe('confirm')
    expect(await AsyncStorage.getItem(PROMPTED)).toBeNull()
  })
})
