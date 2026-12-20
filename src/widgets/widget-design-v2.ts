/**
 * The `WidgetDesign` v2 document the app writes and hands to the native widgets (planning#1399): a tree of
 * primitives per size class plus `sources`. The hub's schema package does not publish v2 yet, so this is the app's
 * own envelope check; the full tree is validated (leniently, per element) by the native decoder. The format is
 * described in `docs/widget-engine-1399-schema.md`.
 */
import { z } from 'zod'

export const WIDGET_DESIGN_TAPS = ['open-device', 'open-camera-live', 'open-app', 'primary-action'] as const

/** One node of a size tree: `kind` plus the props of that kind. */
export interface WidgetNodeJson {
  readonly kind: string
  readonly [prop: string]: unknown
}

const sourceSchema = z.looseObject({ key: z.string().min(1), kind: z.string().min(1) })

const styleSchema = z.looseObject({
  colorRole: z.string().optional(),
  category: z.string().optional(),
  icon: z.string().optional(),
})

/** The envelope of a v2 design: what the app and the account list rely on; trees are opaque here. */
export const WidgetDesignV2Schema = z.looseObject({
  version: z.literal(2),
  id: z.string().min(1),
  name: z.string().min(1),
  families: z.array(z.string()).min(1),
  sources: z.array(sourceSchema),
  style: styleSchema.optional(),
  sizes: z.record(z.string(), z.looseObject({ kind: z.string() })),
  tap: z.enum(WIDGET_DESIGN_TAPS),
})

export type WidgetDesignV2 = z.infer<typeof WidgetDesignV2Schema>
export type WidgetSourceJson = z.infer<typeof sourceSchema>
export type WidgetStyleJson = z.infer<typeof styleSchema>

/** The most designs one list holds (the native list ceiling). */
export const WIDGET_DESIGNS_LIST_MAX = 64
