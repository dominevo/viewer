/**
 * catalog-icon-component — an icon-catalog key as a `LucideIcon`-shaped component, so the places that
 * take an icon component (`EmptyState`, `MenuRow`, a badge, a menu item) can draw any of the catalog's
 * glyphs from a NAME. One component per canonical key, created once: a stable identity keeps React from
 * remounting the glyph on every render.
 */
import React from 'react'
import { canonicalIconKey } from '@dominevo/types/client'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { ICON_NODES } from '../lib/icon-nodes.generated.js'
import type { LucideIcon } from '../lib/icons.js'

interface GlyphProps {
  readonly size?: number | string
  readonly color?: string
  readonly strokeWidth?: number | string
}

const made = new Map<string, LucideIcon>()

/** The glyph for a catalog key (an old spelling resolves); `undefined` when the catalog does not know it. */
export function catalogIconComponent(name: string): LucideIcon | undefined {
  const key = canonicalIconKey(name.trim().toLowerCase())
  if (key === undefined || ICON_NODES[key] === undefined) return undefined
  const known = made.get(key)
  if (known !== undefined) return known
  const Glyph = ({ size, color, strokeWidth }: GlyphProps): React.JSX.Element =>
    React.createElement(CatalogIcon, {
      iconKey: key,
      size: typeof size === 'number' ? size : Number(size ?? 24),
      color: color ?? 'currentColor',
      ...(strokeWidth !== undefined ? { strokeWidth: Number(strokeWidth) } : {}),
    })
  Glyph.displayName = `CatalogGlyph(${key})`
  // icon-boundary: lucide's component type carries forwardRef/static members a plain glyph never uses; callers only render it with size and color
  const component = Glyph as unknown as LucideIcon
  made.set(key, component)
  return component
}
