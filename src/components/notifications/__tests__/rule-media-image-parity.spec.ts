/**
 * The picture-mode mirror (`rule-media-image.ts`) and the media schema against
 * the PUBLISHED hub ones (`@dominevo/types`, D897, D1249), over every
 * combination that matters.
 *
 * The mirror exists because those functions ship on the bare entry, which this
 * app imports for types only. A hub change to the modes, the default or the
 * clamp turns this red the day the types are bumped — and the save payload is
 * judged by the hub's own schema and `ncMediaPolicyError`, so the editor can
 * never write a policy the hub refuses.
 */
import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import {
  imageModesForKind as hubImageModesForKind,
  ncMediaPolicyError,
  normalizeNcMediaPolicy,
  resolveNcMediaImage as hubResolveNcMediaImage,
  NC_CLIP_POST_ROLL_DEFAULT_SEC as HUB_POST_ROLL_SEC,
  NC_CLIP_PRE_ROLL_DEFAULT_SEC as HUB_PRE_ROLL_SEC,
  NC_MEDIA_IMAGE_DEFAULT as HUB_DEFAULT,
  NC_MEDIA_IMAGE_MODES as HUB_MODES,
  NC_RULE_KIND_SPECS,
  NcMediaPolicySchema as HubMediaPolicySchema,
} from '@dominevo/types'
import {
  NcMediaImageSchema,
  NcMediaPolicySchema,
  type NcConditions,
  type NcDelivery,
  type NcMediaPolicy,
} from '../../../data/notification-center.js'
import {
  NC_MEDIA_IMAGE_DEFAULT,
  NC_MEDIA_IMAGE_MODES,
  imageModesForKind,
  normalizeMediaPolicy,
  resolveNcMediaImage,
} from '../rule-media-image.js'
import { NC_CLIP_POST_ROLL_DEFAULT_SEC, NC_CLIP_PRE_ROLL_DEFAULT_SEC, pruneMediaPolicy } from '../rule-editor.js'
import { ruleKindOf } from '@dominevo/types/client'

const KINDS = NC_RULE_KIND_SPECS.map((spec) => spec.kind)

/** Every picture state a rule can store — absent included — alone and beside footage. */
const MEDIA: readonly NcMediaPolicy[] = [undefined, ...HUB_MODES].flatMap((image) => {
  const picture: NcMediaPolicy = image !== undefined ? { image } : {}
  return [
    picture,
    { ...picture, gif: true, clip: true, clipPreRollSec: 5, profile: 'low', linkedCameras: 'each' },
    { ...picture, clip: true, clipPreRollSec: 3, clipPostRollSec: 7, live: true, devices: false },
  ]
})

/** Media as a hub or a sender may put it on the wire: current, retired and unknown. */
const WIRE: readonly Readonly<Record<string, unknown>>[] = [
  ...MEDIA,
  { image: 'scene-boxes' },
  { image: 'scene-boxes', showTriggerZone: true, showSubjectPath: true, clip: true },
  { attach: 'keyFrame', frame: 'boxed', zoneCrop: true },
  { image: 'boxed' },
  { image: null },
]

/**
 * One rule per kind. `lockMethods` is left out: the mirror keeps it a plain string (a method the
 * hub adds later must not drop the rule) where the published type is an enum, and no media rule reads it.
 */
const RULES: readonly { readonly delivery: NcDelivery; readonly conditions: Omit<NcConditions, 'lockMethods'> }[] = [
  { delivery: 'immediate', conditions: { classes: ['person'] } },
  { delivery: 'track-end', conditions: { zones: { ids: ['z1', 'z2'], match: 'all' } } },
  { delivery: 'device-event', conditions: {} },
  { delivery: 'device-event', conditions: { occupancy: { zoneId: 'z1', op: 'became-occupied', count: 1, sustainSeconds: 15 } } },
  { delivery: 'immediate', conditions: { audio: { hitPercent: 50, samplingSeconds: 5, dbThreshold: -40 } } },
  { delivery: 'system-event', conditions: { systemEvent: { kinds: ['node-offline'] } } },
  { delivery: 'system-event', conditions: { systemEvent: { kinds: ['alarm-armed'] } } },
]

describe('rule-media-image mirrors the hub', () => {
  it('the mode list, its order and the default', () => {
    expect(NC_MEDIA_IMAGE_MODES).toEqual(HUB_MODES)
    expect(NC_MEDIA_IMAGE_DEFAULT).toBe(HUB_DEFAULT)
    expect([...NcMediaImageSchema.options].sort()).toEqual([...HUB_MODES].sort())
  })

  it('the modes each kind can honour', () => {
    expect(KINDS.length).toBeGreaterThan(5)
    for (const kind of KINDS) expect(imageModesForKind(kind), kind).toEqual(hubImageModesForKind(kind))
  })

  it('the per-kind resolution, for every stored state', () => {
    for (const media of MEDIA) {
      for (const kind of KINDS) {
        expect(resolveNcMediaImage(media, kind), `${kind} ${JSON.stringify(media)}`).toBe(hubResolveNcMediaImage(media, kind))
      }
    }
  })

  it('the load-time normalisation, rule by rule', () => {
    for (const rule of RULES) {
      for (const media of MEDIA) {
        expect(normalizeMediaPolicy(media, rule), `${JSON.stringify(rule)} ${JSON.stringify(media)}`).toEqual(
          normalizeNcMediaPolicy(media, rule),
        )
      }
    }
  })

  it('what the schema reads off the wire, retired values and unknown keys included', () => {
    for (const wire of WIRE) {
      const hub = HubMediaPolicySchema.safeParse(wire)
      const mirror = NcMediaPolicySchema.safeParse(wire)
      expect(mirror.success, JSON.stringify(wire)).toBe(hub.success)
      expect(mirror.data, JSON.stringify(wire)).toEqual(hub.data)
    }
  })
})

describe('the clip window defaults', () => {
  it('are the hub\'s: the save drops a value equal to them, and the hub then cuts its own', () => {
    expect(NC_CLIP_PRE_ROLL_DEFAULT_SEC).toBe(HUB_PRE_ROLL_SEC)
    expect(NC_CLIP_POST_ROLL_DEFAULT_SEC).toBe(HUB_POST_ROLL_SEC)
  })
})

/**
 * Every field of the hub's policy, set to a legal value that is not its default. A field the hub adds is missing
 * here, and the first case below fails until it is listed and the save keeps it.
 */
const EVERY_FIELD: Required<z.output<typeof HubMediaPolicySchema>> = {
  image: 'crop',
  gif: true,
  clip: true,
  audio: true,
  live: true,
  liveTransport: 'hls',
  liveProfile: 'mid',
  devices: false,
  clipPreRollSec: 3,
  clipPostRollSec: 7,
  clipSpeed: 4,
  profile: 'high',
  linkedCameras: 'each',
  primaryCameras: [{ deviceId: 7, cameraId: 3 }],
  wakeSleepingCamera: false,
}

describe('the save payload', () => {
  it('knows every field the hub stores', () => {
    expect(Object.keys(EVERY_FIELD).sort()).toEqual(Object.keys(HubMediaPolicySchema.shape).sort())
  })

  it('keeps every one of them: a sensor rule can carry them all', () => {
    const sensor = { delivery: 'device-event', conditions: {} } as const
    expect(ruleKindOf(sensor)).toBe('sensor')
    const stored = HubMediaPolicySchema.parse(EVERY_FIELD)
    expect(ncMediaPolicyError(stored, sensor)).toBeNull()
    const saved = pruneMediaPolicy(normalizeMediaPolicy(NcMediaPolicySchema.parse(stored), sensor), 'sensor')
    expect(saved).toEqual(stored)
  })

  it('passes the hub\'s schema unchanged and its save guard, for every kind and every stored policy', () => {
    for (const rule of RULES) {
      const kind = ruleKindOf(rule)
      for (const media of MEDIA) {
        const saved = pruneMediaPolicy(normalizeMediaPolicy(media, rule), kind)
        const label = `${kind} ${JSON.stringify(media)}`
        expect(HubMediaPolicySchema.parse(saved), label).toEqual(saved)
        expect(ncMediaPolicyError(saved, rule), label).toBeNull()
      }
    }
  })

  it('stores the picture the hub would store: absent stays absent', () => {
    for (const rule of RULES) {
      const kind = ruleKindOf(rule)
      if (!NC_RULE_KIND_SPECS.find((spec) => spec.kind === kind)?.carriesMedia) continue
      for (const media of MEDIA) {
        const saved = pruneMediaPolicy(normalizeMediaPolicy(media, rule), kind)
        expect(saved.image, `${kind} ${JSON.stringify(media)}`).toBe(normalizeNcMediaPolicy(media, rule).image)
      }
    }
  })
})
