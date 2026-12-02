/**
 * media-routes — where the media surface lives and what its sections are.
 *
 * The surface is the `/media` native route the media addon declares as its
 * shell app. Home, Series and Movies share one header and one floating capsule;
 * a series page and the player are full screens above them.
 */
import type { Href } from 'expo-router'

export const MEDIA_HOME: Href = '/media'
export const MEDIA_SEARCH: Href = '/media/search'
export const MEDIA_SETTINGS: Href = '/media/settings'

export type MediaSection = 'home' | 'series' | 'movies'

export interface MediaSectionSpec {
  readonly id: MediaSection
  readonly href: Href
  /** Path segment to match the active section on. */
  readonly path: string
  /** Full i18n key of the label (a literal, so the i18n census reads it). */
  readonly labelKey: string
}

export const MEDIA_SECTIONS: readonly MediaSectionSpec[] = [
  { id: 'home', href: '/media', path: '/media', labelKey: 'media.nav.home' },
  { id: 'series', href: '/media/series', path: '/media/series', labelKey: 'media.nav.series' },
  { id: 'movies', href: '/media/movies', path: '/media/movies', labelKey: 'media.nav.movies' },
]

/** The section a pathname belongs to; Home for the group root and anything unknown. */
export function activeMediaSection(pathname: string): MediaSection {
  if (pathname === '/media/series' || pathname.startsWith('/media/series/')) return 'series'
  if (pathname === '/media/movies' || pathname.startsWith('/media/movies/')) return 'movies'
  return 'home'
}

export function seriesHref(seriesId: string): Href {
  return `/media/series/${encodeURIComponent(seriesId)}` as Href
}

export function playHref(itemId: string): Href {
  return `/media/play/${encodeURIComponent(itemId)}` as Href
}

/** Where a tapped item goes: a movie or an episode plays, a series opens its page. */
export function itemHref(item: { readonly id: string; readonly kind: 'series' | 'movie' | 'episode' }): Href {
  return item.kind === 'series' ? seriesHref(item.id) : playHref(item.id)
}
