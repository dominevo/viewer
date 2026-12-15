/**
 * The viewer has no second "test notification": the Notifications app (Settings > This phone) owns it (planning#1252).
 * Fails when the removed panel or its server-page group comes back under src/.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const SELF = fileURLToPath(import.meta.url)
// Spelled in pieces so this file does not match itself.
const BANNED = ['TestPush' + 'Panel', 'TestPush' + 'Group']

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return walk(full)
    return /\.(ts|tsx)$/.test(name) ? [full] : []
  })
}

describe('no duplicate test notification in the viewer', () => {
  const files = walk(SRC).filter((f) => f !== SELF)
  it.each(BANNED)('%s is gone from src/', (name) => {
    const hits = files.filter((f) => path.basename(f).includes(name) || readFileSync(f, 'utf8').includes(name))
    expect(hits.map((f) => path.relative(SRC, f))).toEqual([])
  })
})
