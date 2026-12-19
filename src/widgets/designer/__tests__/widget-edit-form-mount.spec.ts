/**
 * @vitest-environment jsdom
 *
 * WidgetEditForm in the tree: a Save the page refuses must not mark the form as saved, and a Save it accepts does.
 * The device-bound sections and the preview are stubbed; the form's own save / discard logic is real.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { newDraft, type WidgetDraft } from '../widget-draft.js'
import type { SaveResult } from '../widget-save.js'
import { WidgetEditForm } from '../WidgetEditForm.js'
import { useUnsavedChangesGuard, hasUnsavedChanges } from '../../../hooks/unsaved-changes-guard.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
const confirm = vi.hoisted(() => vi.fn<(options: unknown) => Promise<boolean>>())
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => confirm }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({
  useResolvedDevices: () => ({ result: undefined, isError: false }),
}))
vi.mock('../WidgetFamilyPreview.js', () => ({ WidgetFamilyPreview: () => null }))
vi.mock('../WidgetFormSections.js', async () => {
  const react = await import('react')
  const NameSection = ({ update }: { update: (patch: { name: string }) => void }) =>
    react.createElement('button', { 'data-testid': 'rename', onClick: () => update({ name: 'Tank' }) })
  const none = () => null
  return { NameSection, ValueSection: none, RangeSection: none, LookSection: none, FormatSection: none, TapSection: none }
})

afterEach(() => {
  cleanup()
  confirm.mockReset()
  useUnsavedChangesGuard.setState({ dirtyCount: 0 })
})

const mount = (onSave: (draft: WidgetDraft) => SaveResult, onDelete: () => void = vi.fn(), existing = false) =>
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(WidgetEditForm, {
        initial: { ...newDraft('w1'), bindings: [{ key: 'main', deviceId: 7 }] },
        existing,
        onSave,
        onDelete,
        onClose: vi.fn(),
      }),
    ),
  )

describe('WidgetEditForm delete', () => {
  it('asks first, and deletes only when the operator confirms', async () => {
    const onDelete = vi.fn()
    confirm.mockResolvedValueOnce(true)
    mount(vi.fn(), onDelete, true)
    fireEvent.click(screen.getByTestId('widget-delete'))
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1))
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('keeps the design when the operator declines', async () => {
    const onDelete = vi.fn()
    confirm.mockResolvedValueOnce(false)
    mount(vi.fn(), onDelete, true)
    fireEvent.click(screen.getByTestId('widget-delete'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('offers no Delete for a design that is not saved yet', () => {
    mount(vi.fn())
    expect(screen.queryByTestId('widget-delete')).toBeNull()
  })
})

describe('WidgetEditForm save', () => {
  it('a refused Save keeps the form dirty and says why; an accepted one clears it', () => {
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>().mockReturnValueOnce('notReady').mockReturnValueOnce('saved')
    mount(onSave)
    fireEvent.click(screen.getByTestId('rename'))
    expect(hasUnsavedChanges()).toBe(true)
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(hasUnsavedChanges()).toBe(true)
    expect(screen.getByText(/has not arrived from the hub/i)).toBeTruthy()
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(hasUnsavedChanges()).toBe(false)
  })
})
