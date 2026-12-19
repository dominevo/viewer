/**
 * camera-bar-fit — the camera bar's layout with the date's caption.
 *
 * The date pill wears a compact caption ("Yday", "3 Dec") instead of the bare day number, but
 * the caption may never cost a control its place: the bar is laid out FIRST with the day number,
 * and the caption is used only when the layout it produces moves no more behind `⋯` than that
 * one. Otherwise the pill falls back to the day number. The caption yields, controls do not.
 * The quality tier word is a text badge (planning#1197): it is the control, so it never yields.
 *
 * The ‹ › day arrows (planning#1294) yield too, but only when the line overflows even with every
 * right-hand control behind `⋯`: the date chip and the camera switch are the bar's floor and are
 * never shed.
 */
import { fitBarActions, type BarFit } from '../../../shell/bar-fit.js'
import type { ShellActionDecl } from '../../../shell/shell-frame-types.js'

export interface CameraBarFitInput {
  readonly available: number
  /** The left actions; the one with id `date` carries the caption. */
  readonly left: readonly ShellActionDecl[]
  readonly actions: readonly ShellActionDecl[]
  /** The quality tier word: the quality control IS this word (a text badge), so it is always drawn. */
  readonly qualityLabel: string | undefined
  readonly rightWidth: number
  /** The compact caption, tried first. */
  readonly compactCaption: string
  /** The bare day number, the fallback the bar is known to fit with. */
  readonly dayCaption: string
  /** Actions that sit behind `⋯` on a phone whatever the room (the camera switch). */
  readonly pinned?: readonly ShellActionDecl[]
  /** The actions and badges share one glass pill (planning#1219). */
  readonly pill?: boolean
  /** The left actions share one glass pill too (planning#1294). */
  readonly leftPill?: boolean
  /** The left pill is drawn compact (`GLASS_BAR_COMPACT`, planning#1374). */
  readonly leftCompact?: boolean
}

export interface CameraBarLayout {
  readonly fit: BarFit
  readonly left: readonly ShellActionDecl[]
  /** Which caption the date chip ended up with. */
  readonly dateCaption: string
}

/** The day-step arrows: the one part of the left group that gives way on a line too narrow for it. */
export const DAY_ARROW_IDS: readonly string[] = ['dayPrev', 'dayNext']

function withDateCaption(left: readonly ShellActionDecl[], caption: string): readonly ShellActionDecl[] {
  return left.map((a) => (a.id === 'date' ? { ...a, caption } : a))
}

function layout(input: CameraBarFitInput, caption: string): CameraBarLayout {
  const { available, actions, qualityLabel, rightWidth, pinned, pill, leftPill, leftCompact } = input
  const left = withDateCaption(input.left, caption)
  const captioned = actions.map((a) =>
    a.id === 'quality' && qualityLabel !== undefined ? { ...a, caption: qualityLabel } : a,
  )
  const run = (leftNow: readonly ShellActionDecl[]): BarFit =>
    fitBarActions({ available, left: leftNow, actions: captioned, rightWidth, ...(pinned === undefined ? {} : { pinned }), ...(pill === true ? { pill } : {}), ...(leftPill === true ? { leftPill } : {}), ...(leftCompact === true ? { leftCompact } : {}) })
  const fit = run(left)
  const bare = left.filter((a) => !DAY_ARROW_IDS.includes(a.id))
  if (bare.length === left.length) return { fit, left, dateCaption: caption }
  if (fit.used <= available) {
    // The arrows also yield to the highest-priority action (linked devices keeps precedence): when
    // it would sit behind `⋯` with them and flat without them, they go.
    const top = captioned.reduce((a, b) => ((b.priority ?? 0) > (a.priority ?? 0) ? b : a), captioned[0])
    if (top === undefined || !fit.overflow.includes(top)) return { fit, left, dateCaption: caption }
    const without = run(bare)
    if (without.used <= available && without.inline.includes(top)) return { fit: without, left: bare, dateCaption: caption }
    return { fit, left, dateCaption: caption }
  }
  return { fit: run(bare), left: bare, dateCaption: caption }
}

export function fitCameraBar(input: CameraBarFitInput): CameraBarLayout {
  const base = layout(input, input.dayCaption)
  if (input.compactCaption === input.dayCaption) return base
  const compact = layout(input, input.compactCaption)
  return compact.fit.overflow.length <= base.fit.overflow.length ? compact : base
}
