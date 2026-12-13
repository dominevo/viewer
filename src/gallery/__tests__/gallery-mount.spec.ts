/**
 * @vitest-environment jsdom
 *
 * The design gallery (planning#1208) mounts with a theme and a confirm host and NOTHING else: no connection, no
 * server, no query client. A component that reached for the hub would throw here. Every block carries its name as
 * text and as testID / nativeID, and the theme switch re-themes the page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../theme/theme-provider.js'
import { ConfirmProvider } from '../../components/ui/confirm.js'
import '../../app/i18n.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

import { DesignGalleryScreen } from '../DesignGalleryScreen.js'
import { GALLERY_SECTIONS } from '../gallery-registry.js'
import { galleryId, galleryName } from '../gallery-naming.js'

afterEach(cleanup)

function mount(): void {
  render(
    React.createElement(ThemeProvider, {
      initialPreference: 'dark',
      children: React.createElement(ConfirmProvider, null, React.createElement(DesignGalleryScreen)),
    }),
  )
}

describe('design gallery screen', () => {
  it('mounts every block with no hub provider', () => {
    mount()
    for (const entry of GALLERY_SECTIONS.flatMap((s) => s.entries)) {
      const name = galleryName(entry.component, entry.variant, entry.state)
      expect(screen.getAllByText(name).length, name).toBeGreaterThan(0)
      expect(document.querySelector(`[data-testid="${galleryId(name)}"]`), name).not.toBeNull()
    }
  })

  it('labels the tokens with their tokens.ts names', () => {
    mount()
    expect(screen.getByText('colors.primary')).toBeTruthy()
    expect(screen.getByText('SPACING.xl = 16')).toBeTruthy()
    expect(screen.getByText('RADIUS.lg = 8')).toBeTruthy()
    expect(screen.getByText('TYPOGRAPHY.size.md = 14, TYPOGRAPHY.weight.regular = 500')).toBeTruthy()
    expect(screen.getByText('Tokens / Variant=colors, State=dark')).toBeTruthy()
  })

  it('offers a light and a dark theme', () => {
    mount()
    expect(screen.getAllByText('Light').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Dark').length).toBeGreaterThan(0)
  })
})
