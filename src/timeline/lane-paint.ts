/** The colours of a timeline's detections and audio peaks, on the lanes and on the day tape: the hub display palette. */
import { audioPaint, audioScaleColors, getPaletteView, paintKind } from '../../shared/palette.js'
import { AUDIO_LEVEL_STEPS } from '../lib/audio-level.js'

/** Known detection subs → the three theater macros, so a heatmap slot without
 *  a live taxonomy map still paints person / vehicle / animal. */
export const FALLBACK_MACRO: Readonly<Record<string, string>> = {
  person: 'person',
  face: 'person',
  vehicle: 'vehicle',
  car: 'vehicle',
  truck: 'vehicle',
  bus: 'vehicle',
  motorcycle: 'vehicle',
  bicycle: 'vehicle',
  airplane: 'vehicle',
  boat: 'vehicle',
  train: 'vehicle',
  animal: 'animal',
  bird: 'animal',
  dog: 'animal',
  cat: 'animal',
  horse: 'animal',
  sheep: 'animal',
  cow: 'animal',
  elephant: 'animal',
  bear: 'animal',
  zebra: 'animal',
  giraffe: 'animal',
}

/** Color a class as its theater macro (person / vehicle / animal). */
export function classPaintColor(
  className: string,
  toMacro?: ReadonlyMap<string, string>,
): string {
  const macro = toMacro?.get(className) ?? FALLBACK_MACRO[className] ?? className
  return paintKind(getPaletteView(), macro)
}

/** Map a 0..1 tape intensity onto the live meter's 0..5 rung. */
function audioIntensityToRung(intensity: number): number {
  const t = Math.min(1, Math.max(0, intensity))
  if (t <= 0) return 0
  return Math.min(AUDIO_LEVEL_STEPS - 1, Math.ceil(t * AUDIO_LEVEL_STEPS) - 1)
}

/**
 * Colour an audio peak by intensity (0..1): the palette's audio hex, paler
 * when quiet. The six alphas are the gradient on that entry. The live meter
 * keeps its own green → red rungs (`audio-level.ts`).
 */
export function audioPeakColor(intensity: number): string {
  const audio = audioPaint(getPaletteView())
  return audioScaleColors()[audioIntensityToRung(intensity)] ?? audio.hex
}
