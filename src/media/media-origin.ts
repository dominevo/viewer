/**
 * media-origin — which hub address the media data plane (`playPath`, `posterPath`) is resolved
 * against: the generic election (`connection/role-origin.ts`) bound to the media role.
 */
import { resolveRoleOrigin, ROLE_DEADLINE_MS, ROLE_RACE_TIMEOUT_MS, type RoleOrigin, type RoleOriginDeps, type RoleOriginReason } from '../connection/role-origin.js'

export { fetchRoleEndpoints, raceDeps, type RoleEndpointsAnswer } from '../connection/role-origin.js'

export const MEDIA_ROLE_ID = 'media-library:media'
export const MEDIA_RACE_TIMEOUT_MS = ROLE_RACE_TIMEOUT_MS
export const MEDIA_ROLE_DEADLINE_MS = ROLE_DEADLINE_MS

export type MediaOriginReason = RoleOriginReason
export type MediaOrigin = RoleOrigin
export type MediaOriginDeps = RoleOriginDeps

export function resolveMediaOrigin(serverUrl: string, deps: MediaOriginDeps): Promise<MediaOrigin> {
  return resolveRoleOrigin(MEDIA_ROLE_ID, serverUrl, deps)
}
