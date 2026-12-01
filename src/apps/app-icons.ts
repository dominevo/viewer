/**
 * app-icons — the icon NAMES the hub sends (a lucide name) mapped to this app's
 * own icon set. A name nobody mapped is the neutral glyph.
 */
import type { AppIcon } from './app-catalog.js'
import {
  Archive,
  Bell,
  Calendar,
  Camera,
  ChartLine,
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
  settings: Settings,
  sparkles: Sparkles,
  terminal: Terminal,
  video: Video,
}

export function appIconFor(name: string): LucideIcon {
  return ICONS[name.trim().toLowerCase()] ?? Layers
}

/**
 * Where the hub serves an image icon an addon ships. The asset path keeps its
 * slashes; each segment is encoded. `dark` picks `darkAsset` when the app has one.
 */
export function appIconImageUrl(serverUrl: string, addonId: string, icon: Extract<AppIcon, { kind: 'image' }>, dark: boolean): string {
  const asset = dark && icon.darkAsset !== undefined ? icon.darkAsset : icon.asset
  const path = asset.split('/').map(encodeURIComponent).join('/')
  return `${serverUrl.replace(/\/+$/, '')}/api/addon-assets/${encodeURIComponent(addonId)}/${path}`
}
