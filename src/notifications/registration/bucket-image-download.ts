/**
 * Fetches one bucket image from the connected hub with the ordinary session bearer (planning#1233). Foreground only:
 * the caller is the bucket sync, which runs while the app is connected. 200 is an immutable PNG named by its hash.
 */

/** The connected hub's address and live session token, or null while not connected. */
export interface HubHttpSession {
  readonly serverUrl: string;
  readonly token: string;
}

export interface BucketImageDownloadDeps {
  readonly session: () => HubHttpSession | null;
  readonly fetch: (
    url: string,
    init: { headers: Record<string, string> },
  ) => Promise<{ status: number; arrayBuffer: () => Promise<ArrayBuffer> }>;
  readonly onWarn: (message: string) => void;
}

export const BUCKET_ASSET_PATH = '/addon/provider-personal-devices/bucket-asset';

export function bucketAssetUrl(serverUrl: string, hash: string): string {
  return `${serverUrl.replace(/\/+$/, '')}${BUCKET_ASSET_PATH}/${hash}`;
}

/** Base64 of the bytes, in chunks so a large array never overflows the argument list. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** The PNG as base64, or null when the hub has none (404), refused the session (401, logged) or did not answer. */
export function createBucketImageDownloader(
  deps: BucketImageDownloadDeps,
): (hash: string) => Promise<string | null> {
  return async (hash) => {
    const session = deps.session();
    if (session === null) return null;
    const response = await deps.fetch(bucketAssetUrl(session.serverUrl, hash), {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (response.status === 200) {
      return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
    }
    if (response.status === 401) {
      deps.onWarn(`bucket image ${hash}: the hub refused the session (401)`);
    }
    return null;
  };
}
