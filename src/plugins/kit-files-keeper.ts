/**
 * kit-files-keeper — the apps' files follow the person (planning#1665). Pure over `KitFilesDeps`.
 *
 * The folders are named by the user, so what goes is decided by the NAME on disk and not by a memory of who left: a
 * removal that failed is found again by the next call. Each call first says whose the hub is now (`holders`), then takes
 * the hub's turn: a write under way ends before its folder goes, and one that waited behind is refused, so neither puts
 * the folder back. Both throw when something could not be deleted.
 */
import { diskName, kitFilesHubDir, type KitFilesDeps } from './kit-files-model.js'

/** `userId` is signed in on the hub: everybody else's folder there goes, his is not touched. */
export async function keepFilesOnlyOf(deps: KitFilesDeps, serverId: string, userId: string): Promise<void> {
  const { fs, root, mutex, holders } = deps
  if (fs === null || root === null) return
  holders.set(serverId, userId)
  const dir = kitFilesHubDir(root, serverId)
  await mutex.run(dir, async () => {
    let failure: unknown = null
    for (const entry of (await fs.list(dir)) ?? []) {
      // Read each time: a sign-in may have come while the others were deleted.
      if (entry === diskName(holders.of(serverId) ?? userId, false)) continue
      try {
        await fs.remove(`${dir}${entry}`)
      } catch (error) {
        failure = error
      }
    }
    if (failure !== null) throw failure
  })
}

/** The hub is not on this device any more: its folder goes, unless somebody has signed in there meanwhile. */
export async function dropHubFiles(deps: KitFilesDeps, serverId: string): Promise<void> {
  const { fs, root, mutex, holders } = deps
  if (fs === null || root === null) return
  holders.set(serverId, null)
  const dir = kitFilesHubDir(root, serverId)
  await mutex.run(dir, async () => {
    if (holders.of(serverId) === null) await fs.remove(dir)
  })
}
