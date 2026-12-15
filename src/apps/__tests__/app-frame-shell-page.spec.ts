/**
 * @vitest-environment jsdom
 *
 * A framed web app stays mounted under a shell page (planning#1267) and must not answer Back there: the Android hardware
 * button and the strip's Back belong to the page on top.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { mountScreen } from '../../testing/mount.js'

const rn = vi.hoisted(() => ({ handlers: [] as Array<() => boolean> }))
vi.mock('react-native', async (orig) => {
  const m = await orig<Record<string, unknown>>()
  return {
    ...m,
    Platform: { ...(m['Platform'] as object), OS: 'android' },
    BackHandler: {
      addEventListener: (_e: string, h: () => boolean) => {
        rn.handlers.push(h)
        return { remove: () => void rn.handlers.splice(rn.handlers.indexOf(h), 1) }
      },
    },
  }
})

import { AppFrame } from '../AppFrame.js'

const mount = (pathname: string) =>
  mountScreen(React.createElement(AppFrame, { uri: 'http://hub/app/', appId: 'x', reloadKey: 0, testID: 'f' } as never), { pathname })

beforeEach(() => {
  rn.handlers.length = 0
})
afterEach(cleanup)

describe('a framed app under a shell page', () => {
  it('answers the Android back button while shown', () => {
    mount('/cameras')
    expect(rn.handlers).toHaveLength(1)
  })

  it('registers no Android back handler under /general-settings or /account', () => {
    mount('/general-settings')
    expect(rn.handlers).toHaveLength(0)
    cleanup()
    mount('/account')
    expect(rn.handlers).toHaveLength(0)
  })
})
