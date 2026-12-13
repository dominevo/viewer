/**
 * StatusPill — the plugin kit's one status vocabulary (`online | degraded | failed | updating |
 * offline | unknown`), drawn with the viewer's `Badge` plus a glyph so the meaning is never
 * colour alone. `unknown` is dashed and neutral: not-yet-known is not "offline".
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { HelpCircle, Check, RefreshCw, TriangleAlert, WifiOff, XCircle, type LucideIcon } from '../../lib/icons.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { Badge, type BadgeSize } from './Badge.js'
import { statusLook, type StatusGlyph, type StatusKind } from './status-pill-model.js'

const GLYPHS: Readonly<Record<StatusGlyph, LucideIcon>> = {
  check: Check,
  alert: TriangleAlert,
  cross: XCircle,
  refresh: RefreshCw,
  'wifi-off': WifiOff,
  help: HelpCircle,
}

export interface StatusPillProps {
  readonly status: StatusKind
  /** Replaces the vocabulary's own word (`Online` → `3 nodes up`). */
  readonly label?: string
  readonly size?: BadgeSize
  /** Host API 6: a catalog glyph in place of the vocabulary's own (`server`, `shield`, …). The word still carries the meaning. */
  readonly icon?: string
}

export function StatusPill({ status, label, size = 'md', icon }: StatusPillProps): React.JSX.Element {
  const { t } = useTranslation()
  const look = statusLook(status)
  const Glyph = icon !== undefined ? kitIconFor(icon) : GLYPHS[look.glyph]
  return (
    <Badge
      label={label ?? t(look.labelKey, { defaultValue: look.fallback })}
      tone={look.tone}
      look={look.look}
      dashed={look.dashed}
      size={size}
      renderIcon={(color, px) => <Glyph size={px} color={color} />}
    />
  )
}
