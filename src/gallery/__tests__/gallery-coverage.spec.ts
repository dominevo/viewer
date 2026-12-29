/**
 * The design gallery (planning#1208) keeps up with the shared components and never reaches a hub.
 *
 * - Every shared component file under `src/components/ui/` has a gallery entry, or is on the allowlist with a reason.
 * - Entries are named `Component / Variant=…, State=…`, once each, and point at files that exist.
 * - The gallery's own files, and everything they import from the app, reach no hub client, data hook or session.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { registerCameraContributions } from '../../cameras/contributions.js'
import { contributed } from '../../shell/contributions.js'
import { GALLERY_ALLOWLIST, gallerySections } from '../gallery-registry.js'
import { galleryId, galleryName } from '../gallery-naming.js'
import { tokenEntries } from '../TokensBlocks.js'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const ROOT = resolve(SRC, '..')
const rel = (abs: string): string => relative(ROOT, abs).split('\\').join('/')

function sharedComponentFiles(): readonly string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(join(dir, entry.name))
      } else if (entry.name.endsWith('.tsx')) out.push(rel(join(dir, entry.name)))
    }
  }
  walk(join(SRC, 'components/ui'))
  return out.sort()
}

registerCameraContributions()
const entries = gallerySections(contributed('playerSamples')).flatMap((s) => s.entries)
/** The blocks another app registers draw from files of its own. */
const CAMERA_SAMPLES = ['player-samples.tsx', 'player-sample-entries.tsx'].map((f) => join(SRC, 'cameras', f))
const drawn = new Set(entries.map((e) => e.file))

describe('design gallery coverage', () => {
  it('draws or allowlists every shared component', () => {
    const missing = sharedComponentFiles().filter((f) => !drawn.has(f) && GALLERY_ALLOWLIST[f] === undefined)
    expect(missing, `no gallery entry and not allowlisted: ${missing.join(', ')}`).toEqual([])
  })

  it('keeps the allowlist honest', () => {
    const files = new Set(sharedComponentFiles())
    for (const [file, reason] of Object.entries(GALLERY_ALLOWLIST)) {
      expect(files.has(file), `${file} is not a shared component file`).toBe(true)
      expect(drawn.has(file), `${file} is drawn, drop it from the allowlist`).toBe(false)
      expect(reason.trim().length, `${file} needs a reason`).toBeGreaterThan(10)
    }
  })

  it('points every entry at a file that exists', () => {
    for (const e of entries) expect(existsSync(join(ROOT, e.file)), e.file).toBe(true)
  })

  it('names every block Component / Variant=…, State=…, once, with a stable id', () => {
    const all = [...entries, ...tokenEntries('light'), ...tokenEntries('dark')]
    const names = all.map((e) => galleryName(e.component, e.variant, e.state))
    for (const name of names) expect(name).toMatch(/^[A-Za-z]+ \/ Variant=[^,]+, State=[^,]+$/)
    expect(new Set(names).size, 'a name is used twice').toBe(names.length)
    expect(new Set(names.map(galleryId)).size, 'two names share an id').toBe(names.length)
    expect(galleryId('Button / Variant=primary, State=disabled')).toBe('gallery-button-variant-primary-state-disabled')
  })
})

// A module the gallery must not reach: a hub client, a data hook, a session or a server store.
const HUB_REACHING = /(^|\/)(connection\/(ConnectionProvider|server-scope|wire-client)|data\/|auth\/|app\/ServerProvider|@dominevo\/sdk)|trpc/

function localImports(file: string): readonly string[] {
  const text = readFileSync(file, 'utf8')
  const specs = [...text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1] ?? '')
  return specs.filter((s) => s.length > 0)
}

function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(from), spec.replace(/\.js$/, ''))
  for (const ext of ['.tsx', '.ts', '/index.ts', '/index.tsx']) if (existsSync(base + ext)) return base + ext
  return null
}

describe('design gallery never reaches a hub', () => {
  // The player chrome imports app modules that import data hooks; importing is not calling. The mount spec
  // proves the call side: the page renders with no connection provider, which every hub hook throws without.
  it('imports no hub client, data hook or session, in its own files or in the shared kit it draws', () => {
    const start = readdirSync(join(SRC, 'gallery'), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
      .map((f) => join(SRC, 'gallery', f))
      .concat(CAMERA_SAMPLES)
    const seen = new Set<string>()
    const offenders: string[] = []
    const queue = [...start]
    while (queue.length > 0) {
      const file = queue.pop()
      if (file === undefined || seen.has(file)) continue
      seen.add(file)
      for (const spec of localImports(file)) {
        const target = resolveLocal(file, spec)
        const probe = target === null ? spec : rel(target)
        if (HUB_REACHING.test(probe)) offenders.push(`${rel(file)} -> ${spec}`)
        else if (target !== null && /^src\/(gallery|components\/ui)\//.test(rel(target))) queue.push(target)
      }
    }
    expect(offenders).toEqual([])
  })

  it('calls no network API in its own files', () => {
    const own = readdirSync(join(SRC, 'gallery'), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
      .map((f) => join(SRC, 'gallery', f))
      .concat(CAMERA_SAMPLES)
    for (const f of own) {
      const text = readFileSync(f, 'utf8')
      expect(text, f).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|useQuery|useMutation)\b\s*\(/)
    }
  })
})
