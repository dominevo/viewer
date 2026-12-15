import { describe, expect, it, vi } from 'vitest';
import {
  bucketCacheEntries,
  createBucketCacheRefresher,
  type BucketRowLike,
} from '../bucket-cache.js';
import { createBucketImageDownloader } from '../bucket-image-download.js';
import { syncBucketImages, type BucketImageSyncDeps } from '../bucket-images.js';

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

describe('bucket images', () => {
  const hash = 'abcdef012345';
  const withImage = (over: Partial<BucketRowLike> = {}) =>
    row({ id: 'a', glyph: 'star', image: { hash: `${hash}ffff0000` }, ...over });

  it('names the asset only when the image is on the device, else the glyph', () => {
    expect(bucketCacheEntries([withImage()], new Set([hash]))[0]?.icon).toBe(
      `asset:${hash}`,
    );
    expect(bucketCacheEntries([withImage()], new Set())[0]?.icon).toBe(
      'glyph:star',
    );
    expect(bucketCacheEntries([withImage()])[0]?.icon).toBe('glyph:star');
  });

  it('a malformed hash is no image', () => {
    const entry = bucketCacheEntries(
      [withImage({ image: { hash: 'NOT-HEX-xxxxxx' } })],
      new Set(['NOT-HEX-xxxx']),
    )[0];
    expect(entry?.icon).toBe('glyph:star');
  });

  const deps = (over: Partial<BucketImageSyncDeps> = {}): BucketImageSyncDeps => ({
    local: async () => [],
    download: async () => 'UE5H',
    write: async () => {},
    prune: async () => {},
    onWarn: () => {},
    ...over,
  });

  it('downloads only what the device lacks and prunes to what buckets name', async () => {
    const download = vi.fn(async () => 'UE5H');
    const write = vi.fn(async () => {});
    const prune = vi.fn(async () => {});
    const other = 'aaaaaaaaaaaa';
    const present = await syncBucketImages(
      [withImage(), row({ id: 'b', image: { hash: other } })],
      deps({ local: async () => [other, 'zzzzzzzzzzzz'], download, write, prune }),
    );
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(hash);
    expect(write).toHaveBeenCalledWith(hash, 'UE5H');
    expect(prune).toHaveBeenCalledWith([hash, other]);
    expect(present).toEqual(new Set([hash, other]));
  });

  it('a failed or missing download leaves that bucket on its glyph and never throws', async () => {
    const onWarn = vi.fn();
    const present = await syncBucketImages(
      [withImage()],
      deps({
        download: async () => {
          throw new Error('offline');
        },
        onWarn,
      }),
    );
    expect(present.size).toBe(0);
    expect(onWarn).toHaveBeenCalled();
    const none = await syncBucketImages([withImage()], deps({ download: async () => null }));
    expect(none.size).toBe(0);
  });

  it('the refresher writes asset icons for the images it holds', async () => {
    const write = vi.fn(async () => {});
    const r = createBucketCacheRefresher({
      list: async () => ({ buckets: [withImage()] }),
      write,
      images: deps(),
      onWarn: () => {},
    });
    await r.refresh();
    expect(write).toHaveBeenCalledWith([
      expect.objectContaining({ icon: `asset:${hash}` }),
    ]);
  });
});

describe('bucket image download through the hub session', () => {
  const hash = 'abcdef012345';
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const answer = (status: number) => ({
    status,
    arrayBuffer: async () => png.buffer as ArrayBuffer,
  });
  const make = (status: number) => {
    const fetchMock = vi.fn(async () => answer(status));
    const onWarn = vi.fn();
    const download = createBucketImageDownloader({
      session: () => ({ serverUrl: 'https://hub.example/', token: 'tok' }),
      fetch: fetchMock,
      onWarn,
    });
    return { fetchMock, onWarn, download };
  };
  const rows = [row({ id: 'a', glyph: 'star', image: { hash } })];

  it('carries the bearer to the bucket-asset route', async () => {
    const { fetchMock, download } = make(200);
    expect(await download(hash)).toBe(btoa('\x89PNG'));
    expect(fetchMock).toHaveBeenCalledWith(
      `https://hub.example/addon/provider-personal-devices/bucket-asset/${hash}`,
      { headers: { Authorization: 'Bearer tok' } },
    );
  });

  it('404 leaves the glyph', async () => {
    const { download, onWarn } = make(404);
    const write = vi.fn(async () => {});
    const refresher = createBucketCacheRefresher({
      list: async () => ({ buckets: rows }),
      write,
      images: { local: async () => [], download, write: async () => {}, prune: async () => {} },
      onWarn,
    });
    await refresher.refresh();
    expect(write).toHaveBeenCalledWith([expect.objectContaining({ icon: 'glyph:star' })]);
  });

  it('401 leaves the glyph and logs', async () => {
    const { download, onWarn } = make(401);
    const write = vi.fn(async () => {});
    const refresher = createBucketCacheRefresher({
      list: async () => ({ buckets: rows }),
      write,
      images: { local: async () => [], download, write: async () => {}, prune: async () => {} },
      onWarn,
    });
    await refresher.refresh();
    expect(write).toHaveBeenCalledWith([expect.objectContaining({ icon: 'glyph:star' })]);
    expect(onWarn).toHaveBeenCalledWith(expect.stringContaining('401'));
  });

  it('success stores the image, then emits the asset icon', async () => {
    const { download } = make(200);
    const order: string[] = [];
    const refresher = createBucketCacheRefresher({
      list: async () => ({ buckets: rows }),
      write: async (entries) => {
        order.push(`cache:${entries[0]?.icon}`);
      },
      images: {
        local: async () => [],
        download,
        write: async (h) => {
          order.push(`image:${h}`);
        },
        prune: async () => {},
      },
      onWarn: () => {},
    });
    await refresher.refresh();
    expect(order).toEqual([`image:${hash}`, `cache:asset:${hash}`]);
  });
});
