/**
 * @vitest-environment jsdom
 *
 * The login page's version / update line inside the desktop shell (planning#990):
 * nothing on an older shell, the version alone when no update is installable,
 * the button only for a `ready` update, and a notice for every install that did not start.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'

import i18n from '../../app/i18n.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DesktopUpdateLine } from '../DesktopUpdateLine.js'

const notice = vi.hoisted(() => vi.fn())
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
// The notice surface itself is the kit's; here only what the line asks it to say.
vi.mock('../ui/confirm.js', () => ({ useNotice: () => notice }))

void i18n
afterEach(() => {
  cleanup()
  notice.mockReset()
})

function mount(bridge: object, submitting = false) {
  return render(
    React.createElement(ThemeProvider, null, React.createElement(DesktopUpdateLine, { bridge, submitting })),
  )
}
const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve()
  })
}

describe('DesktopUpdateLine', () => {
  it('renders nothing for an older shell', async () => {
    const view = mount({})
    await flush()
    expect(view.container.textContent).toBe('')
  })

  it('hides an empty version', async () => {
    const view = mount({ appVersion: async () => '' })
    await flush()
    expect(view.container.textContent).toBe('')
  })

  it('shows the version without a button until an update is ready, then the button, and unsubscribes on unmount', async () => {
    const unsubscribe = vi.fn()
    let push: (s: unknown) => void = () => undefined
    const view = mount({
      appVersion: async () => '1.4.0',
      updateStatus: async () => ({ state: 'downloading', percent: 10 }),
      onUpdateStatus: (l: (s: unknown) => void) => {
        push = l
        return unsubscribe
      },
      installUpdate: async () => ({ status: 'installing' }),
    })
    await flush()
    expect(view.container.textContent).toContain('v1.4.0')
    expect(screen.queryByRole('button')).toBeNull()
    await act(async () => push({ state: 'ready', version: '1.5.0' }))
    expect(screen.getByRole('button').textContent).toBe('Update and restart')
    view.unmount()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('calls installUpdate on press and raises a notice when it does not start', async () => {
    const installUpdate = vi.fn(async () => ({ status: 'refused-not-staged' }))
    mount({
      updateStatus: async () => ({ state: 'ready', version: '2.0.0' }),
      installUpdate,
    })
    await flush()
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    expect(installUpdate).toHaveBeenCalledOnce()
    expect(notice).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('not ready to install yet') }))
  })

  it('stays quiet when the app is restarting', async () => {
    mount({ updateStatus: async () => ({ state: 'ready', version: '2' }), installUpdate: async () => ({ status: 'installing' }) })
    await flush()
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    expect(notice).not.toHaveBeenCalled()
  })

  it('does not install while a sign-in is in flight', async () => {
    const installUpdate = vi.fn(async () => ({ status: 'installing' }))
    mount({ updateStatus: async () => ({ state: 'ready', version: '2.0.0' }), installUpdate }, true)
    await flush()
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    expect(installUpdate).not.toHaveBeenCalled()
  })
})
