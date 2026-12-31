/**
 * `dominevo-media-device` (planning#1762). OPTIONAL: `null` on web and on a binary built before the module existed.
 * An app's own screen reaches it through the host module of the same id (`src/plugins/host-modules.ts`).
 */
import { requireOptionalNativeModule } from 'expo'

import { createMediaDevice, type NativeMediaDevice } from './media-device'

export type { MediaDeviceApi, OutputChange, OutputKind, OutputSubscription } from './media-device'

export default createMediaDevice(requireOptionalNativeModule<NativeMediaDevice>('DominevoMediaDevice'))
