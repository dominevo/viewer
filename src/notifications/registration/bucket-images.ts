/**
 * The bucket images the notification extensions draw (planning#1233): the hub stores one normalised PNG per bucket
 * and names it by a content hash; the app downloads the ones it does not have into the app group on every bucket
 * sync and drops the ones no bucket names any more. A push carries `asset:<hash12>` and the extension reads the file.
 */

const HASH = /^[0-9a-f]{12}$/;

/** A bucket row as the sync reads it: the image is optional (a hub without bucket images omits it). */
export interface BucketImageRow {
  readonly image?: { readonly hash: string } | null;
}

/** The 12-hex content hash the wire and the file name use, or null for a row with no usable image. */
export function bucketImageHash(row: BucketImageRow): string | null {
  const full = row.image?.hash.toLowerCase() ?? '';
  const hash = full.slice(0, 12);
  return HASH.test(hash) ? hash : null;
}

export interface BucketImageSyncDeps {
  /** Hashes already on the device. */
  readonly local: () => Promise<readonly string[]>;
  /** The PNG as base64, or null when the hub has no such image (or did not answer). */
  readonly download: (hash: string) => Promise<string | null>;
  readonly write: (hash: string, base64: string) => Promise<void>;
  /** Removes every stored image not in `keep`. */
  readonly prune: (keep: readonly string[]) => Promise<void>;
  readonly onWarn: (message: string) => void;
}

/**
 * Brings the device's images in line with the hub's buckets and returns the hashes now on the device: only those
 * may be named as `asset:` in the extension's snapshot, so a bucket whose image did not arrive keeps its glyph.
 * Never throws: a failed download is a warning and that bucket falls back.
 */
export async function syncBucketImages(
  rows: readonly BucketImageRow[],
  deps: BucketImageSyncDeps,
): Promise<ReadonlySet<string>> {
  const wanted = new Set<string>();
  for (const row of rows) {
    const hash = bucketImageHash(row);
    if (hash !== null) wanted.add(hash);
  }
  const have = new Set<string>();
  try {
    for (const hash of await deps.local()) have.add(hash);
  } catch (error) {
    deps.onWarn(`bucket images: local list failed (${String(error)})`);
  }
  const present = new Set<string>();
  for (const hash of wanted) {
    if (have.has(hash)) {
      present.add(hash);
      continue;
    }
    try {
      const base64 = await deps.download(hash);
      if (base64 === null) {
        deps.onWarn(`bucket images: ${hash} not available on the hub`);
        continue;
      }
      await deps.write(hash, base64);
      present.add(hash);
    } catch (error) {
      deps.onWarn(`bucket images: ${hash} failed (${String(error)})`);
    }
  }
  try {
    await deps.prune([...wanted]);
  } catch (error) {
    deps.onWarn(`bucket images: prune failed (${String(error)})`);
  }
  return present;
}
