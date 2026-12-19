import { describe, expect, it } from 'vitest'
import type { WalkieWatchRegistration } from 'dominevo-push-kit'
import { forgetWatchWalkie, readWalkieTokens, rememberWatchWalkie, WALKIE_WATCH_STORAGE_KEY, type WalkieTokenKit } from '../walkie-tokens.js'

const WATCH: WalkieWatchRegistration = { voipToken: 'wv-1', publicKeyJwk: '{"kty":"EC"}', keyFingerprint: 'fp-w' }

function memory() {
  const items = new Map<string, string>()
  return {
    items,
    getItem: async (key: string) => items.get(key) ?? null,
    setItem: async (key: string, value: string) => void items.set(key, value),
    removeItem: async (key: string) => void items.delete(key),
  }
}

function kit(overrides: Partial<WalkieTokenKit> = {}): WalkieTokenKit {
  return {
    isWalkieAvailable: true,
    pushToTalkToken: async () => 'ptt-1',
    parseWalkieWatchRegistration: (body) =>
      typeof body === 'object' && body !== null && Reflect.get(body, 'kind') === 'walkie-watch' ? WATCH : null,
    ...overrides,
  }
}

describe('walkie tokens', () => {
  it('keeps the watch registration across a restart: a fresh read still reports it, not "none"', async () => {
    const storage = memory()
    await rememberWatchWalkie(kit(), storage, { kind: 'walkie-watch' })
    expect(await readWalkieTokens(kit(), storage)).toEqual({ pttToken: 'ptt-1', watch: WATCH })
  })

  it('ignores a message from the watch that is not the registration', async () => {
    const storage = memory()
    await rememberWatchWalkie(kit(), storage, { kind: 'watch-state' })
    expect(storage.items.has(WALKIE_WATCH_STORAGE_KEY)).toBe(false)
  })

  it('forgetting the watch registration means a restart reports none', async () => {
    const storage = memory()
    await rememberWatchWalkie(kit(), storage, { kind: 'walkie-watch' })
    await forgetWatchWalkie(storage)
    expect((await readWalkieTokens(kit(), storage)).watch).toBeNull()
  })

  it('a damaged stored copy is no registration', async () => {
    const storage = memory()
    storage.items.set(WALKIE_WATCH_STORAGE_KEY, '{not json')
    expect((await readWalkieTokens(kit(), storage)).watch).toBeNull()
  })

  it('a binary without the walkie reports nothing, and a left channel reports a null token', async () => {
    expect(await readWalkieTokens(kit({ isWalkieAvailable: false }), memory())).toEqual({ pttToken: null, watch: null })
    expect((await readWalkieTokens(kit({ pushToTalkToken: async () => null }), memory())).pttToken).toBeNull()
  })
})
