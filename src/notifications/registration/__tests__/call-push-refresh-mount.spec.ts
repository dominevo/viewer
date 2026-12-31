/** What a sign-out owes is paid while signed out: the refresh is mounted at the root layout (planning#1756). */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('useCallPushRefresh', () => {
  it('is mounted by the root layout, and by nothing under the signed-in one', () => {
    expect(read('../../../../app/_layout.tsx')).toMatch(/\n {2}useCallPushRefresh\(\);?\n/)
    expect(read('../PushHubClientBridge.tsx')).not.toContain('useCallPushRefresh')
  })
})
