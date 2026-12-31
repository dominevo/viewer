/**
 * planning#1786: a raw react-native `Modal` hidden before iOS presented it leaves a window that takes every touch. Only
 * `AppModal` imports it; `ui:check` says so for a changed file, this for the whole tree.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { checkViewerSource, reactNativeImports } from '../../../../scripts/ui/ui-check-rules.mjs'

const ROOT = resolve(__dirname, '../../../..')

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return ['__tests__', 'testing'].includes(entry.name) ? [] : sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe('the react-native Modal', () => {
  it('is imported by AppModal alone', () => {
    const importers = [...sources(join(ROOT, 'src')), ...sources(join(ROOT, 'app'))]
      .filter((path) => reactNativeImports(readFileSync(path, 'utf8')).some(({ name }) => name === 'Modal'))
      .map((path) => relative(ROOT, path))
    expect(importers).toEqual(['src/components/ui/AppModal.tsx'])
  })

  it('is a finding in any other file, the sheet included', () => {
    const source = "import { Modal } from 'react-native'\n"
    const rules = (file: string): string[] => checkViewerSource(file, source).map((finding) => finding.rule)
    expect(rules('src/components/ui/SheetModal.tsx')).toEqual(['raw-modal'])
    expect(rules('src/components/ui/AppModal.tsx')).toEqual([])
  })
})
