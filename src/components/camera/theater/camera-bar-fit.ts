/**
 * camera-bar-fit — the camera bar's layout with the date's caption.
 *
 * The date chip wears a compact caption ("Yday", "3 Dec") instead of the bare day number, but
 * the caption may never cost a control its place: the bar is laid out FIRST with the day number
 * (the chip the bar was drawn and approved with), and the caption is used only when the layout
 * it produces moves no more behind `⋯` than that one and keeps the tier word the number kept.
 * Otherwise the chip falls back to the day number. The caption yields, controls do not.
 */
import { fitBarActions, type BarFit } from '../../../shell/bar-fit.js'
import type { ShellActionDecl } from '../../../shell/shell-frame-types.js'

export interface CameraBarFitInput {
  readonly available: number
  /** The left actions; the one with id `date` carries the caption. */
  readonly left: readonly ShellActionDecl[]
  readonly actions: readonly ShellActionDecl[]
  /** The quality tier word, shown beside the gauge while there is room. */
  readonly qualityLabel: string | undefined
  readonly rightWidth: number
  /** The compact caption, tried first. */
  readonly compactCaption: string
  /** The bare day number, the fallback the bar is known to fit with. */
  readonly dayCaption: string
}

export interface CameraBarLayout {
  readonly fit: BarFit
  readonly left: readonly ShellActionDecl[]
  /** Which caption the date chip ended up with. */
  readonly dateCaption: string
  readonly tierWord: boolean
}

function withDateCaption(left: readonly ShellActionDecl[], caption: string): readonly ShellActionDecl[] {
  return left.map((a) => (a.id === 'date' ? { ...a, caption } : a))
}

function layout(input: CameraBarFitInput, caption: string): CameraBarLayout {
  const { available, actions, qualityLabel, rightWidth } = input
  const left = withDateCaption(input.left, caption)
  const captioned = actions.map((a) =>
    a.id === 'quality' && qualityLabel !== undefined ? { ...a, caption: qualityLabel } : a,
  )
  const withTier = fitBarActions({ available, left, actions: captioned, rightWidth })
  if (withTier.overflow.length === 0) return { fit: withTier, left, dateCaption: caption, tierWord: true }
  return { fit: fitBarActions({ available, left, actions, rightWidth }), left, dateCaption: caption, tierWord: false }
}

export function fitCameraBar(input: CameraBarFitInput): CameraBarLayout {
  const base = layout(input, input.dayCaption)
  if (input.compactCaption === input.dayCaption) return base
  const compact = layout(input, input.compactCaption)
  const keepsControls = compact.fit.overflow.length <= base.fit.overflow.length
  const keepsTier = compact.tierWord || !base.tierWord
  return keepsControls && keepsTier ? compact : base
}
