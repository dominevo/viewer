// i18n-ok-file: invented devices for the screenshots and the specs of the device page; never shown to an operator
/**
 * The kinds a newer hub describes with a page part, in the states each one has: what the hub's own builder writes for
 * invented devices (`scripts/generate-device-page-samples.mjs`), with its times moved to the present.
 */
import type { HeroModel } from '@dominevo/types'

import { parseHeroModel } from '../../hero/hero-parse.js'
import recorded from './hub-models.generated.json'

const YEAR = 365 * 86_400_000

/** A number near the moment of the recording is a time; everything else is as it was. */
function toPresent(value: unknown, shift: number): unknown {
  if (typeof value === 'number') return Math.abs(value - recorded.now) < YEAR ? value + shift : value
  if (Array.isArray(value)) return value.map((entry: unknown) => toPresent(entry, shift))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, toPresent(entry, shift)]))
}

export type KindSample = keyof typeof recorded.samples
const isSample = (name: string): name is KindSample => name in recorded.samples

function read(name: KindSample): HeroModel {
  const model = parseHeroModel(toPresent(recorded.samples[name], Date.now() - recorded.now))
  if (model === null) throw new Error(`${name}: the app cannot read this model`)
  return model
}

export const KIND_SAMPLE_NAMES: readonly KindSample[] = Object.keys(recorded.samples).filter(isSample)
export const kindSample = (name: KindSample): HeroModel => read(name)
export const kindSamples = (): ReadonlyMap<string, HeroModel> => new Map(KIND_SAMPLE_NAMES.map((name) => [name, read(name)]))
