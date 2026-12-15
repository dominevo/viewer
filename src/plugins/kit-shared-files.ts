/**
 * `useKitSharedFiles` — the files a person sent to an app from the system share sheet (host API 15, planning#1264).
 *
 * The viewer's "Send to…" sheet opens the app at its `acceptsFiles.route` with `?share=<inboxId>`
 * (`useKitLaunchParams().share`); the app passes that id here. The handles are the SAME kind `useKitFileUpload`'s
 * `uploadFile` and `release` take, so the upload code is the one that handles a picked file. The inbox folder is
 * deleted when its last handle is released, and any inbox older than 24 h is swept when the app starts.
 */
import { useEffect, useState } from 'react'

import { log } from '../lib/logger.js'
import { createInboxTracker } from '../share/inbox-tracker.js'
import { deleteInbox, readInbox } from '../share/share-inbox.js'
import { adoptNativeFile, onKitFileReleased, type KitPickedFile } from './kit-file-upload.js'

export type KitSharedFilesStatus = 'loading' | 'ready' | 'gone'

export interface KitSharedFiles {
  readonly files: readonly KitPickedFile[]
  /** `gone`: the inbox does not exist any more (released, swept after 24 h, or never written). */
  readonly status: KitSharedFilesStatus
}

const tracker = createInboxTracker()
/** One adoption per inbox: a second mount gets the same handles, not a second set. */
const adopted = new Map<string, Promise<readonly KitPickedFile[]>>()

onKitFileReleased((handle) => {
  const emptied = tracker.release(handle)
  if (emptied === null) return
  adopted.delete(emptied)
  void deleteInbox(emptied)
})

/** Test seam: forget every inbox this process adopted. */
export function resetKitSharedFiles(): void {
  adopted.clear()
  tracker.clear()
}

/** Reads the inbox and turns each file into an upload handle. `[]` when the inbox is gone. */
export function adoptSharedInbox(inboxId: string): Promise<readonly KitPickedFile[]> {
  const known = adopted.get(inboxId)
  // The cache holds the first read; a handle released since then is a deleted file and is not offered again.
  if (known !== undefined) return known.then((files) => files.filter((file) => tracker.live(file.handle)))
  const pending = readInbox(inboxId)
    .then((inbox) => {
      if (inbox === null) {
        adopted.delete(inboxId)
        return []
      }
      const files = inbox.map((file) => adoptNativeFile({ uri: file.uri, name: file.name, size: file.size, mimeType: file.mimeType }))
      tracker.track(inboxId, files.map((file) => file.handle))
      return files
    })
    .catch((error: unknown) => {
      log.warn('kit-shared-files', 'read failed', { inboxId, error: error instanceof Error ? error.message : String(error) })
      adopted.delete(inboxId)
      return []
    })
  adopted.set(inboxId, pending)
  return pending
}

const NONE: KitSharedFiles = { files: [], status: 'gone' }
const LOADING: KitSharedFiles = { files: [], status: 'loading' }

interface Settled {
  readonly inboxId: string
  readonly result: KitSharedFiles
}

/** A `null` id (no share in this launch) is `gone`, with no files. */
export function useKitSharedFiles(inboxId: string | null): KitSharedFiles {
  const [settled, setSettled] = useState<Settled | null>(null)
  useEffect(() => {
    if (inboxId === null) return undefined
    let cancelled = false
    void adoptSharedInbox(inboxId).then((files) => {
      if (!cancelled) setSettled({ inboxId, result: files.length === 0 ? NONE : { files, status: 'ready' } })
    })
    return () => {
      cancelled = true
    }
  }, [inboxId])
  if (inboxId === null) return NONE
  return settled?.inboxId === inboxId ? settled.result : LOADING
}
