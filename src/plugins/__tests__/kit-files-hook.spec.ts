/**
 * @vitest-environment jsdom
 *
 * `useKitFiles` wiring: the scope is the hub's `server.id` plus the signed-in `me.id`; none until both are
 * known, and the web build has no file system. The files go under the document directory, not the cache.
 */
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resetTestFileSystem, readDirectoryAsync, cacheDirectory } from '../../testing/native-stubs/file-system.js'

const ctl = vi.hoisted(() => ({ server: null as { id: string } | null, me: undefined as { id: string } | undefined, os: 'ios' }))

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: ctl.server }) }))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ data: ctl.me }) }))
vi.mock('react-native', async (original) => {
  const actual = await original<Record<string, unknown>>()
  return { ...actual, Platform: { ...(actual.Platform as object), get OS() { return ctl.os } } }
})

import { useKitFiles } from '../kit-files.js'

afterEach(() => {
  cleanup()
  ctl.server = null
  ctl.me = undefined
  ctl.os = 'ios'
  resetTestFileSystem()
})

describe('useKitFiles hook', () => {
  it('is unavailable until BOTH the hub and the user are known', async () => {
    ctl.server = { id: 'hub-a' }
    const view = renderHook(() => useKitFiles('lessons'))
    expect(view.result.current.availability).toEqual({ available: false, why: 'no-scope' })
    expect(await view.result.current.write('a', 'x')).toEqual({ ok: false, reason: 'unavailable', why: 'no-scope' })
    ctl.me = { id: 'u1' }
    view.rerender()
    expect(view.result.current.availability).toMatchObject({ available: true })
  })

  it('writes and reads through the real adapter under the document directory, one folder per scope', async () => {
    ctl.server = { id: 'hub-a' }
    ctl.me = { id: 'u1' }
    const view = renderHook(() => useKitFiles('lessons'))
    expect(await view.result.current.write('Lesson 1.txt', 'ciao è')).toEqual({ ok: true, bytes: 7 })
    expect(await view.result.current.read('Lesson 1.txt')).toEqual({ ok: true, text: 'ciao è', bytes: 7 })
    expect(await view.result.current.list()).toEqual({ ok: true, files: [{ name: 'Lesson 1.txt', bytes: 7 }] })
    expect(await readDirectoryAsync('file:///test/kit-files/hub-a/u1/lessons/')).toEqual(['$4cesson$201.txt'])
    expect(await readDirectoryAsync(cacheDirectory)).toEqual([])
    ctl.me = { id: 'u2' }
    view.rerender()
    expect(await view.result.current.read('Lesson 1.txt')).toEqual({ ok: false, reason: 'not-found' })
  })

  it('reports the web build as having no file system', () => {
    ctl.server = { id: 'hub-a' }
    ctl.me = { id: 'u1' }
    ctl.os = 'web'
    const view = renderHook(() => useKitFiles('lessons'))
    expect(view.result.current.availability).toEqual({ available: false, why: 'no-file-system' })
  })
})
