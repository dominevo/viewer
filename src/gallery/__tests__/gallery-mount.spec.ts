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
import { registerCameraContributions } from '../../cameras/contributions.js'
import { contributed } from '../../shell/contributions.js'
import { gallerySections } from '../gallery-registry.js'
import { galleryId, galleryName, groupByComponent } from '../gallery-naming.js'
import { tokenEntries } from '../TokensBlocks.js'

afterEach(cleanup)

registerCameraContributions()
const GALLERY_ENTRIES = gallerySections(contributed('playerSamples')).flatMap((s) => s.entries)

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
    for (const entry of GALLERY_ENTRIES) {
      const name = galleryName(entry.component, entry.variant, entry.state)
      expect(screen.getAllByText(name).length, name).toBeGreaterThan(0)
      expect(document.querySelector(`[data-testid="${galleryId(name)}"]`), name).not.toBeNull()
    }
  })

  it('draws every block, those another app registered included: none falls back to not available', async () => {
    mount()
    await vi.waitFor(() => {
      for (const entry of GALLERY_ENTRIES.filter((e) => e.file.startsWith('src/components/camera/'))) {
        const name = galleryName(entry.component, entry.variant, entry.state)
        const block = document.querySelector(`[data-testid="${galleryId(name)}"]`)
        expect(block?.querySelector('[role="progressbar"]'), name).toBeNull()
        expect(block?.querySelectorAll('*').length, name).toBeGreaterThan(5)
      }
    }, { timeout: 20_000 })
    expect(screen.queryByText(/^Not available/)).toBeNull()
  }, 30_000)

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

  it('names every variant frame and every component frame for the design file (data-figma-name)', () => {
    mount()
    const entries = [...GALLERY_ENTRIES, ...tokenEntries('dark')]
    for (const entry of entries) {
      const name = galleryName(entry.component, entry.variant, entry.state)
      const frame = document.querySelector(`[data-testid="${galleryId(name)}"]`)
      expect(frame?.getAttribute('data-figma-name'), name).toBe(name)
      // the value is exactly the visible label
      expect(frame?.textContent?.startsWith(name), name).toBe(true)
    }
    for (const group of groupByComponent(entries)) {
      const frames = [...document.querySelectorAll(`[data-figma-name="${group.component}"]`)]
      expect(frames.length, group.component).toBeGreaterThan(0)
      const variants = group.entries.map((e) => galleryId(galleryName(e.component, e.variant, e.state)))
      for (const id of variants) expect(frames.some((f) => f.querySelector(`[data-testid="${id}"]`)), id).toBe(true)
    }
    const all = [...document.querySelectorAll('[data-figma-name]')]
    expect(all.length).toBe(entries.length + new Set(entries.map((e) => e.component)).size)
  })
})
