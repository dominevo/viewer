/**
 * @vitest-environment jsdom
 *
 * WidgetEditForm in the tree: a Save the page refuses must not mark the form as saved, and a Save it accepts does.
 * The device-bound sections and the preview are stubbed; the form's own save / discard logic is real.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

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
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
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
  useUnsavedChangesGuard.setState({ dirtyCount: 0 })
})

const mount = (onSave: (draft: WidgetDraft) => SaveResult) =>
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(WidgetEditForm, {
        initial: { ...newDraft('w1'), bindings: [{ key: 'main', deviceId: 7 }] },
        existing: false,
        onSave,
        onDelete: vi.fn(),
        onClose: vi.fn(),
      }),
    ),
  )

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
