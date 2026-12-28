/** What was signed is kept beside each copy on the phone, so that it can be checked with no hub (planning#909). */
import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppInfo } from '../../apps/app-catalog.js'
import { updateAppBuilds, type AppBuildUpdaterDeps } from '../app-build-updater.js'
import type { BuildProof } from '../build-proof.js'
import { createDownloadBackoff } from '../download-backoff.js'
import { createHeldBuilds, type HeldBuilds, type IndexStorage } from '../held-builds.js'
import { parseIndex } from '../held-index.js'
import { createMemoryPluginCache } from '../plugin-cache.js'
import { pluginRefOf } from '../plugin-ref.js'

const sha = (source: string): string => createHash('sha256').update(source).digest('hex')
const digest = async (source: string): Promise<string> => sha(source)
const F = 'h|addon-a|app:a'
const OLD = 'h|addon-a|n.js'
const [ONE, TWO] = [sha('one'), sha('two')]
const proof = (version: string, over: Partial<BuildProof> = {}): BuildProof => ({ version, hostApi: 1, webSha256: 'e'.repeat(64), signature: { keyId: 'apps-1', value: `sig-${version}` }, ...over })

function phone(first: string | null = null) {
  const cache = createMemoryPluginCache()
  let text = first
  let writes = 0
  const storage: IndexStorage = { read: async () => text, write: async (next) => { text = next; writes += 1 } }
  return { cache, start: (): HeldBuilds => createHeldBuilds({ cache, storage }), text: () => text, writes: () => writes }
}

describe('the proof of a copy', () => {
  it('is stored with it and read at the next start', async () => {
    const p = phone()
    await p.start().store(F, ONE, 'one', '1', false, proof('1'))
    const later = p.start()
    await later.inspect(F)
    expect(later.proof(F, ONE)).toEqual(proof('1'))
    expect(later.proof(F, TWO)).toBeNull()
  })
  it('keeps its own version when the hub calls the same bytes by another name', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, ONE, 'one', '1', false, proof('1'))
    await held.want(F, ONE, '2')
    await held.keepProof(F, ONE, proof('2', { signature: null }))
    expect(held.version(F, ONE)).toBe('2')
    expect(held.proof(F, ONE)).toEqual(proof('1'))
  })
  it('gives way only to one that says more, whole', async () => {
    const held = phone().start()
    await held.store(F, ONE, 'one', '1', false, proof('1', { webSha256: null }))
    await held.keepProof(F, ONE, proof('1'))
    expect(held.proof(F, ONE)).toEqual(proof('1'))
    await held.keepProof(F, ONE, proof('1', { webSha256: null }))
    expect(held.proof(F, ONE)).toEqual(proof('1'))
    const rekeyed = proof('1', { signature: { keyId: 'apps-2', value: 'new' } })
    await held.keepProof(F, ONE, rekeyed)
    expect(held.proof(F, ONE)).toEqual(proof('1'))
  })
  it('is kept only for a copy that is here under its checksum, and written once', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, '1.0', 'plain', '1.0', false, proof('1.0'))
    await held.keepProof(F, '1.0', proof('1.0'))
    await held.keepProof(F, TWO, proof('2'))
    expect([held.proof(F, '1.0'), held.proof(F, TWO)]).toEqual([null, null])
    await held.store(F, ONE, 'one', '1', false, proof('1'))
    const before = p.writes()
    await held.keepProof(F, ONE, proof('1'))
    expect(p.writes()).toBe(before)
  })
  it('stays with its copy when another one takes its checksum as name, and goes when the copy goes', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, ONE, 'one', '1', false, proof('1'))
    await held.proved(F, ONE)
    await held.store(F, '2.0', 'two', '2.0')
    await held.adopt(F, TWO, digest)
    expect(held.proof(F, ONE)).toEqual(proof('1'))
    await held.keepProof(F, TWO, proof('2'))
    const later = p.start()
    await later.proved(F, TWO)
    expect(later.proof(F, TWO)).toEqual(proof('2'))
    expect(later.proof(F, ONE)).toBeNull()
    expect(Object.keys(parseIndex(p.text())[F]?.proofs ?? {})).toEqual([TWO])
  })
  it('moves with the copies to the name of the app, from both sides', async () => {
    const p = phone()
    const first = p.start()
    await first.store(OLD, ONE, 'one', '1', false, proof('1'))
    await first.store(F, TWO, 'two', '2', false, proof('2'))
    const held = p.start()
    await held.rehome(OLD, F)
    expect([held.proof(F, ONE), held.proof(F, TWO)]).toEqual([proof('1'), proof('2')])
  })
  it('of a copy both sides have is the one that says more', async () => {
    for (const [here, before] of [[proof('1'), proof('1', { signature: null })], [proof('1', { signature: null }), proof('1')]]) {
      const p = phone()
      const first = p.start()
      await first.store(OLD, ONE, 'one', '1', false, before)
      await first.store(F, ONE, 'one', '1', false, here)
      const held = p.start()
      await held.rehome(OLD, F)
      expect(held.proof(F, ONE)).toEqual(proof('1'))
    }
  })
})

describe('the index of another version of this app', () => {
  const TODAY = { proven: ONE, next: null, versions: { [ONE]: '1' }, names: {}, betas: [], failed: [], strikes: {}, struck: {}, opening: null }
  it('from before proofs and names reads whole: the copy opens, and nothing is known of its signature', async () => {
    const { names, ...before } = TODAY
    expect(names).toEqual({})
    const p = phone(JSON.stringify({ [F]: before }))
    await p.cache.set(`${F}@${ONE}`, 'one')
    const held = p.start()
    expect(await held.candidates(F)).toEqual([ONE])
    expect(await held.inspect(F)).toMatchObject({ running: ONE, runningVersion: '1' })
    expect(held.proof(F, ONE)).toBeNull()
  })
  it('that knows no proofs still finds everything it reads, where it reads it', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, ONE, 'one', '1', false, proof('1'))
    await held.proved(F, ONE)
    const written: unknown = JSON.parse(p.text() ?? '')
    expect(written).toEqual({ [F]: { ...TODAY, proofs: { [ONE]: proof('1') } } })
  })
  it('a proof that cannot be read is none, and costs nothing else', () => {
    const good = proof('1')
    const read = (proofs: unknown): unknown => parseIndex(JSON.stringify({ [F]: { ...TODAY, proofs } }))[F]
    for (const bad of [null, 'x', [], { [ONE]: 'x' }, { [ONE]: { ...good, version: '' } }, { [ONE]: { ...good, hostApi: '1' } }, { '1.0': good }]) expect(read(bad)).toEqual({ ...TODAY, proofs: {} })
    expect(read({ [ONE]: { ...good, webSha256: 'short', signature: 'x' }, [TWO]: good })).toEqual({ ...TODAY, proofs: { [ONE]: { ...good, webSha256: null, signature: null }, [TWO]: good } })
  })
})

describe('the names of a copy', () => {
  const read = (names: unknown): unknown => parseIndex(JSON.stringify({ [F]: { proven: ONE, names } }))[F]?.names
  it('are written only when there is more than one, and read again; what is no name is left out', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, ONE, 'one', '1', false, proof('1'))
    expect(parseIndex(p.text())[F]?.names).toEqual({})
    await held.want(F, ONE, '2')
    await held.want(F, ONE, '3')
    expect(parseIndex(p.text())[F]?.names).toEqual({ [ONE]: ['2'] })
    for (const bad of [null, 'x', [], { [ONE]: 'x' }, { [ONE]: [7, ''] }]) expect(read(bad)).toEqual({})
    expect(read({ [ONE]: ['1', 7], [TWO]: null })).toEqual({ [ONE]: ['1'] })
  })
  it('go with the copy', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, ONE, 'one', '1')
    await held.want(F, ONE, '2')
    await held.store(F, TWO, 'two', '3')
    await p.start().proved(F, TWO)
    expect(parseIndex(p.text())[F]?.names).toEqual({})
  })
})

describe('the background check', () => {
  const signature = { keyId: 'apps-1', value: 'c2ln' }
  const files = (native: string, version: string, source: string): { readonly entry: Record<string, unknown>; readonly assets: Record<string, unknown> } => ({
    entry: { native, web: `${native}.web`, hostApi: 1, version, signature },
    assets: { [native]: { sha256: sha(source), bytes: source.length }, [`${native}.web`]: { sha256: sha(`${source}-web`), bytes: 1 } },
  })
  const listed = (entry: Record<string, unknown>, assets: Record<string, unknown>): readonly AppInfo[] => parseAppInfos([{ addonId: 'addon-a', assets, app: { id: 'a', label: { key: 'k', fallback: 'a' }, entry: { kind: 'rn-plugin', ...entry } } }]) ?? []
  const depsOf = (held: HeldBuilds, source: string): AppBuildUpdaterDeps => ({
    held, hostApi: 5, alive: () => true, report: () => undefined, download: async () => source, confirm: async () => 'same', digest, moved: () => undefined, backoff: createDownloadBackoff(), busy: () => false,
    refOf: ({ addonId, app: { id, entry }, assets }) => pluginRefOf({ hubId: 'h', addonId, appId: id, entry, assets, platform: 'ios', serverUrl: 'https://hub', token: null }),
  })
  const expected = (version: string, source: string): BuildProof => ({ version, hostApi: 1, webSha256: sha(`${source}-web`), signature })
  const SOURCE = 'module.exports.hostApi = 1'

  it('stores the proof with what it downloads', async () => {
    const held = phone().start()
    const { entry, assets } = files('n.js', '1', SOURCE)
    await updateAppBuilds(listed(entry, assets), depsOf(held, SOURCE))
    expect(held.proof(F, sha(SOURCE))).toEqual(expected('1', SOURCE))
  })
  it('gives a copy from before its proof once the hub lists the same bytes, on either track, and downloads nothing', async () => {
    const held = phone().start()
    await held.store(F, ONE, 'one', '1')
    await held.proved(F, ONE)
    await held.store(F, TWO, 'two', '2')
    const [stable, beta] = [files('s.js', '1', 'one'), files('b.js', '2', 'two')]
    const deps = { ...depsOf(held, ''), download: async (): Promise<string> => { throw new Error('nothing to download') } }
    const apps = listed({ ...beta.entry, track: 'beta' }, { ...stable.assets, ...beta.assets }).map((info) => (info.app.entry.kind === 'rn-plugin' ? { ...info, app: { ...info.app, entry: { ...info.app.entry, fallback: { native: 's.js', web: 's.js.web', hostApi: 1, version: '1', signature, track: 'stable' as const } } } } : info))
    expect(await updateAppBuilds(apps, deps)).toBe(true)
    expect(held.proof(F, TWO)).toEqual(expected('2', 'two'))
    expect(held.proof(F, ONE)).toEqual(expected('1', 'one'))
  })
})
