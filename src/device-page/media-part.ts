/**
 * media-part — what a newer hub says of a media player for its page (planning#1422): what plays and where it is, the
 * transport, the volume and the sources, each only when the player takes it. Read and checked like the other parts:
 * `undefined` = the hub has not said, and the web card stays.
 */
import type { HeroAction, HeroCall, HeroModel, HeroText } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'
import { get, isHeroAction, isHeroCall, isNumber, listOf, partOf } from './page-parts.js'

const PHASES = ['unknown', 'off', 'on'] as const
export type MediaPhase = (typeof PHASES)[number]

export interface MediaSeek {
  /** Ms, as last reported. */
  readonly position: number
  readonly duration: number
  /** When `position` was true of a track that plays; `null` = it does not move. */
  readonly playingSince: number | null
  readonly call: HeroCall
  readonly valueArg: string
}
export interface MediaMute {
  /** `false` = the player never says it: a key that sends and claims nothing. */
  readonly reads: boolean
  readonly on: boolean | null
  readonly turnOn: HeroAction
  readonly turnOff: HeroAction
}
export interface MediaVolume {
  readonly level: number | null
  readonly set: { readonly min: number; readonly max: number; readonly step: number; readonly call: HeroCall; readonly valueArg: string } | null
  readonly down: HeroAction | null
  readonly up: HeroAction | null
  readonly mute: MediaMute | null
}
export interface MediaSource {
  readonly current: string | null
  readonly options: readonly string[]
  /** `null` = it is only shown. */
  readonly call: HeroCall | null
  readonly valueArg: string
}
export interface MediaShuffle {
  readonly on: boolean
  readonly turnOn: HeroAction
  readonly turnOff: HeroAction
}
export interface MediaRepeat {
  readonly current: string
  readonly options: readonly string[]
  readonly call: HeroCall
  readonly valueArg: string
}
export interface MediaPart {
  readonly phase: MediaPhase
  readonly title: HeroText
  readonly since: number | null
  readonly track: string | null
  readonly artist: string | null
  readonly seek: MediaSeek | null
  readonly transport: readonly HeroAction[]
  readonly volume: MediaVolume | null
  readonly source: MediaSource | null
  readonly shuffle: MediaShuffle | null
  readonly repeat: MediaRepeat | null
}

const isText = (value: unknown): value is string => typeof value === 'string'
const isTextOrNone = (value: unknown): value is string | null => value === null || isText(value)
const isNumberOrNone = (value: unknown): value is number | null => value === null || isNumber(value)
const isActionOrNone = (value: unknown): value is HeroAction | null => value === null || isHeroAction(value)
const isPhase = (value: unknown): value is MediaPhase => PHASES.some((phase) => phase === value)

const isSeek = (value: unknown): value is MediaSeek =>
  isNumber(get(value, 'position')) && isNumber(get(value, 'duration')) && isNumberOrNone(get(value, 'playingSince')) && isHeroCall(get(value, 'call')) && isText(get(value, 'valueArg'))
const isLevel = (value: unknown): value is NonNullable<MediaVolume['set']> => ['min', 'max', 'step'].every((key) => isNumber(get(value, key))) && isHeroCall(get(value, 'call')) && isText(get(value, 'valueArg'))
function isMute(value: unknown): value is MediaMute {
  const on = get(value, 'on')
  return typeof get(value, 'reads') === 'boolean' && (on === null || typeof on === 'boolean') && isHeroAction(get(value, 'turnOn')) && isHeroAction(get(value, 'turnOff'))
}
function isVolume(value: unknown): value is MediaVolume {
  const [set, mute] = [get(value, 'set'), get(value, 'mute')]
  return isNumberOrNone(get(value, 'level')) && (set === null || isLevel(set)) && isActionOrNone(get(value, 'down')) && isActionOrNone(get(value, 'up')) && (mute === null || isMute(mute))
}
function isSource(value: unknown): value is MediaSource {
  const call = get(value, 'call')
  return isTextOrNone(get(value, 'current')) && listOf(get(value, 'options'), isText) !== null && (call === null || isHeroCall(call)) && isText(get(value, 'valueArg'))
}

const isShuffle = (value: unknown): value is MediaShuffle => typeof get(value, 'on') === 'boolean' && isHeroAction(get(value, 'turnOn')) && isHeroAction(get(value, 'turnOff'))
const isRepeat = (value: unknown): value is MediaRepeat => isText(get(value, 'current')) && listOf(get(value, 'options'), isText) !== null && isHeroCall(get(value, 'call')) && isText(get(value, 'valueArg'))

export function statedMedia(model: HeroModel): MediaPart | undefined {
  const part = partOf(model, 'media')
  const [phase, title, since, track, artist] = [get(part, 'phase'), get(part, 'title'), get(part, 'since'), get(part, 'track'), get(part, 'artist')]
  const [seek, volume, source, shuffle, repeat] = [get(part, 'seek'), get(part, 'volume'), get(part, 'source'), get(part, 'shuffle'), get(part, 'repeat')]
  const transport = listOf(get(part, 'transport'), isHeroAction)
  if (!isPhase(phase) || !isHeroText(title) || transport === null || !isNumberOrNone(since) || !isTextOrNone(track) || !isTextOrNone(artist)) return undefined
  if (!(seek === null || isSeek(seek)) || !(volume === null || isVolume(volume)) || !(source === null || isSource(source))) return undefined
  if (!(shuffle === null || isShuffle(shuffle)) || !(repeat === null || isRepeat(repeat))) return undefined
  return { phase, title, since, track, artist, seek, transport, volume, source, shuffle, repeat }
}

/** Where the track is now: a track that plays moves on by the clock from its last report, never past its end. */
export function positionNow({ position, duration, playingSince }: Pick<MediaSeek, 'position' | 'duration' | 'playingSince'>, now: number): number {
  const moved = playingSince === null ? 0 : Math.max(0, now - playingSince)
  return Math.min(duration, Math.max(0, position + moved))
}
