/**
 * Fills the app-group bucket snapshot the notification service extension reads for a push whose bucket look
 * (name, glyph, colour) was shrunk away to fit the size limit (planning#1042).
 */
import type { CapOutput } from '../../data/cap-types.js';
import {
  bucketImageHash,
  syncBucketImages,
  type BucketImageRow,
  type BucketImageSyncDeps,
} from './bucket-images.js';

type BucketRow = CapOutput<'notificationBuckets', 'list'>['buckets'][number];

/** A hub row as read here: the look fields are optional so an answer that omits one passes through as absent. */
export type BucketRowLike = Pick<BucketRow, 'id' | 'name' | 'customName'> &
  Partial<Pick<BucketRow, 'glyph' | 'color'>> &
  BucketImageRow;

/** One bucket as the extension shows it (mirrors the push kit's `BucketCacheEntry`). */
export interface BucketCacheEntryLike {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly color?: string;
}

/**
 * id -> name (the caller's own name wins over the bucket's), icon and colour; a missing look stays absent. The icon is
 * `asset:<hash12>` when the bucket's image is on the device (`present`), else `glyph:<name>`.
 */
export function bucketCacheEntries(
  rows: readonly BucketRowLike[],
  present: ReadonlySet<string> = new Set(),
): BucketCacheEntryLike[] {
  const byId = new Map<string, BucketCacheEntryLike>();
  for (const row of rows) {
    const customName = row.customName ?? '';
    const hash = bucketImageHash(row);
    const icon =
      hash !== null && present.has(hash)
        ? `asset:${hash}`
        : row.glyph === undefined
          ? undefined
          : `glyph:${row.glyph}`;
    byId.set(row.id, {
      id: row.id,
      name: customName !== '' ? customName : row.name,
      ...(icon === undefined ? {} : { icon }),
      ...(row.color === undefined || row.color === ''
        ? {}
        : { color: row.color }),
    });
  }
  return [...byId.values()];
}

export interface BucketCacheRefresherDeps {
  /** The connected hub's bucket list, or null when it did not answer (older hub, cap absent, offline, no hub). */
  readonly list: () => Promise<{
    readonly buckets: readonly BucketRowLike[];
  } | null>;
  readonly write: (entries: BucketCacheEntryLike[]) => Promise<void>;
  /** Where the bucket images live on the device; absent on a binary or platform without them. */
  readonly images?: Omit<BucketImageSyncDeps, 'onWarn'>;
  readonly onWarn: (message: string) => void;
}

export interface BucketCacheRefresher {
  /** Writes the snapshot when the hub answered; otherwise writes nothing and keeps the previous one. Never throws. */
  refresh(): Promise<void>;
}

export function createBucketCacheRefresher(
  deps: BucketCacheRefresherDeps,
): BucketCacheRefresher {
  let warned = false;
  return {
    async refresh() {
      let answer: Awaited<ReturnType<BucketCacheRefresherDeps['list']>> = null;
      try {
        answer = await deps.list();
      } catch {
        answer = null;
      }
      if (answer === null) {
        // once per streak of misses: a hub without the cap would otherwise log on every foreground
        if (!warned)
          deps.onWarn(
            'bucket list unavailable, the bucket cache keeps its previous snapshot',
          );
        warned = true;
        return;
      }
      warned = false;
      const present =
        deps.images === undefined
          ? new Set<string>()
          : await syncBucketImages(answer.buckets, {
              ...deps.images,
              onWarn: deps.onWarn,
            });
      await deps.write(bucketCacheEntries(answer.buckets, present));
    },
  };
}
