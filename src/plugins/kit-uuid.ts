/** A UUID, also where the runtime has no ready one (`kit-ai-request-id.ts`). Never throws. */
import * as ExpoCrypto from 'expo-crypto'

import { aiRequestId } from './kit-ai-request-id.js'

export function newUuid(): string {
  return aiRequestId({
    // The module's own first; on the web it is the browser's, which a page on an insecure origin does not have.
    uuids: [() => ExpoCrypto.randomUUID(), () => globalThis.crypto.randomUUID()],
    fills: [(bytes) => ExpoCrypto.getRandomValues(bytes), (bytes) => globalThis.crypto.getRandomValues(bytes)],
    random: Math.random,
  }).toLowerCase()
}
