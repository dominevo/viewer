/**
 * The designer's own vocabulary: the templates a form offers and the iPhone widget families it draws. The hub's v2
 * schema (planning#1399) has size classes and trees only, no templates, so these two lists live with the designer.
 */
import type { WidgetSizeClass } from '@dominevo/types'

/** The families the designer draws a widget in: the iPhone and lock-screen size classes of the schema. */
export const WIDGET_FAMILIES = ['small', 'medium', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline', 'accessoryCorner'] as const satisfies readonly WidgetSizeClass[]

export type WidgetFamily = (typeof WIDGET_FAMILIES)[number]

/** The starting points of the form, each one a set of preset trees (`widget-preset-trees.ts`). */
export const WIDGET_TEMPLATES = ['device-state', 'value', 'gauge', 'camera-snapshot', 'multi'] as const

export type WidgetTemplate = (typeof WIDGET_TEMPLATES)[number]
