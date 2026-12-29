// @vitest-environment jsdom
/** The host on a phone: the page only while a photo is drawn, the camera only after the phone's own yes (planning#1665). */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LockedPageProps } from '../../components/locked-page/locked-page-props.js'
import { bytesToBase64 } from '../../lib/bytes-to-base64.js'
import { PHOTO_CLEAN } from './kit-photo-samples.js'

const ctl = vi.hoisted((): { page: LockedPageProps | null; granted: boolean; camera: object | null; asked: object[]; me: string | null; phone: boolean } => ({
  page: null, granted: true, camera: null, asked: [], me: 'anna', phone: true,
}))

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: { id: 'hub-a' } }) }))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ data: ctl.me === null ? undefined : { id: ctl.me } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../components/locked-page/LockedPage.js', () => ({
  LockedPage: (props: LockedPageProps) => {
    ctl.page = props
    return null
  },
}))
type DiskModule = typeof import('../kit-files-disk.js')
vi.mock('../kit-files-disk.js', async (load) => {
  const real = await load<DiskModule>()
  const kitPhotosDisk: DiskModule['kitPhotosDisk'] = (newId) => (ctl.phone ? real.kitPhotosDisk(newId) : null)
  return { ...real, kitPhotosDisk }
})
vi.mock('../kit-photo-pickers.js', () => ({ loadCamera: () => ctl.camera }))

import { ThemeProvider } from '../../theme/theme-provider.js'
import { resetTestFileSystem } from '../../testing/native-stubs/file-system.js'
import { kitFilesDisk } from '../kit-files-disk.js'
import { keepFilesOnlyOf } from '../kit-files-keeper.js'
import { createPhotoDesk } from '../kit-photo-desk.js'
import { kitPhotoStoreOf } from '../kit-photos.js'
import { KitPhotoHost } from '../KitPhotoHost.js'
import { fakeAiTimers } from './kit-ai-fake-timers.js'

const CameraView = React.forwardRef(function CameraView({ onCameraReady }: { readonly onCameraReady: () => void }, ref) {
  React.useImperativeHandle(ref, () => ({
    takePictureAsync: async (options: object) => {
      ctl.asked.push(options)
      return { uri: 'file:///cache/x.jpg', base64: bytesToBase64(PHOTO_CLEAN) }
    },
  }))
  React.useEffect(onCameraReady, [onCameraReady])
  return null
})

beforeEach(() => {
  Object.assign(ctl, { page: null, granted: true, asked: [], me: 'anna', phone: true, camera: { CameraView, Camera: { requestCameraPermissionsAsync: async () => ({ granted: ctl.granted }) } } })
})
afterEach(() => {
  cleanup()
  resetTestFileSystem()
})

const mounted = () => {
  const desk = createPhotoDesk(fakeAiTimers().timers)
  return { desk, view: render(React.createElement(ThemeProvider, null, React.createElement(KitPhotoHost, { desk }))) }
}

describe('the photo host', () => {
  it('draws nothing until a photo is there, and the page goes with it', async () => {
    const { desk } = mounted()
    expect(ctl.page).toBeNull()
    let result: Promise<unknown> = Promise.resolve()
    act(() => {
      result = desk.shrink(PHOTO_CLEAN, 'image/jpeg')
    })
    expect(ctl.page).not.toBeNull()
    act(() => ctl.page?.onBroken('the bundled page is missing', 'other'))
    expect(await result).toEqual({ ok: false, why: 'failed' })
    expect(desk.view().page).toBeNull()
  })

  it('a photo that ends the process of its page is too large', async () => {
    const { desk } = mounted()
    let result: Promise<unknown> = Promise.resolve()
    act(() => {
      result = desk.shrink(PHOTO_CLEAN, 'image/jpeg')
    })
    const sent: object[] = []
    act(() => {
      ctl.page?.onPort({ send: (message) => sent.push(message) })
      ctl.page?.onMessage(JSON.stringify({ t: 'ready' }))
    })
    const job = Reflect.get(sent[0] ?? {}, 'job')
    act(() => ctl.page?.onMessage(JSON.stringify({ t: 'taken', job })))
    act(() => ctl.page?.onBroken('the page process ended', 'process-ended'))
    expect(await result).toEqual({ ok: false, why: 'too-large' })
  })

  it('takes a photo and asks the phone not to write about it', async () => {
    const { desk } = mounted()
    let taken: Promise<unknown> = Promise.resolve()
    act(() => {
      taken = desk.capture()
    })
    // The button waits for the camera to say it is ready.
    await waitFor(() => {
      fireEvent.click(screen.getByTestId('kit-photo-take'))
      expect(ctl.asked).not.toEqual([])
    })
    expect(await taken).toEqual({ state: 'taken', photo: PHOTO_CLEAN })
    expect(ctl.asked).toEqual([expect.objectContaining({ exif: false })])
    await waitFor(() => expect(screen.queryByTestId('kit-photo-capture')).toBeNull())
  })

  it('shows no screen after a no of the phone, and none without a camera in the app', async () => {
    ctl.granted = false
    const { desk } = mounted()
    let answer: Promise<unknown> = Promise.resolve()
    act(() => {
      answer = desk.capture()
    })
    expect(await answer).toEqual({ state: 'permission-denied' })
    ctl.camera = null
    act(() => {
      answer = desk.capture()
    })
    expect(await answer).toEqual({ state: 'failed' })
    expect(screen.queryByTestId('kit-photo-capture')).toBeNull()
  })

  it('closes without a photo', async () => {
    const { desk } = mounted()
    let answer: Promise<unknown> = Promise.resolve()
    act(() => {
      answer = desk.capture()
    })
    fireEvent.click(await screen.findByTestId('kit-photo-close'))
    expect(await answer).toEqual({ state: 'closed' })
  })
})

describe('the photos when the person changes, with the host there', () => {
  const HUB = 'hub-a'
  const storeOf = (userId: string) => {
    const store = kitPhotoStoreOf({ serverId: HUB, userId }, 'chat')
    if (store === null) throw new Error('no store')
    return store
  }
  const added = async (): Promise<string> => {
    const stored = await storeOf('anna').add(PHOTO_CLEAN)
    if (!stored.ok) throw new Error(stored.reason)
    return stored.image.id
  }
  /** Who is signed in now, as the shell says it to the host. */
  const now = ({ desk, view }: ReturnType<typeof mounted>, me: string | null): void => {
    ctl.me = me
    view.rerender(React.createElement(ThemeProvider, null, React.createElement(KitPhotoHost, { desk })))
  }
  // Read without asking for the store of anybody else, which would end them by itself.
  const revoked: string[] = []
  beforeEach(() => {
    revoked.length = 0
    let count = 0
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:${String((count += 1))}`, revokeObjectURL: (uri: string) => void revoked.push(uri) }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['signs out', null],
    ['is another one', 'bruno'],
  ])('in a browser they are forgotten at once when the person %s', async (_name, next) => {
    ctl.phone = false
    const host = mounted()
    const id = await added()
    now(host, 'anna')
    expect(revoked).toEqual([])
    now(host, next)
    expect(revoked).toEqual(['blob:1'])
    expect(await storeOf('anna').find([id])).toEqual([{ id, state: 'gone' }])
  })

  it('on a phone they wait for the person after a sign-out, and go when somebody else signs in', async () => {
    const host = mounted()
    const id = await added()
    await storeOf('anna').keep([id])
    now(host, null)
    now(host, 'anna')
    expect(await storeOf('anna').bytes(id)).toEqual(PHOTO_CLEAN)
    now(host, null)
    // What a sign-in does before anything is drawn for the new person (`app/person-files.ts`).
    await keepFilesOnlyOf(kitFilesDisk(), HUB, 'bruno')
    now(host, 'bruno')
    expect(await storeOf('bruno').find([id])).toEqual([{ id, state: 'gone' }])
    await keepFilesOnlyOf(kitFilesDisk(), HUB, 'anna')
    now(host, 'anna')
    expect(await storeOf('anna').find([id])).toEqual([{ id, state: 'gone' }])
  })
})
