import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
// @ts-expect-error plain .mjs script
import { TONE_TOKENS, iconGaps, paletteGaps, readHubVocabulary, tileKindsWithoutLook, toneSwitchGaps } from '../lib/hub-vocabulary.mjs'
// @ts-expect-error plain .mjs script
import { tileKindGaps, toneCases } from '../check-kind-palette.mjs'
// @ts-expect-error plain .mjs script
import { TOKENS } from '../generate-native-palette.mjs'
// @ts-expect-error plain .mjs script
import { readIconNodes } from '../generate-catalog-icons.mjs'

interface FakeVocab {
  iconKeys: string[]
  tileKinds: string[]
  deviceTypes: string[]
  deviceTypeIconKey: (type: string) => string
  tonesOfKind: (kind: string) => string[]
}

/** A hub vocabulary that is complete: the baseline each test breaks one way. */
function vocab(overrides: Partial<FakeVocab> = {}): FakeVocab {
  return {
    iconKeys: ['lightbulb', 'box'],
    tileKinds: ['light', 'newkind'],
    deviceTypes: ['light', 'generic'],
    deviceTypeIconKey: (type) => (type === 'light' ? 'lightbulb' : 'box'),
    tonesOfKind: () => ['primary', 'muted'],
    ...overrides,
  }
}

describe('graphics maps are exhaustive against the hub vocabulary (planning#1409)', () => {
  it('is green for a complete vocabulary', () => {
    expect(iconGaps(vocab(), ['lightbulb', 'box'])).toEqual([])
    expect(paletteGaps(vocab(), TOKENS)).toEqual([])
    expect(toneSwitchGaps(vocab(), ['primary', 'muted'])).toEqual([])
  })

  it('names a device type whose icon is not a catalog key, with no generic glyph drawn instead', () => {
    const gaps = iconGaps(vocab({ deviceTypes: ['light', 'generic', 'kettle'], deviceTypeIconKey: (type) => (type === 'kettle' ? 'kettle-glyph' : type === 'light' ? 'lightbulb' : 'box') }), ['lightbulb', 'box'])
    expect(gaps.filter((g: string) => g.includes('"kettle"'))).toEqual(['device type "kettle" wears "kettle-glyph", which is not a catalog icon key'])
  })

  it('names a device type the hub forgot to map, which deviceTypeIconKey answers with the generic key', () => {
    const table: Record<string, string> = { light: 'lightbulb', generic: 'box', container: 'box' }
    const fallback = (type: string): string => table[type] ?? table.generic
    const gaps = iconGaps(vocab({ deviceTypes: ['light', 'generic', 'container', 'kettle'], deviceTypeIconKey: fallback }), ['lightbulb', 'box'])
    expect(gaps).toEqual(['device type "kettle" wears the generic icon "box": the hub has no icon mapped for it'])
  })

  it('names a catalog key and a device type icon that have no lucide node', () => {
    const gaps = iconGaps(vocab({ iconKeys: ['lightbulb', 'box', 'orphan'] }), ['box'])
    expect(gaps).toContain('device type "light" wears "lightbulb", which has no lucide node')
    expect(gaps).toContain('icon key "orphan" has no lucide node')
    expect(gaps).toContain('icon key "lightbulb" has no lucide node')
  })

  it('names a tile kind that paints nothing', () => {
    const empty = vocab({ tonesOfKind: (kind) => (kind === 'newkind' ? [] : ['primary']) })
    expect(tileKindsWithoutLook(empty)).toEqual(['newkind'])
    expect(iconGaps(empty, ['lightbulb', 'box'])).toEqual(['tile kind "newkind" has no tile look'])
  })

  it('names the palette token a tile kind tone needs that the native palette does not carry', () => {
    const without = TOKENS.filter((t: string) => t !== 'neutralFill')
    expect(paletteGaps(vocab(), without)).toEqual([
      'tile kind "light" tone "muted" needs palette token "neutralFill"',
      'tile kind "newkind" tone "muted" needs palette token "neutralFill"',
    ])
  })

  it('names a tone the viewer has no tokens for', () => {
    const gaps = paletteGaps(vocab({ tonesOfKind: (kind) => (kind === 'newkind' ? ['ultraviolet'] : ['primary']) }), TOKENS)
    expect(gaps).toEqual(['tile kind "newkind" paints tone "ultraviolet", which the viewer has no tokens for'])
  })

  it('names a tone tile-model has no case for', () => {
    expect(toneSwitchGaps(vocab(), ['primary'])).toEqual([
      'tile kind "light" paints tone "muted", which tile-model has no case for',
      'tile kind "newkind" paints tone "muted", which tile-model has no case for',
    ])
    const source = "function tonePalette(c, tone) {\n  switch (tone) {\n    case 'primary': return 1\n  }\n}\n"
    expect(toneCases(source)).toEqual(['primary'])
    expect(tileKindGaps(vocab(), source)).toContain('tile kind "newkind" paints tone "muted", which tile-model has no case for')
  })
})

describe('the published hub vocabulary is fully covered today', () => {
  const real = readHubVocabulary()

  it('has an icon, a node, a look and a palette for everything', () => {
    expect(iconGaps(real, readIconNodes().keys())).toEqual([])
    expect(paletteGaps(real, TOKENS)).toEqual([])
    expect(tileKindGaps(real)).toEqual([])
  })

  it('reads every tone a tile kind paints from the hub, each with a token triple', () => {
    for (const kind of real.tileKinds) for (const tone of real.tonesOfKind(kind)) expect(TONE_TOKENS[tone], `${kind}/${tone}`).toBeDefined()
  })

  it('keeps TONE_TOKENS in agreement with tile-model tonePalette', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../src/components/tiles/tile-model.ts'), 'utf8')
    const body = source.slice(source.indexOf('function tonePalette'))
    for (const [tone, t] of Object.entries(TONE_TOKENS as Record<string, { ink: string; fill: string; on: string }>)) {
      const line = body.split('\n').find((l) => l.includes(`case '${tone}'`)) ?? ''
      expect(line, tone).toContain(`fill: colors.${t.fill}`)
      expect(line, tone).toContain(`on: colors.${t.on}`)
      expect(line, tone).toContain(`ink: colors.${t.ink}`)
    }
  })
})
