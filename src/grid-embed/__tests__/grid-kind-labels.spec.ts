import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildGridEmbedConfig } from '../embed-config.js'
import { gridConfigSchema } from '../../../embed/src/embed/embed-grid-config'

/**
 * A wall tile names a detection's class the way the single view does: the
 * app's translated kind dictionary travels ONCE with the grid, so a tile whose
 * camera placed no indicator still reads "Person", not `person`.
 */
const base = {
  serverUrl: 'https://hub',
  token: 't',
  deviceIds: [1, 2],
  options: { showName: true, quality: 'auto' as const, layout: 'auto' as const },
  muted: true,
  paused: false,
}
const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8')

describe('the grid carries the kind words once', () => {
  it('builds them into the config and the page schema keeps them', () => {
    const config = buildGridEmbedConfig({ ...base, kindLabels: { person: 'Persona' } })
    expect(config.kindLabels).toEqual({ person: 'Persona' })
    expect(gridConfigSchema.parse(config).kindLabels).toEqual({ person: 'Persona' })
  })

  it('sends nothing when the dictionary is empty', () => {
    expect(buildGridEmbedConfig({ ...base, kindLabels: {} }).kindLabels).toBeUndefined()
  })

  it('a dictionary that arrives late is pushed, and the page applies it', () => {
    for (const f of ['GridLiveEmbed.tsx', 'GridLiveEmbed.web.tsx']) {
      expect(read(`src/grid-embed/${f}`), f).toContain("kind: 'setKindLabels'")
    }
    expect(read('embed/src/pages/EmbedGridPage.tsx')).toContain("case 'setKindLabels':")
  })

  it('both hosts read the app dictionary and the tile hands it to its boxes', () => {
    for (const f of ['GridLiveEmbed.tsx', 'GridLiveEmbed.web.tsx']) {
      expect(read(`src/grid-embed/${f}`), f).toContain('useEventKindLabels()')
    }
    expect(read('embed/src/pages/EmbedGridPage.tsx')).toContain('kindLabels={kindLabels}')
    expect(read('embed/src/components/GridTilePlayer.tsx')).toContain('kindLabels={kindLabels}')
  })
})
