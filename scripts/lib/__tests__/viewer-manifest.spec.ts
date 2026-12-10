import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BRIDGE_CONTRACT } from '../../../src/app/bridge-contract.js'
// @ts-expect-error: a plain CommonJS script, no declaration file
import { listFiles, writeViewerManifest } from '../viewer-manifest.js'

const roots: string[] = []
function makeRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-manifest-'))
  roots.push(root)
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), body)
  }
  return root
}
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true })
})

describe('viewer-manifest', () => {
  const tree = { 'index.html': '<html/>', '_expo/static/b.js': 'bb', '_expo/static/a.js': 'a', 'assets/z.png': 'zzz' }

  it('lists POSIX relative paths, sorted, without the manifest itself', () => {
    const root = makeRoot({ ...tree, 'viewer-manifest.json': '{}' })
    expect(listFiles(root)).toEqual(['_expo/static/a.js', '_expo/static/b.js', 'assets/z.png', 'index.html'])
  })

  it('writes version, bridgeContract and files {path,size,sha256}, and returns what it wrote', () => {
    const root = makeRoot(tree)
    const manifest = writeViewerManifest({ root, version: '0.1.70', files: listFiles(root) })
    expect(JSON.parse(fs.readFileSync(path.join(root, 'viewer-manifest.json'), 'utf8'))).toEqual(manifest)
    expect(Object.keys(manifest)).toEqual(['version', 'bridgeContract', 'files'])
    expect(manifest.version).toBe('0.1.70')
    expect(Number.isInteger(manifest.bridgeContract)).toBe(true)
    expect(manifest.files.map((f: { path: string }) => f.path)).toEqual(listFiles(root))
  })

  it('records the true size and sha256 of each file', () => {
    const root = makeRoot(tree)
    const manifest = writeViewerManifest({ root, version: '1', files: listFiles(root) })
    const a = manifest.files.find((f: { path: string }) => f.path === '_expo/static/a.js')
    expect(a).toEqual({ path: '_expo/static/a.js', size: 1, sha256: crypto.createHash('sha256').update('a').digest('hex') })
  })

  it('sorts files even when handed unsorted', () => {
    const root = makeRoot(tree)
    const manifest = writeViewerManifest({ root, version: '1', files: ['index.html', 'assets/z.png'] })
    expect(manifest.files.map((f: { path: string }) => f.path)).toEqual(['assets/z.png', 'index.html'])
  })

  it('the contract is one value shared by the writer and src', () => {
    const root = makeRoot(tree)
    const manifest = writeViewerManifest({ root, version: '1', files: [] })
    expect(manifest.bridgeContract).toBe(BRIDGE_CONTRACT)
    expect(BRIDGE_CONTRACT).toBe(1)
  })
})
