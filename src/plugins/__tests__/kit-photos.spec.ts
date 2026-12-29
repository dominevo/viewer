// @vitest-environment jsdom
/** Whose photos the engine reads: those of who is signed in where the chat goes (planning#1665). */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resetTestFileSystem } from '../../testing/native-stubs/file-system.js'
import { assistantPerson } from '../../store/assistant-settings.js'
import { aiHubLink, NO_AI_HUB_LINK } from '../kit-ai-hub-link.js'
import { kitPhotoSource, kitPhotoStoreOf, scopeOfPerson } from '../kit-photos.js'
import { PHOTO_CLEAN } from './kit-photo-samples.js'

type HubEngineModule = typeof import('../kit-ai-hub-engine.js')
const ctl = vi.hoisted((): { photos: unknown } => ({ photos: undefined }))
vi.mock('../kit-ai-hub-engine.js', async (load) => {
  const real = await load<HubEngineModule>()
  const createAiHubEngine: HubEngineModule['createAiHubEngine'] = (deps) => {
    ctl.photos = deps.photos
    return real.createAiHubEngine(deps)
  }
  return { ...real, createAiHubEngine }
})

const ANNA = { serverId: 'hub:a/1', userId: 'anna%' }
const signedIn = (scope: typeof ANNA | null): void =>
  aiHubLink.set(scope === null ? NO_AI_HUB_LINK : { client: {}, connected: true, person: assistantPerson(scope) })

afterEach(() => {
  signedIn(null)
  resetTestFileSystem()
})

describe('the photos of a chat', () => {
  it('are found for their person and for nobody else', async () => {
    const stored = await kitPhotoStoreOf(ANNA, 'chat')?.add(PHOTO_CLEAN)
    const id = stored?.ok === true ? stored.image.id : ''
    expect(await kitPhotoSource.bytes(id)).toBeNull()
    signedIn(ANNA)
    expect(await kitPhotoSource.bytes(id)).toEqual(PHOTO_CLEAN)
    expect(await kitPhotoSource.bytes('../../secret')).toBeNull()
    signedIn({ ...ANNA, userId: 'bruno' })
    expect(await kitPhotoSource.bytes(id)).toBeNull()
  })

  it('are what the engine of the shell reads: without it every photo would be refused', async () => {
    await import('../kit-ai-hub.js')
    expect(ctl.photos).toBe(kitPhotoSource)
  })

  it('know the hub and the user again from the one word of the person', () => {
    expect(scopeOfPerson(assistantPerson(ANNA))).toEqual(ANNA)
    for (const person of [null, '', 'a', 'a:', ':b', 'a:b:c', '%:b']) expect(scopeOfPerson(person)).toBeNull()
  })
})
