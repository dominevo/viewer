/**
 * Fills the app-group bucket snapshot the notification service extension reads for a push whose bucket look
 * (name, glyph, colour) was shrunk away to fit the size limit (planning#1042).
 */
import type { CapOutput } from '../../data/cap-types.js';

type BucketRow = CapOutput<'notificationBuckets', 'list'>['buckets'][number];

/** A hub row as read here: the look fields are optional so an answer that omits one passes through as absent. */
export type BucketRowLike = Pick<BucketRow, 'id' | 'name' | 'customName'> &
  Partial<Pick<BucketRow, 'glyph' | 'color'>>;

/** One bucket as the extension shows it (mirrors the push kit's `BucketCacheEntry`). */
export interface BucketCacheEntryLike {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly color?: string;
}

/** id -> name (the caller's own name wins over the bucket's), `glyph:<name>` and colour; a missing look stays absent. */
export function bucketCacheEntries(
  rows: readonly BucketRowLike[],
): BucketCacheEntryLike[] {
  const byId = new Map<string, BucketCacheEntryLike>();
  for (const row of rows) {
    const customName = row.customName ?? '';
    byId.set(row.id, {
      id: row.id,
      name: customName !== '' ? customName : row.name,
      ...(row.glyph === undefined ? {} : { icon: `glyph:${row.glyph}` }),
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
      await deps.write(bucketCacheEntries(answer.buckets));
    },
  };
}
