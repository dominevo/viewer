/**
 * kit-network-model — what an app may know of the phone's link: its kind, nothing more. Signal strength and cellular
 * generation stay with the viewer (they are platform-dependent and permission-sensitive).
 */
import type { HostNetworkKind, HostNetworkStatus } from '../data/host-network.js'

export interface KitNetwork {
  readonly kind: HostNetworkKind
}

export function toKitNetwork(status: HostNetworkStatus | null): KitNetwork | null {
  return status === null ? null : { kind: status.kind }
}
