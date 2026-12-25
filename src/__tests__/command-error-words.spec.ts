/**
 * A mutation's `onError` that puts the error's own `message` on screen shows an
 * English log line when the hub was not reached: it goes through
 * `commandErrorText` (`src/lib/command-error-text.ts`). Only this one shape is
 * recognised; a `catch` around a command is for review.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('..', import.meta.url))
const HANDLER = /onError: \((\w+)(?:: \w+)?\) =>(?:(?!onError:|onSettled:|onSuccess:)[\s\S]){0,300}?\b(?:notice|setError|onError\?\.)\((?:(?!\n\n)[^;]){0,200}?\b\1\.message/g

function rawMessages(source: string): readonly string[] {
  return [...source.matchAll(HANDLER)].map((m) => m[0]).filter((text) => !text.includes('commandErrorText('))
}

describe('a command that failed is never shown as its raw message', () => {
  it('recognises the shape', () => {
    expect(rawMessages("onError: (e) => notice({ title: t('x'), message: e.message }),")).toHaveLength(1)
    expect(rawMessages('onError: (err) => {\n  hapticResult(false)\n  onError?.(err.message)\n},')).toHaveLength(1)
    expect(rawMessages('onError: (err) => setError(commandErrorText(t, err, err.message)),')).toHaveLength(0)
    expect(rawMessages("onError: (e: Error) => {\n  log.warn('x', 'y', { message: e.message })\n},")).toHaveLength(0)
  })

  it('finds none in src', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
    expect(files.length).toBeGreaterThan(500)
    expect(files.filter((f) => rawMessages(readFileSync(join(SRC, f), 'utf8')).length > 0)).toEqual([])
  })
})
