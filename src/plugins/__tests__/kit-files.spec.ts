import { describe, expect, it } from 'vitest'

import {
  createKitFiles,
  diskName,
  fromDiskName,
  KeyedMutex,
  KitFilesHolders,
  KIT_FILE_MAX_BYTES,
  KIT_FILES_MAX_COUNT,
  KIT_FILES_MAX_TOTAL_BYTES,
  utf8ByteLength,
  type KitFiles,
  type KitFilesScope,
} from '../kit-files-model.js'
import { createFakeFs, diskEntries, type FakeFs } from './kit-files-fake-fs.js'

const SCOPE: KitFilesScope = { serverId: 'hub-a', userId: 'u1' }
const ROOT = 'file:///docs/kit-files/'

function store(fs: FakeFs, scope: KitFilesScope | null = SCOPE, namespace = 'lessons'): KitFiles {
  return createKitFiles({ fs, root: ROOT, mutex: new KeyedMutex(), holders: new KitFilesHolders() }, scope, namespace)
}
const storeOf = (fs: FakeFs, mutex: KeyedMutex, scope: KitFilesScope | null, namespace: string): KitFiles => createKitFiles({ fs, root: ROOT, mutex, holders: new KitFilesHolders() }, scope, namespace)
const failure = (error: string): Error => new Error(error)

describe('scope', () => {
  it('keeps two hubs, two users and two apps apart for the same file name', async () => {
    const fs = createFakeFs()
    const mutex = new KeyedMutex()
    const mine = storeOf(fs, mutex, SCOPE, 'lessons')
    await mine.write('a.txt', 'mine')
    for (const other of [
      storeOf(fs, mutex, { serverId: 'hub-b', userId: 'u1' }, 'lessons'),
      storeOf(fs, mutex, { serverId: 'hub-a', userId: 'u2' }, 'lessons'),
      storeOf(fs, mutex, SCOPE, 'notes'),
    ]) {
      expect(await other.read('a.txt')).toEqual({ ok: false, reason: 'not-found' })
      expect(await other.list()).toEqual({ ok: true, files: [] })
    }
    expect(await mine.read('a.txt')).toEqual({ ok: true, text: 'mine', bytes: 4 })
  })

  it('never merges two ids that differ only by case or by a separator', async () => {
    const fs = createFakeFs()
    const mutex = new KeyedMutex()
    await storeOf(fs, mutex, { serverId: 'Hub', userId: 'u' }, 'n').write('f', 'upper')
    expect(await storeOf(fs, mutex, { serverId: 'hub', userId: 'u' }, 'n').read('f')).toEqual({ ok: false, reason: 'not-found' })
    await storeOf(fs, mutex, { serverId: 'a/b', userId: 'u' }, 'n').write('f', 'x')
    await storeOf(fs, mutex, { serverId: '..', userId: 'u' }, 'n').write('f', 'y')
    expect([...fs.files.keys()].every((p) => p.startsWith(ROOT) && !p.slice(ROOT.length).split('/').some((part) => part === '..' || part === '.'))).toBe(true)
    expect([...fs.files.keys()].every((p) => p.slice(ROOT.length).split('/').length === 4)).toBe(true)
  })

  it('has no store before the hub and the user are known, and writes nothing', async () => {
    const fs = createFakeFs()
    for (const scope of [null, { serverId: '', userId: 'u' }, { serverId: 'h', userId: '' }]) {
      const files = store(fs, scope)
      expect(files.availability).toEqual({ available: false, why: 'no-scope' })
      expect(await files.write('a', 'x')).toEqual({ ok: false, reason: 'unavailable', why: 'no-scope' })
      expect(await files.read('a')).toEqual({ ok: false, reason: 'unavailable', why: 'no-scope' })
      expect(await files.list()).toEqual({ ok: false, reason: 'unavailable', why: 'no-scope' })
      expect(await files.usage()).toEqual({ ok: false, reason: 'unavailable', why: 'no-scope' })
    }
    expect(fs.files.size + fs.calls.length).toBe(0)
  })

  it('is unavailable where there is no file system, and for an unusable namespace', async () => {
    const web = createKitFiles({ fs: null, root: null, mutex: new KeyedMutex(), holders: new KitFilesHolders() }, SCOPE, 'n')
    expect(web.availability).toEqual({ available: false, why: 'no-file-system' })
    expect(await web.write('a', 'x')).toEqual({ ok: false, reason: 'unavailable', why: 'no-file-system' })
    expect(store(createFakeFs(), SCOPE, '').availability).toEqual({ available: false, why: 'invalid-namespace' })
    expect(store(createFakeFs(), SCOPE, 'x'.repeat(41)).availability).toEqual({ available: false, why: 'invalid-namespace' })
  })
})

describe('limits, in UTF-8 bytes', () => {
  it('counts bytes, not characters', () => {
    expect([utf8ByteLength('a'), utf8ByteLength('é'), utf8ByteLength('€'), utf8ByteLength('😀')]).toEqual([1, 2, 3, 4])
  })

  it('accepts a file of exactly 1 MiB of two-byte text and refuses one byte more, leaving the old file', async () => {
    const files = store(createFakeFs())
    await files.write('lesson', 'old')
    const exact = 'é'.repeat(KIT_FILE_MAX_BYTES / 2)
    expect(exact.length).toBe(KIT_FILE_MAX_BYTES / 2)
    expect(await files.write('lesson', exact)).toEqual({ ok: true, bytes: KIT_FILE_MAX_BYTES })
    const over = `${exact}a`
    expect(await files.write('lesson', over)).toEqual({ ok: false, reason: 'too-large', bytes: KIT_FILE_MAX_BYTES + 1, limitBytes: KIT_FILE_MAX_BYTES })
    const kept = await files.read('lesson')
    expect(kept.ok && kept.text === exact).toBe(true)
  })

  it('refuses three-byte text whose length is under the limit but whose bytes are over', async () => {
    const files = store(createFakeFs())
    const text = '€'.repeat(400_000)
    expect(text.length).toBeLessThan(KIT_FILE_MAX_BYTES)
    expect(await files.write('a', text)).toMatchObject({ ok: false, reason: 'too-large', bytes: 1_200_000 })
    expect(await files.list()).toEqual({ ok: true, files: [] })
  })

  it('allows exactly 20 MiB for one app and refuses the byte after, replacing a file counting only the difference', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    const full = 'a'.repeat(KIT_FILE_MAX_BYTES)
    for (let i = 0; i < 19; i += 1) expect(await files.write(`f${i}`, full)).toMatchObject({ ok: true })
    expect(await files.write('last', 'a'.repeat(KIT_FILE_MAX_BYTES))).toMatchObject({ ok: true })
    expect(await files.usage()).toEqual({ ok: true, usedBytes: KIT_FILES_MAX_TOTAL_BYTES, limitBytes: KIT_FILES_MAX_TOTAL_BYTES })
    expect(await files.write('one-more', 'a')).toEqual({ ok: false, reason: 'quota-exceeded', bytes: 1, usedBytes: KIT_FILES_MAX_TOTAL_BYTES, limitBytes: KIT_FILES_MAX_TOTAL_BYTES })
    // a smaller replacement frees the difference ...
    expect(await files.write('f0', 'b')).toMatchObject({ ok: true })
    expect(await files.write('g', 'a'.repeat(KIT_FILE_MAX_BYTES - 1))).toMatchObject({ ok: true })
    expect(await files.usage()).toMatchObject({ usedBytes: KIT_FILES_MAX_TOTAL_BYTES })
    // ... and growing it back past the limit is refused with the small file intact
    expect(await files.write('f0', full)).toMatchObject({ ok: false, reason: 'quota-exceeded' })
    expect(await files.read('f0')).toMatchObject({ ok: true, text: 'b' })
  })

  it('does not count another app towards this one', async () => {
    const fs = createFakeFs()
    const mutex = new KeyedMutex()
    const other = storeOf(fs, mutex, SCOPE, 'notes')
    for (let i = 0; i < 20; i += 1) await other.write(`f${i}`, 'a'.repeat(KIT_FILE_MAX_BYTES))
    expect(await storeOf(fs, mutex, SCOPE, 'lessons').write('a', 'x')).toMatchObject({ ok: true })
  })
})

describe('no half-written file', () => {
  it('keeps the old content when the move over the final name fails, and lists no leftover', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('lesson', 'old')
    fs.failOn('move', (p) => p.includes('~tmp.'), failure('EIO move'))
    expect(await files.write('lesson', 'new')).toEqual({ ok: false, reason: 'io-error', message: 'EIO move' })
    expect(await files.read('lesson')).toMatchObject({ ok: true, text: 'old' })
    expect(diskEntries(fs)).toEqual(['lesson'])
  })

  it('keeps the old content when the write of the temporary file fails halfway', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('lesson', 'old')
    fs.failOn('writeText', () => true, failure('EIO write'), true, 'ne')
    expect(await files.write('lesson', 'new')).toMatchObject({ ok: false, reason: 'io-error' })
    expect(await files.read('lesson')).toMatchObject({ ok: true, text: 'old' })
    expect(diskEntries(fs)).toEqual(['lesson'])
  })

  it('keeps the old content when the move fails after the destination was deleted, as on iOS', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('lesson', 'old')
    fs.failOn('moveGap', (p) => p.endsWith('/lesson'), failure('EIO gap'))
    expect(await files.write('lesson', 'new')).toEqual({ ok: false, reason: 'io-error', message: 'EIO gap' })
    expect(await files.read('lesson')).toMatchObject({ ok: true, text: 'old' })
    expect(diskEntries(fs)).toEqual(['lesson'])
  })

  it('recovers the old content after a crash between the two moves', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('lesson', 'old')
    // the move over the final name fails AND so does restoring the backup: what a killed process leaves
    fs.failOn('move', (p) => p.includes('~tmp.'), failure('EIO move'))
    fs.failOn('move', (p) => p.includes('~bak.'), failure('EIO restore'))
    await files.write('lesson', 'new')
    expect(diskEntries(fs).some((n) => n.startsWith('~bak.'))).toBe(true)
    expect(diskEntries(fs).includes('lesson')).toBe(false)
    const afterRestart = store(fs)
    expect(await afterRestart.read('lesson')).toMatchObject({ ok: true, text: 'old' })
    expect(diskEntries(fs)).toEqual(['lesson'])
  })

  it('answers an unrestorable backup as a failure, never as a missing file, and reads it once it can be restored', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'OLD')
    const dir = [...fs.files.keys()][0]?.replace(/a$/, '') ?? ''
    fs.files.delete(`${dir}a`)
    fs.files.set(`${dir}~bak.a`, 'OLD')
    fs.failOn('move', (p) => p.includes('~bak.'), failure('EIO restore'))
    expect(await files.read('a')).toMatchObject({ ok: false, reason: 'io-error' })
    expect(await files.read('a')).toMatchObject({ ok: true, text: 'OLD' })
  })

  it('never lists or counts the leftovers of a crash, and cleans them', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('keep', 'abc')
    const dir = [...fs.files.keys()][0]?.replace(/keep$/, '') ?? ''
    fs.files.set(`${dir}~tmp.zz.1234`, 'x'.repeat(5000))
    fs.files.set(`${dir}~bak.keep`, 'stale')
    fs.files.set(`${dir}.hidden`, 'x')
    expect(await files.list()).toEqual({ ok: true, files: [{ name: 'keep', bytes: 3 }] })
    expect(await files.usage()).toMatchObject({ ok: true, usedBytes: 3 })
    expect(diskEntries(fs).filter((n) => n.startsWith('~'))).toEqual([])
    expect(await files.read('keep')).toMatchObject({ text: 'abc' })
  })

  it('ends with one whole content when a second write of the name starts while the first is mid-write', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('same', 'old')
    const gate = fs.hold('writeText', (p) => p.includes('~tmp.') || p.endsWith('/same'))
    const first = files.write('same', 'A'.repeat(5000))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const second = files.write('same', 'B'.repeat(3000))
    await new Promise((resolve) => setTimeout(resolve, 10))
    gate.release()
    expect(await Promise.all([first, second])).toEqual([{ ok: true, bytes: 5000 }, { ok: true, bytes: 3000 }])
    expect(await files.read('same')).toMatchObject({ ok: true, text: 'B'.repeat(3000) })
    expect(diskEntries(fs)).toEqual(['same'])
  })

  it('cannot pass the 20 MiB limit with writes at once, even from two hook instances of one app', async () => {
    const fs = createFakeFs({ yieldEvery: true })
    const mutex = new KeyedMutex()
    const full = 'a'.repeat(KIT_FILE_MAX_BYTES)
    const results = await Promise.all(
      Array.from({ length: 26 }, (_, i) => storeOf(fs, mutex, SCOPE, 'lessons').write(`f${i}`, full)),
    )
    expect(results.filter((r) => r.ok)).toHaveLength(20)
    expect(results.filter((r) => !r.ok && r.reason === 'quota-exceeded')).toHaveLength(6)
    expect(await store(fs).usage()).toMatchObject({ usedBytes: KIT_FILES_MAX_TOTAL_BYTES })
  })
})

describe('failures are typed and distinct', () => {
  it('answers disk-full, not io-error nor too-large, and keeps the old file', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'old')
    fs.failOn('writeText', () => true, failure('write failed: ENOSPC: no space left on device'))
    expect(await files.write('a', 'new')).toEqual({ ok: false, reason: 'disk-full' })
    expect(await files.read('a')).toMatchObject({ ok: true, text: 'old' })
    expect(diskEntries(fs)).toEqual(['a'])
  })

  it('tells a failed read from a missing file, and never turns it into an empty string', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'text')
    fs.failOn('readText', () => true, failure('EIO read'))
    expect(await files.read('a')).toEqual({ ok: false, reason: 'io-error', message: 'EIO read' })
    expect(await files.read('missing')).toEqual({ ok: false, reason: 'not-found' })
    expect(await files.write('empty', '')).toEqual({ ok: true, bytes: 0 })
    expect(await files.read('empty')).toEqual({ ok: true, text: '', bytes: 0 })
  })

  it('answers a failed size or list as a failure, never as 0 bytes or no files', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'text')
    fs.failOn('stat', () => true, failure('EIO stat'), false)
    expect(await files.usage()).toEqual({ ok: false, reason: 'io-error', message: 'EIO stat' })
    expect(await files.list()).toEqual({ ok: false, reason: 'io-error', message: 'EIO stat' })
  })

  it('answers a failed delete as a failure and a missing file as a success that did nothing', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'text')
    expect(await files.remove('missing')).toEqual({ ok: true, existed: false })
    fs.failOn('remove', (p) => p.endsWith('/a'), failure('EIO rm'))
    expect(await files.remove('a')).toEqual({ ok: false, reason: 'io-error', message: 'EIO rm' })
    expect(await files.remove('a')).toEqual({ ok: true, existed: true })
    expect(await files.read('a')).toEqual({ ok: false, reason: 'not-found' })
  })
})

describe('remove and leftovers', () => {
  it('does not let an undeletable backup bring a deleted file back with its old content', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'new')
    const dir = [...fs.files.keys()][0]?.replace(/a$/, '') ?? ''
    fs.files.set(`${dir}~bak.a`, 'OLD')
    fs.failOn('remove', (p) => p.includes('~bak.'), failure('EPERM bak'), false)
    expect(await files.remove('a')).toEqual({ ok: false, reason: 'io-error', message: 'EPERM bak' })
    expect(await files.read('a')).toMatchObject({ ok: true, text: 'new' })
    expect(await files.list()).toEqual({ ok: true, files: [{ name: 'a', bytes: 3 }] })
  })

  it('leaves a backup alone when it cannot tell whether the final file is gone', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'x')
    const dir = [...fs.files.keys()][0]?.replace(/a$/, '') ?? ''
    fs.files.delete(`${dir}a`)
    fs.files.set(`${dir}~bak.a`, 'OLD')
    fs.failOn('stat', (p) => p.endsWith('/a'), failure('EIO stat'), false)
    expect(await files.list()).toEqual({ ok: true, files: [] })
    expect(fs.files.get(`${dir}~bak.a`)).toBe('OLD')
    expect(fs.files.has(`${dir}a`)).toBe(false)
  })
})

describe('disk full on the real iOS wording', () => {
  const wrapped = (path: string): Error => new Error(`File '${path}' is not writable`)

  it('is disk-full when the free space is below what the write needed, though the error does not say so', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'old')
    fs.failOn('writeText', () => true, wrapped('file:///docs/x'))
    fs.free = 99
    expect(await files.write('a', 'x'.repeat(100))).toEqual({ ok: false, reason: 'disk-full' })
    expect(await files.read('a')).toMatchObject({ text: 'old' })
  })

  it('stays io-error when there was room, when the free space cannot be read, or when only a number matches', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    fs.failOn('writeText', () => true, wrapped('file:///docs/x'))
    expect(await files.write('a', 'x'.repeat(100))).toMatchObject({ ok: false, reason: 'io-error' })
    fs.failOn('writeText', () => true, wrapped('file:///docs/x'))
    fs.failOn('freeBytes', () => true, failure('EIO free'))
    expect(await files.write('a', 'x'.repeat(100))).toEqual({ ok: false, reason: 'io-error', message: "File 'file:///docs/x' is not writable" })
    fs.failOn('writeText', () => true, failure('error 640'))
    fs.free = 0
    expect(await files.write('a', 'x')).toEqual({ ok: false, reason: 'disk-full' })
    const roomy = createFakeFs()
    roomy.failOn('writeText', () => true, failure('code 640 in 6401'))
    expect(await store(roomy).write('a', 'x')).toMatchObject({ ok: false, reason: 'io-error' })
  })
})

describe('entry count and text', () => {
  it('refuses a NEW name past 1000 files, and still replaces an existing one', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('first', 'x')
    const dir = [...fs.files.keys()][0]?.replace(/first$/, '') ?? ''
    for (let i = 1; i < KIT_FILES_MAX_COUNT; i += 1) fs.files.set(`${dir}f${i}`, 'x')
    expect(await files.write('one-too-many', 'x')).toEqual({ ok: false, reason: 'too-many-files', count: KIT_FILES_MAX_COUNT, limit: KIT_FILES_MAX_COUNT })
    expect(await files.write('f7', 'replaced')).toMatchObject({ ok: true })
    expect(await files.read('one-too-many')).toEqual({ ok: false, reason: 'not-found' })
  })

  it('refuses text with a lone surrogate, writing nothing and keeping the old file', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('a', 'old')
    expect(await files.write('a', 'x\ud800y')).toEqual({ ok: false, reason: 'invalid-text' })
    expect(await files.write('a', 'x\udc00')).toEqual({ ok: false, reason: 'invalid-text' })
    expect(await files.write('a', '😀')).toEqual({ ok: true, bytes: 4 })
    expect(await files.write('b', 'x\ud800')).toEqual({ ok: false, reason: 'invalid-text' })
    expect(await files.read('b')).toEqual({ ok: false, reason: 'not-found' })
  })
})

describe('file names', () => {
  it.each([
    ['', 'empty'],
    ['a/b', 'separator'],
    ['a\\b', 'separator'],
    ['..', 'reserved-prefix'],
    ['../x', 'separator'],
    ['.hidden', 'reserved-prefix'],
    ['~tmp.x', 'reserved-prefix'],
    ['~bak.x', 'reserved-prefix'],
    ['a\u0000b', 'control-character'],
    ['a\nb', 'control-character'],
    ['x'.repeat(81), 'too-long'],
    ['€'.repeat(27), 'too-long'],
    ['a\ud800b', 'not-text'],
  ])('refuses %j (%s) on every operation, and writes nothing', async (name, why) => {
    const fs = createFakeFs()
    const files = store(fs)
    const refusal = { ok: false, reason: 'invalid-name', why }
    expect(await files.write(name, 'x')).toEqual(refusal)
    expect(await files.read(name)).toEqual(refusal)
    expect(await files.remove(name)).toEqual(refusal)
    expect(fs.files.size).toBe(0)
  })

  it('keeps names that differ only by case as two files, whatever the file system folds', async () => {
    const fs = createFakeFs()
    const files = store(fs)
    await files.write('Lesson.txt', 'upper')
    await files.write('lesson.txt', 'lower')
    const onDisk = diskEntries(fs)
    expect(new Set(onDisk.map((n) => n.toLowerCase())).size).toBe(2)
    expect(await files.list()).toEqual({ ok: true, files: [{ name: 'Lesson.txt', bytes: 5 }, { name: 'lesson.txt', bytes: 5 }] })
  })

  it('round-trips unicode names and refuses nothing a person would type', async () => {
    const files = store(createFakeFs())
    for (const name of ['lezione 1 – è.txt', '日本語', 'a$b', 'a%b', '80 chars'.padEnd(80, 'x')]) {
      expect(await files.write(name, 'x')).toMatchObject({ ok: true })
      expect(await files.read(name)).toMatchObject({ ok: true, text: 'x' })
    }
    expect(diskName('A.b', true)).toBe('$41.b')
    expect(fromDiskName(diskName('a$é', true))).toBe('a$é')
    expect(fromDiskName('Upper')).toBeNull()
  })
})
