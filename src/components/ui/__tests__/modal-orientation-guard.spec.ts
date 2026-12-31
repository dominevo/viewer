/**
 * #941 — a RN `<Modal>` without `supportedOrientations` forces iOS to portrait while it is open.
 * Every `<Modal` in src/ names it, so the next one cannot regress.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function sourceFiles(): string[] {
  const root = process.cwd()
  const out = execFileSync('grep', ['-rlE', '--include=*.tsx', '--include=*.ts', '<(App)?Modal([[:space:]]|$)', join(root, 'src')], { encoding: 'utf8' })
  return out.split('\n').filter((line) => line.length > 0 && !line.includes('__tests__') && !line.endsWith('/AppModal.tsx'))
}

/** The text of each `<Modal ...>` opening tag (up to the `>` that closes it, braces balanced). */
function modalTags(source: string): string[] {
  const tags: string[] = []
  const open = /<(?:App)?Modal(?=[\s])/g
  for (let m = open.exec(source); m !== null; m = open.exec(source)) {
    let depth = 0
    let i = m.index
    for (; i < source.length; i++) {
      const c = source[i]
      if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0 && source[i - 1] !== '=') break
    }
    tags.push(source.slice(m.index, i + 1))
  }
  return tags
}

describe('every RN <Modal> keeps landscape allowed', () => {
  it('finds the Modals (the scan is not vacuous)', () => {
    expect(sourceFiles().length).toBeGreaterThanOrEqual(10)
  })

  it('names supportedOrientations on each', () => {
    const missing: string[] = []
    for (const file of sourceFiles()) {
      for (const tag of modalTags(readFileSync(file, 'utf8'))) {
        if (!tag.includes('supportedOrientations')) missing.push(`${file.slice(process.cwd().length + 1)}: ${tag.split('\n')[0]}`)
      }
    }
    expect(missing).toEqual([])
  })
})
