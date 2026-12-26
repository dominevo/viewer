import { readFileSync } from 'node:fs'
import { MutationObserver, onlineManager } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../query-client.js'

const EMBED_CLIENTS = ['pages/EmbedGridPage.tsx', 'embed/use-page-camera.ts'] as const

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

  it.each(EMBED_CLIENTS)('%s builds its client with the same rule', (file) => {
    const source = readFileSync(new URL(`../../../embed/src/${file}`, import.meta.url), 'utf8')
    const clients = source.split('new QueryClient(').slice(1)
    expect(clients.length).toBeGreaterThan(0)
    for (const body of clients) expect(body.slice(0, 300)).toContain('mutations: COMMAND_MUTATION_DEFAULTS')
  })
})
