/**
 * app-icons — the icon NAMES the hub sends (a lucide name) mapped to this app's
 * own icon set: the few bundled glyphs first, then ANY key of the full icon catalog (`users`, `server`,
 * `shield`, …, drawn by `CatalogIcon`). A name neither knows is the neutral glyph.
 */
import { shouldAttachSnapshotBearer } from '../data/snapshot-image-auth.js'
import type { AppIcon } from './app-catalog.js'
import { catalogIconComponent } from './catalog-icon-component.js'
import {
  Archive,
  Bell,
  Calendar,
  Camera,
  ChartLine,
  Clapperboard,
  Cpu,
  Database,
  GitBranch,
  Globe,
  Hammer,
  Home,
  Layers,
  Library,
  Lock,
  MapPin,
  Monitor,
  Network,
  Plug,
  Puzzle,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Terminal,
  Video,
  type LucideIcon,
} from '../lib/icons.js'

const ICONS: Readonly<Record<string, LucideIcon>> = {
  archive: Archive,
  bell: Bell,
  calendar: Calendar,
  camera: Camera,
  'chart-line': ChartLine,
  clapperboard: Clapperboard,
  'line-chart': ChartLine,
  cpu: Cpu,
  database: Database,
  'git-branch': GitBranch,
  globe: Globe,
  hammer: Hammer,
  home: Home,
  house: Home,
  library: Library,
  lock: Lock,
  'map-pin': MapPin,
  monitor: Monitor,
  network: Network,
  plug: Plug,
  puzzle: Puzzle,
  'scroll-text': ScrollText,
  search: Search,
  settings: Settings,
  sparkles: Sparkles,
  terminal: Terminal,
  video: Video,
}

export function appIconFor(name: string): LucideIcon {
  return ICONS[name.trim().toLowerCase()] ?? catalogIconComponent(name) ?? Layers
}

/**
 * Where the hub serves an image icon an addon ships. The asset path keeps its
 * slashes; each segment is encoded. `dark` picks `darkAsset` when the app has one.
 */
export function appIconImageUrl(serverUrl: string, addonId: string, icon: Extract<AppIcon, { kind: 'image' }>, dark: boolean): string {
  return addonAssetUrl(serverUrl, addonId, dark && icon.darkAsset !== undefined ? icon.darkAsset : icon.asset)
}

/** Where the hub serves a file an addon ships (an icon, a plugin bundle). */
export function addonAssetUrl(serverUrl: string, addonId: string, asset: string): string {
  const path = asset.split('/').map(encodeURIComponent).join('/')
  return `${serverUrl.replace(/\/+$/, '')}/api/addon-assets/${encodeURIComponent(addonId)}/${path}`
}

export interface AppIconRequest {
  readonly uri: string
  readonly headers?: Record<string, string>
}

/** The image request for an app icon; authenticated exactly as a snapshot is. */
export function appIconRequest(
  platform: string,
  serverUrl: string,
  addonId: string,
  icon: Extract<AppIcon, { kind: 'image' }>,
  dark: boolean,
  token: string | null,
): AppIconRequest {
  return assetRequest(platform, appIconImageUrl(serverUrl, addonId, icon, dark), token)
}

/** The request for an addon asset (a plugin bundle); authenticated exactly as a snapshot is. */
export function addonAssetRequest(platform: string, serverUrl: string, addonId: string, asset: string, token: string | null): AppIconRequest {
  return assetRequest(platform, addonAssetUrl(serverUrl, addonId, asset), token)
}

function assetRequest(platform: string, uri: string, token: string | null): AppIconRequest {
  return shouldAttachSnapshotBearer({ platform, uri, token }) && token !== null ? { uri, headers: { Authorization: `Bearer ${token}` } } : { uri }
}

/** What to draw: the image while it loads fine, the glyph (named or default) once it failed. */
export function appIconDrawing(icon: AppIcon, failed: boolean): { readonly kind: 'image' } | { readonly kind: 'glyph'; readonly name: string } {
  if (icon.kind === 'image' && !failed) return { kind: 'image' }
  return { kind: 'glyph', name: icon.kind === 'glyph' ? icon.name : 'layers' }
}
