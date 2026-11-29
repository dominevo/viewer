// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import React from 'react'
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mountScreen } from '../../testing/mount.js'
import { WhatsNewModal } from '../WhatsNewModal.js'
import type { WhatsNewEntry } from '../whats-new.js'

const entry = (version: string, line: string): WhatsNewEntry => ({
  version,
  date: '2026-11-29',
  notes: { en: [line], it: [line] },
})
const RECENT = [entry('0.1.5', 'Fifth note'), entry('0.1.4', 'Fourth note'), entry('0.1.3', 'Third note')]

afterEach(cleanup)

describe('WhatsNewModal — one section per missed version', () => {
  it('renders every missed version with its own heading and lines, current first', () => {
    mountScreen(
      React.createElement(WhatsNewModal, { visible: true, latest: null, recent: RECENT, past: [], onClose: () => undefined }),
      {},
    )
    const text = document.body.textContent ?? ''
    for (const e of RECENT) {
      expect(text).toContain(e.version)
      expect(text).toContain(e.notes.en[0]!)
    }
    expect(text.indexOf('0.1.5')).toBeLessThan(text.indexOf('0.1.4'))
    expect(text.indexOf('0.1.4')).toBeLessThan(text.indexOf('0.1.3'))
    expect(document.body.querySelectorAll('[data-testid^="whats-new-section-"]')).toHaveLength(3)
  })

  it('keeps the content inside a scroll view in the existing card', () => {
    const src = readFileSync('src/app/WhatsNewModal.tsx', 'utf8')
    expect(src).toContain('<ScrollView')
    expect(src).toContain('<SheetModal')
  })
})
