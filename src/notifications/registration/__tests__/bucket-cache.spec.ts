import { describe, expect, it, vi } from 'vitest';
import {
  bucketCacheEntries,
  createBucketCacheRefresher,
  type BucketRowLike,
} from '../bucket-cache.js';

const row = (over: Partial<BucketRowLike> & { id: string }): BucketRowLike => ({
  name: 'Front',
  customName: null,
  glyph: 'door',
  color: '#112233',
  ...over,
});

describe('bucketCacheEntries', () => {
  it('the caller own name wins; glyph and colour go out as on the wire', () => {
    expect(
      bucketCacheEntries([row({ id: 'a', customName: 'My front' })]),
    ).toEqual([
      { id: 'a', name: 'My front', icon: 'glyph:door', color: '#112233' },
    ]);
    expect(bucketCacheEntries([row({ id: 'b' })])[0]?.name).toBe('Front');
  });

  it('a missing glyph or colour stays absent', () => {
    const [entry] = bucketCacheEntries([
      { id: 'c', name: 'Bare', customName: null },
    ]);
    expect(entry).toEqual({ id: 'c', name: 'Bare' });
    expect('icon' in (entry ?? {})).toBe(false);
    expect('color' in (entry ?? {})).toBe(false);
  });

  it('one entry per id', () => {
    expect(
      bucketCacheEntries([
        row({ id: 'a', name: 'One' }),
        row({ id: 'a', name: 'Two' }),
      ]),
    ).toHaveLength(1);
  });
});

describe('bucket cache refresher', () => {
  it('writes the mapped snapshot once per successful pass', async () => {
    const write = vi.fn(async () => undefined);
    const r = createBucketCacheRefresher({
      list: async () => ({ buckets: [row({ id: 'a' })] }),
      write,
      onWarn: vi.fn(),
    });
    await r.refresh();
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith([
      { id: 'a', name: 'Front', icon: 'glyph:door', color: '#112233' },
    ]);
  });

  it('a failed or absent list writes nothing and warns once', async () => {
    const write = vi.fn(async () => undefined);
    const onWarn = vi.fn();
    let mode: 'null' | 'throw' = 'null';
    const r = createBucketCacheRefresher({
      list: async () => {
        if (mode === 'throw') throw new Error('offline');
        return null;
      },
      write,
      onWarn,
    });
    await r.refresh();
    mode = 'throw';
    await r.refresh();
    expect(write).not.toHaveBeenCalled();
    expect(onWarn).toHaveBeenCalledTimes(1);
  });
});
