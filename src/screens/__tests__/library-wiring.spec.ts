/**
 * Source guards for the Events → Library rename (2026-08-16). The viewer cannot
 * mount components here (vitest node env, no renderer), so the wiring is
 * asserted on the source in the style of `events-search-confirm-wiring.spec.ts`.
 * Each assertion names the defect it holds shut.
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
/** The Settings tab is a shell over four segment files; read them as one. */
const SETTINGS_FILES = [
  'src/screens/SettingsScreen.tsx',
  'src/screens/settings/ViewingSegment.tsx',
  'src/screens/settings/AppSegment.tsx',
  'src/screens/settings/AdvancedSegment.tsx',
] as const
const readSettings = (): string => SETTINGS_FILES.map(read).join('\n')

describe('the Library shell owns the Events subsection and the feature ones', () => {
  it('LibraryScreen mounts Events — and no Media gallery or Exports page', () => {
    // The Media gallery left the app on 2026-12-15 (the Notifications app's Activity lists every
    // export and notification file); a leftover that still describes it reads as verification.
    const src = read('src/screens/LibraryScreen.tsx')
    expect(src).toContain('<EventsScreen')
    expect(src).not.toContain('ArtifactsScreen')
    expect(src).not.toContain('<ExportsScreen')
    expect(existsSync(join(ROOT, 'src/screens/ExportsScreen.tsx'))).toBe(false)
    expect(existsSync(join(ROOT, 'src/screens/artifacts'))).toBe(false)
    expect(existsSync(join(ROOT, 'src/components/artifacts'))).toBe(false)
  })

  it('the Events page draws no header of its own: the Library scope bar spent the inset', () => {
    expect(read('src/screens/EventsScreen.tsx')).not.toContain('ScreenHeader')
    expect(read('src/screens/LibraryScreen.tsx')).toMatch(/<EventsScreen\s*\/>/)
  })

  it('follows a track deep link onto the Events section', () => {
    const src = read('src/screens/LibraryScreen.tsx')
    expect(src).toContain("if (hasTrackLink) setSection('events')")
  })

  it('does not smuggle in a Videoclips subsection', () => {
    const src = read('src/screens/LibraryScreen.tsx')
    expect(src.toLowerCase()).not.toContain('videoclip')
  })
})

describe('the routes that already exist keep resolving', () => {
  it('the /events tab mounts the Library shell, so `dominevo://events` still lands', () => {
    // The route name stays `events`: every shared deep link
    // (`dominevo://events?trackId=…&deviceId=…`) is spelled that way.
    const src = read('app/(app)/(active-app)/(viewer)/(tabs)/events.tsx')
    expect(src).toContain('LibraryScreen')
    expect(src).not.toContain('EventsScreen')
  })

  it('/artifacts and /exports redirect to the Library — a bookmark or an old deep link does not 404', () => {
    for (const route of ['app/(app)/(active-app)/(viewer)/artifacts.tsx', 'app/(app)/(active-app)/(viewer)/exports.tsx']) {
      const src = read(route)
      expect(src, route).toContain('<Redirect href="/events" />')
      expect(src, route).not.toContain('Screen')
    }
  })

  it('Settings does not link Artifacts', () => {
    expect(readSettings()).not.toContain("router.push('/artifacts')")
  })

  it('Settings no longer lists Exports — that page now lives in the Library', () => {
    const src = readSettings()
    expect(src).not.toContain("router.push('/exports')")
  })

  it('Settings has no share/import section', () => {
    const src = readSettings()
    expect(src).not.toContain('ViewerSettingsShareSection')
  })

  it('the camera screen never pushes the stacked /exports page', () => {
    // The theater's own export flow went with the timebar's capture menu on
    // 2026-09-02 (`TimelineToolbarInline`) — the operator took snapshot and
    // recording off a bar that now belongs to a whole VIEW rather than one
    // camera. What this file still holds is the rule that outlived it: nothing
    // routes to the stacked page, which is an alias for old deep links only.
    const src = read('src/screens/CameraDetailScreen.tsx')
    expect(src).not.toContain("router.push('/exports')")
    expect(src).not.toContain('section=exports')
  })

  it('TheaterTimeline JSDoc does not close the props type with a stray brace', () => {
    // Metro's TypeScript parse treats `*/}` as end-of-type. A 2026-08-16
    // comment "Library > Exports. */}" made `eas update` fail at export.
    const src = read('src/components/camera/theater/TheaterTimeline.tsx')
    expect(src).not.toContain('Exports. */}')
  })
})

describe('the tab bar says Library, not Events', () => {
  it('the events tab reads its label from `nav.library` while keeping its route', () => {
    // The list moved to `nav-items.ts` on 2026-08-20 — the side rail is mounted
    // by the camera detail too now, and two copies of the destinations would be
    // two answers to "which one is highlighted".
    const src = read('src/navigation/nav-items.ts')
    expect(src).toMatch(
      /\{\s*name:\s*'events',\s*href:\s*'\/events',\s*key:\s*'library',\s*segment:\s*'\/events'/,
    )
  })
})

describe('Notifications is a hidden tab route, entered from the HomeBar bell (#883)', () => {
  it('is not a bottom-bar item: the bar is Cameras, Wall, Library, Alerts, Settings', () => {
    const src = read('src/navigation/nav-items.ts')
    const items = [...src.matchAll(/name:\s*'(\w+)'/g)].map((m) => m[1])
    expect(items.slice(0, 5)).toEqual(['cameras', 'wall', 'events', 'alerts', 'settings'])
  })

  it('the tab file mounts the same Notification Center the stacked route did', () => {
    const src = read('app/(app)/(active-app)/(viewer)/(tabs)/notifications.tsx')
    expect(src).toContain('NotificationCenterScreen')
  })

  it('Settings no longer pushes the stacked notifications page', () => {
    const src = readSettings()
    expect(src).not.toContain("router.push('/settings/notifications')")
  })

  it('the stacked /settings/notifications route stays an alias', () => {
    const src = read('app/(app)/(active-app)/(viewer)/settings/notifications.tsx')
    expect(src).toContain('<NotificationCenterScreen')
  })

  it('labels the tab Notifications / Notifiche', () => {
    const en = JSON.parse(read('locales/en.json')) as { nav: Record<string, string> }
    const it = JSON.parse(read('locales/it.json')) as { nav: Record<string, string> }
    expect(en.nav.notifications).toBe('Notifications')
    expect(it.nav.notifications).toBe('Notifiche')
  })
})

describe('LibraryScreen wires the admin-only Retrain tab', () => {
  it('mounts RetrainScreen for the retrain section', () => {
    const src = read('src/screens/LibraryScreen.tsx')
    expect(src).toContain('<RetrainScreen')
    expect(src).toContain("import { RetrainScreen } from './retrain/RetrainScreen.js'")
  })

  it('clamps retrain the same way as review when the session lacks the feature', () => {
    const src = read('src/screens/LibraryScreen.tsx')
    // Fail-closed in ONE expression: a section the session is not offered
    // (a feature it does not hold, Scenes while its flag is off) is Events.
    expect(src).toContain("librarySectionsFor(granted).includes(section) ? section : 'events'")
    expect(src).toMatch(/visibleSection === 'retrain'/)
  })
})

describe('LibraryScreen wires the feature-gated Review tab (D921)', () => {
  it('mounts FaceReviewScreen for the review section', () => {
    const src = read('src/screens/LibraryScreen.tsx')
    expect(src).toContain('<FaceReviewScreen')
    expect(src).toContain("import { FaceReviewScreen } from './faces/FaceReviewScreen.js'")
  })

  it('gates the tab (and section param) on the hub-confirmed features — never a local guess', () => {
    const src = read('src/screens/LibraryScreen.tsx')
    expect(src).toContain("import { useGrantedFeatures } from '../data/use-me.js'")
    expect(src).toContain('const granted = useGrantedFeatures()')
    expect(src).not.toContain('const isAdmin = useIsAdmin()')
    expect(src).toContain('buildLibrarySections(t, granted)')
    expect(src).toContain("librarySectionsFor(granted).includes(section) ? section : 'events'")
    expect(src).toMatch(/visibleSection === 'review'/)
    expect(src).toContain("librarySectionFromParams(params, granted)")
    expect(src).toContain("librarySectionFromParam(params.section, granted)")
  })

  it('FaceReviewScreen does not itself re-implement an admin check — the shell already gated it', () => {
    // Every other admin surface in the app (SettingsScreen's admin rows) relies
    // on the SAME hub-confirmed session grade, never a locally-cached guess —
    // this screen inherits that guarantee from being mounted only when the
    // shell already confirmed it, rather than re-deriving admin-ness itself.
    const src = read('src/screens/faces/FaceReviewScreen.tsx')
    expect(src).not.toContain("from '../../data/use-me.js'")
    expect(src).not.toContain('useIsAdmin()')
  })
})

describe('co-moving track groups are DELETED, not kill-switched (D330)', () => {
  it('leaves no Groups screen, component folder or data layer behind', () => {
    expect(existsSync(join(ROOT, 'src/screens/groups'))).toBe(false)
    expect(existsSync(join(ROOT, 'src/components/groups'))).toBe(false)
    expect(existsSync(join(ROOT, 'src/data/track-groups.ts'))).toBe(false)
    expect(existsSync(join(ROOT, 'src/data/use-track-groups.ts'))).toBe(false)
    expect(existsSync(join(ROOT, 'embed/src/embed/groups-as-tracks.ts'))).toBe(false)
  })

  it('leaves no kill switch and no Groups section in the Library shell', () => {
    const sections = read('src/screens/library-sections.ts')
    expect(sections).not.toContain('GROUPS_ENABLED')
    expect(sections).not.toContain("'groups'")
    expect(read('src/screens/LibraryScreen.tsx')).not.toContain('Groups')
  })

  it('calls no cap method that is off the wire', () => {
    const client = read('embed/src/embed/events-client.ts')
    expect(client).not.toContain('listGroups')
    expect(client).not.toContain('getGroup')
  })
})

// Cross-REPO parity guard: it reads the admin-ui of dominevo-server, which
// exists only in the nested working layout (this repo checked out inside
// dominevo-server). Standalone CI has no ../packages — the guard would fail on
// ENOENT there, which says nothing about the wording it pins. skipIf keeps it
// honest: enforced wherever the sibling exists, skipped where it cannot run.
//
// Il file PUNTATO e' cambiato il 2026-08-26: la ricerca globale della admin UI ha
// estratto le voci di sidebar da `AppLayout.tsx` — dove erano costanti inline
// dentro il componente — in `lib/nav-items.ts`, perche' sidebar e indice di
// ricerca chiamassero lo stesso builder invece di due liste destinate a
// divergere. La parola pinnata non e' cambiata; e' cambiato dove vive.
const ADMIN_NAV_ITEMS = '../packages/addon-admin-ui/src/lib/nav-data.ts'
const ADMIN_UI_PRESENT = existsSync(join(process.cwd(), '..', ...ADMIN_NAV_ITEMS.split('/').slice(1)))

describe.skipIf(!ADMIN_UI_PRESENT)('the admin sidebar uses the same word', () => {
  it('labels the admin Library page Library', () => {
    const src = read(ADMIN_NAV_ITEMS)
    expect(src).toMatch(/labelKey: 'nav\.library',\s*fallback: 'Library'/)
  })

  it('translates it in both admin locales', () => {
    const en = JSON.parse(read('../packages/addon-admin-ui/src/i18n/en.json')) as {
      nav: Record<string, string>
    }
    const it = JSON.parse(read('../packages/addon-admin-ui/src/i18n/it.json')) as {
      nav: Record<string, string>
    }
    expect(en.nav.library).toBe('Library')
    expect(it.nav.library).toBe('Libreria')
  })
})
