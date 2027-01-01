/** Where a build is checked, what is recorded and logged, and that no answer changes what opens (planning#909). */
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { appBuildSigningText, type AppBuildVerifier } from '@dominevo/types/client'
import { nodeAppBuildVerifier } from '@dominevo/types/node'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { parseAppInfos, type AppInfo } from '../../apps/app-catalog.js'
import { log } from '../../lib/logger.js'
import { updateAppBuilds, type AppBuildUpdaterDeps } from '../app-build-updater.js'
import { useBuildSignatureStore } from '../build-signature-store.js'
import { createDownloadBackoff } from '../download-backoff.js'
import { createHeldBuilds, type HeldBuilds } from '../held-builds.js'
import { buildKey } from '../held-index.js'
import { createMemoryPluginCache } from '../plugin-cache.js'
import { loadPlugin, type PluginLoaderDeps } from '../plugin-loader.js'
import { pluginRefOf, type PluginRef } from '../plugin-ref.js'
import { createSignatureCheck, type SignatureChecker } from '../signature-check.js'

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
const digest = async (text: string): Promise<string> => sha(text)
const SOURCE = 'module.exports = { hostApi: 1, default: function App() { return null } }'
const WEB = sha('web')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const fingerprint = createHash('sha256').update(Buffer.from(raw, 'base64')).digest('hex')
const AUTHOR = { acceptedKey: raw, fingerprint }
const signedText = appBuildSigningText({ packageName: '@example/theirs', addonId: 'addon-a', appId: 'a', version: '1', hostApi: 1, nativeSha256: sha(SOURCE), webSha256: WEB })
const GOOD = { keyId: fingerprint, value: sign(null, Buffer.from(signedText.status === 'ok' ? signedText.text : ''), privateKey).toString('base64') }
const BAD = { keyId: fingerprint, value: `${'A'.repeat(86)}==` }
const F = 'h|addon-a|app:a'
const KEY = buildKey(F, sha(SOURCE))

function infos(signature: unknown, extra: Record<string, unknown> = {}): readonly AppInfo[] {
  return (
    parseAppInfos([
      {
        addonId: 'addon-a',
        packageName: '@example/theirs',
        author: AUTHOR,
        assets: { 'n.js': { sha256: sha(SOURCE), bytes: SOURCE.length }, 'w.js': { sha256: WEB, bytes: 3 } },
        app: { id: 'a', label: { key: 'k', fallback: 'a' }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version: '1', ...(signature === null ? {} : { signature }) } },
        ...extra,
      },
    ]) ?? []
  )
}
function refOf([info]: readonly AppInfo[]): PluginRef {
  if (info === undefined || info.app.entry.kind !== 'rn-plugin') throw new Error('expected an app')
  return pluginRefOf({ hubId: 'h', addonId: info.addonId, appId: info.app.id, entry: info.app.entry, assets: info.assets, packageName: info.packageName, author: info.author, platform: 'ios', serverUrl: 'https://hub', token: null })
}

function phone() {
  const cache = createMemoryPluginCache()
  let text: string | null = null
  const storage = { read: async () => text, write: async (next: string) => { text = next } }
  return { cache, start: (): HeldBuilds => createHeldBuilds({ cache, storage }) }
}
const checker = (verifier: AppBuildVerifier | null = nodeAppBuildVerifier): SignatureChecker =>
  createSignatureCheck({ digest, verifier, ours: { packageNames: new Set(), keys: {} }, record: useBuildSignatureStore.getState().record })
const loaderDeps = (held: HeldBuilds | undefined, signature: SignatureChecker, source = SOURCE): PluginLoaderDeps => ({
  fetchText: async () => source,
  cache: createMemoryPluginCache(),
  require: () => null,
  confirm: async () => 'same',
  signature,
  ...(held === undefined ? {} : { held }),
})
const recorded = () => useBuildSignatureStore.getState().byBuild[KEY]
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
const spies = () => ({ info: vi.spyOn(log, 'info').mockImplementation(() => undefined), error: vi.spyOn(log, 'error').mockImplementation(() => undefined) })
const linesOf = (spy: ReturnType<typeof spies>['info']) => spy.mock.calls.filter((call) => call[1] === 'signature of an app build')

beforeEach(() => {
  vi.restoreAllMocks()
  useBuildSignatureStore.getState().reset()
})

describe('what the hub says of who publishes', () => {
  it('reaches the build asked for, through the saved list too, and is absent from an older hub', () => {
    const again = parseAppInfos(JSON.parse(JSON.stringify(infos(GOOD)))) ?? []
    expect(refOf(again).publisher).toEqual({ packageName: '@example/theirs', author: AUTHOR })
    expect(refOf(infos(GOOD, { packageName: undefined, author: undefined })).publisher).toEqual({ packageName: null, author: null })
    expect(refOf(infos(GOOD, { packageName: 7, author: { acceptedKey: 'x' } })).publisher).toEqual({ packageName: null, author: null })
    const waiting = { ...AUTHOR, pendingFingerprint: 'c'.repeat(64) }
    expect(refOf(infos(GOOD, { author: waiting })).publisher.author).toEqual(waiting)
  })
})

describe('a listed build that opened', () => {
  it('is checked after it opened, and recorded', async () => {
    const held = phone().start()
    const result = await loadPlugin(refOf(infos(GOOD)), loaderDeps(held, checker()))
    expect(result.status).toBe('ok')
    await settled()
    expect(recorded()).toEqual({ state: 'signed-author', reason: 'verified', appId: 'a', version: '1' })
  })
  it('opens although its signature does not match, is stored, and is logged as an error without the signature', async () => {
    const { error } = spies()
    const held = phone().start()
    const result = await loadPlugin(refOf(infos(BAD)), loaderDeps(held, checker()))
    expect(result.status).toBe('ok')
    await settled()
    expect(recorded()?.state).toBe('bad-signature')
    expect(await held.candidates(F)).toEqual([sha(SOURCE)])
    expect(linesOf(error)).toEqual([['plugin', 'signature of an app build', { app: 'a', addon: 'addon-a', version: '1', result: 'bad-signature', reason: 'does-not-verify' }]])
  })
  it('does not wait for the check', async () => {
    const result = await loadPlugin(refOf(infos(GOOD)), loaderDeps(phone().start(), () => new Promise<void>(() => undefined)))
    expect(result.status).toBe('ok')
  })
  it('is not checked in a browser', async () => {
    const check = vi.fn(async () => undefined)
    await loadPlugin(refOf(infos(GOOD)), loaderDeps(undefined, check))
    await settled()
    expect(check).not.toHaveBeenCalled()
  })
  it('is held against the bytes received, not the checksum of the list', async () => {
    await loadPlugin(refOf(infos(GOOD)), loaderDeps(phone().start(), checker(), `${SOURCE}\n`))
    await settled()
    expect(recorded()?.state).toBe('bad-signature')
  })
})

describe('a held copy', () => {
  it('from an index without proof is unknown, never wrong, and logged as information', async () => {
    const { info, error } = spies()
    const p = phone()
    await p.start().store(F, sha(SOURCE), SOURCE, '1')
    const result = await loadPlugin(refOf(infos(BAD)), loaderDeps(p.start(), checker()))
    expect(result.status).toBe('ok')
    await settled()
    expect(recorded()).toEqual({ state: 'unknown', reason: null, appId: 'a', version: '1' })
    expect(linesOf(info)).toHaveLength(1)
    expect(linesOf(error)).toHaveLength(0)
  })
  it('is checked once per run, against the proof beside it', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, sha(SOURCE), SOURCE, '1', false, { version: '1', hostApi: 1, webSha256: WEB, signature: GOOD })
    const verify = vi.fn(nodeAppBuildVerifier.verify)
    const check = checker({ fingerprintOf: nodeAppBuildVerifier.fingerprintOf, verify })
    const held = p.start()
    for (let open = 0; open < 2; open += 1) {
      expect((await loadPlugin(refOf(infos(null)), loaderDeps(held, check))).status).toBe('ok')
      await settled()
    }
    expect(recorded()?.state).toBe('signed-author')
    expect(verify).toHaveBeenCalledTimes(1)
  })
  it('with a bad signature opens all the same, and stays', async () => {
    const p = phone()
    await p.start().store(F, sha(SOURCE), SOURCE, '1', false, { version: '1', hostApi: 1, webSha256: WEB, signature: BAD })
    const held = p.start()
    const result = await loadPlugin(refOf(infos(GOOD)), loaderDeps(held, checker()))
    expect(result).toMatchObject({ status: 'ok', from: 'cache' })
    await settled()
    expect(recorded()?.state).toBe('bad-signature')
    expect(await held.candidates(F)).toEqual([sha(SOURCE)])
  })
})

describe('a build fetched in the background', () => {
  const depsOf = (held: HeldBuilds, signature: SignatureChecker): AppBuildUpdaterDeps => ({
    held, signature, hostApi: 5, alive: () => true, report: () => undefined, download: async () => SOURCE, confirm: async () => 'same', digest, moved: () => undefined, backoff: createDownloadBackoff(), busy: () => false,
    refOf: (info) => refOf([info]),
  })
  it('is checked once confirmed and stored whatever the answer', async () => {
    const held = phone().start()
    expect(await updateAppBuilds(infos(BAD), depsOf(held, checker()))).toBe(true)
    await settled()
    expect(recorded()?.state).toBe('bad-signature')
    expect(held.proof(F, sha(SOURCE))?.signature).toEqual(BAD)
  })
  it('that is unsigned is said as information', async () => {
    const { info, error } = spies()
    await updateAppBuilds(infos(null, { author: undefined }), depsOf(phone().start(), checker(null)))
    await settled()
    expect(recorded()?.state).toBe('unsigned')
    expect(linesOf(info)).toHaveLength(1)
    expect(linesOf(error)).toHaveLength(0)
  })
  it('a check that cannot hash records unknown and throws nothing', async () => {
    const check = createSignatureCheck({ digest: async () => { throw new Error('no crypto') }, verifier: nodeAppBuildVerifier, ours: { packageNames: new Set(), keys: {} }, record: useBuildSignatureStore.getState().record })
    await updateAppBuilds(infos(GOOD), depsOf(phone().start(), check))
    await settled()
    expect(recorded()).toMatchObject({ state: 'unknown', reason: 'digest-missing' })
  })
})
