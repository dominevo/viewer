import { readFileSync } from 'node:fs'
import { MutationObserver, onlineManager } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../query-client.js'

/** Where the embed pages build their query clients, and how many each has: the player page's is in its hook. */
const EMBED_CLIENTS = [
  ['pages/EmbedGridPage.tsx', 1],
  ['embed/use-page-camera.ts', 1],
  ['pages/EmbedPlayerPage.tsx', 0],
] as const

describe('a command given while offline is never run later', () => {
  afterEach(() => onlineManager.setOnline(true))

  it('is attempted at once, fails, and does not run again when the network returns', async () => {
    onlineManager.setOnline(false)
    const client = createQueryClient()
    client.mount()
    const send = vi.fn(() => Promise.reject(new Error('no link')))
    const observer = new MutationObserver(client, { mutationFn: send })
    const outcome = observer.mutate().then(
      () => 'done',
      () => 'failed',
    )

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(await outcome).toBe('failed')
    expect(observer.getCurrentResult().isPaused).toBe(false)

    onlineManager.setOnline(true)
    await client.resumePausedMutations()
    expect(send).toHaveBeenCalledTimes(1)
    client.unmount()
  })

  it.each(EMBED_CLIENTS)('%s builds its %i client(s) with the same rule', (file, count) => {
    const source = readFileSync(new URL(`../../../embed/src/${file}`, import.meta.url), 'utf8')
    const clients = source.split('new QueryClient(').slice(1)
    expect(clients).toHaveLength(count)
    for (const body of clients) expect(body.slice(0, 300)).toContain('mutations: COMMAND_MUTATION_DEFAULTS')
  })
})
