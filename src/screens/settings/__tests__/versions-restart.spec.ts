/**
 * @vitest-environment jsdom
 *
 * Settings → About → Versions: "Restart to update" goes through the same failure handling as
 * Check now and Re-download. A restart that throws puts its reason on the row instead of vanishing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { audioOwners } from '../../../audio/audio-owners.js'
import { mountScreen } from '../../../testing/mount.js'
import { NativeVersionsSection } from '../VersionsSection.js'

const reload = vi.hoisted(() => vi.fn<(reason: string) => Promise<void>>())
vi.mock('../../../lib/reload-runtime.js', () => ({ reloadRuntimeForUpdate: reload }))
vi.mock('expo-updates', async () => ({
  ...(await import('../../../testing/native-stubs/expo-updates.js')),
  isEnabled: true,
  useUpdates: () => ({
    isChecking: false,
    isDownloading: false,
    isUpdateAvailable: true,
    isUpdatePending: true,
    downloadProgress: undefined,
    checkError: undefined,
    downloadError: undefined,
  }),
}))
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => {
  cleanup()
  reload.mockReset()
})

describe('Restart to update', () => {
  it('names the reason on the row when the restart throws', async () => {
    reload.mockRejectedValue(new Error('The runtime could not restart'))
    mountScreen(React.createElement(NativeVersionsSection, { catalog: { status: 'unknown' }, onOpenApp: vi.fn() }), { hub: {} })
    const row = screen.getByTestId('about-app-viewer-bundle')
    fireEvent.click(screen.getByTestId('version-menu-viewer-bundle'))
    fireEvent.click(screen.getByTestId('version-action-restart'))
    await waitFor(() => expect(within(screen.getByTestId('about-app-viewer-bundle')).getByText('The runtime could not restart')).toBeTruthy())
    expect(reload).toHaveBeenCalledWith('about-versions')
    expect(row).toBeTruthy()
  })

  it('waits while a call is on, and says so', async () => {
    const end = audioOwners.claim('call')
    mountScreen(React.createElement(NativeVersionsSection, { catalog: { status: 'unknown' }, onOpenApp: vi.fn() }), { hub: {} })
    fireEvent.click(screen.getByTestId('version-menu-viewer-bundle'))
    fireEvent.click(screen.getByTestId('version-action-restart'))
    await waitFor(() => expect(screen.getByText('Not restarted yet')).toBeTruthy())
    expect(reload).not.toHaveBeenCalled()
    end()
  })
})
