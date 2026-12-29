/**
 * kit-photos — whose photos, and where on this platform (planning#1665): files on a phone, the memory of the page in a
 * browser. Free of React: the AI engine reads the photos of a chat through `kitPhotoSource`.
 */
import { assistantPerson } from '../store/assistant-settings.js'
import type { AiChatPhotoSource } from './kit-ai-hub-chat.js'
import { aiHubLink } from './kit-ai-hub-link.js'
import { kitPhotosDisk } from './kit-files-disk.js'
import type { KitFilesScope } from './kit-files-model.js'
import { createKitPhotoMemory, createKitPhotoStore, parsePhotoId, type KitPhotoStore } from './kit-photos-model.js'
import { newUuid } from './kit-uuid.js'

const memory = createKitPhotoMemory({
  newId: newUuid,
  open: (bytes) => URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })),
  close: (uri) => URL.revokeObjectURL(uri),
})

/** `namespace` as `photoNamespace` writes it. `null`: nobody is signed in. */
export function kitPhotoStoreOf(scope: KitFilesScope | null, namespace: string): KitPhotoStore | null {
  const disk = kitPhotosDisk(newUuid)
  if (disk === null) return memory.of(scope === null ? null : assistantPerson(scope), namespace)
  return scope === null ? null : createKitPhotoStore(disk, scope, namespace)
}

/** `assistantPerson`, taken apart again. `null`: it names nobody. */
export function scopeOfPerson(person: string | null): KitFilesScope | null {
  const parts = person?.split(':') ?? []
  if (parts.length !== 2) return null
  try {
    const [serverId = '', userId = ''] = parts.map(decodeURIComponent)
    return serverId === '' || userId === '' ? null : { serverId, userId }
  } catch {
    return null
  }
}

/** The photos of who is signed in where the chat goes, and of nobody else: an id of another person finds nothing. */
export const kitPhotoSource: AiChatPhotoSource = {
  async bytes(id) {
    const name = parsePhotoId(id)
    const scope = scopeOfPerson(aiHubLink.current().person)
    if (name === null || scope === null) return null
    return (await kitPhotoStoreOf(scope, name.namespace)?.bytes(id)) ?? null
  },
}
