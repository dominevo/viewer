/**
 * What the person has under way, read from what already knows it: the audio registry, the Activity and `running-work`.
 * Two questions: may the background check of the apps hold the JS thread now (to compile a bundle), and would a restart cut something.
 */
import { audioOwners } from '../audio/audio-owners.js'
import { isWorkRunning } from '../lib/running-work.js'
import { useActivityStore } from './activity-instance.js'

/** What a restart would cut. An export is not here: the hub renders it, and its row is read back after the restart. */
export type RestartBlocker = 'call' | 'download' | 'job'

export function restartBlocker(): RestartBlocker | null {
  if (audioOwners.held().some((kind) => kind === 'call' || kind === 'intercom' || kind === 'walkie')) return 'call'
  if (isWorkRunning('download')) return 'download'
  // Its function lives in this runtime (`activity-store.ts`): a restart leaves it interrupted.
  if (useActivityStore.getState().items.some((item) => item.kind === 'job' && (item.state === 'queued' || item.state === 'running'))) return 'job'
  return null
}

/** Video on screen, a call, a clip, an export or a transfer: the background check leaves out the compile, and nothing else. */
export function isPersonBusy(): boolean {
  if (audioOwners.isBusy() || isWorkRunning('video') || restartBlocker() !== null) return true
  return useActivityStore.getState().items.some((item) => item.kind === 'export' && (item.state === 'queued' || item.state === 'rendering'))
}
