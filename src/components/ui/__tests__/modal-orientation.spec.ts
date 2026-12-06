/**
 * @vitest-environment jsdom
 *
 * #941 — a RN `<Modal>` without `supportedOrientations` forces iOS to portrait, so opening a player
 * menu in landscape rotated the app. Every sheet opens through SheetModal, so the Modal it renders
 * must keep landscape allowed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { Text } from 'react-native'

const seen = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }))

vi.mock('react-native', async (orig) => {
  const actual = await orig<Record<string, unknown>>()
  return {
    ...actual,
    Modal: (props: Record<string, unknown>) => {
      seen.props.push(props)
      return props['children'] ?? null
    },
  }
})

import { SheetModal } from '../SheetModal.js'
import { MODAL_ORIENTATIONS } from '../modal-orientations.js'
import { setTestPlatform } from '../../../testing/platform-control.js'

afterEach(() => {
  cleanup()
  seen.props.length = 0
  setTestPlatform('ios')
})

describe('SheetModal keeps landscape allowed', () => {
  it('passes supportedOrientations including every landscape orientation to its Modal', () => {
    setTestPlatform('ios')
    render(createElement(SheetModal, { visible: true, onClose: () => undefined, children: createElement(Text, null, 'x') }))
    const orientations = seen.props.at(-1)?.['supportedOrientations']
    expect(orientations).toEqual([...MODAL_ORIENTATIONS])
    expect(orientations).toEqual(expect.arrayContaining(['portrait', 'landscape', 'landscape-left', 'landscape-right']))
  })
})
