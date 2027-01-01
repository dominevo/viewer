import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'

import { KIT_FILES_END_WITH_PERSON } from '../kit-files-model.js'
import { MAX_KIT_PLACE_LENGTH, MAX_KIT_PLACES_PER_APP } from '../../apps/place-model.js'
import { RADIUS } from '../../theme/tokens.js'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('viewer-kit contract', () => {
  it('documents every export the kit adds for host API 1, useHostBack included', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    expect(kit).toMatch(/export \{ useHostBack \} from '.\/kit-host-back.js'/)
    expect(read('../kit-host-back.ts')).toContain('export function useHostBack')
    expect(doc).toContain('useHostBack(handler: () => boolean)')
  })

  it('exports useKitImages, and the doc names its members and every problem', () => {
    const doc = read('../../../docs/plugin-host-api.md')
    const section = doc.slice(doc.indexOf('**Photos** (`useKitImages`'))
    expect(read('../viewer-kit.ts')).toMatch(/export \{ useKitImages,[^}]*\} from '.\/kit-images.js'/)
    const problems = ['permission-denied', 'type-not-supported', 'too-large', 'too-many', 'storage-full', 'failed']
    for (const word of ["typeof kit.useKitImages === 'function'", 'sources', 'add(', 'find(', 'keep(', 'remove(', 'openSystemSettings', 'seeing', "'gone'", "'unread'", ...problems.map((word) => `\`${word}\``)]) expect(section, word).toContain(word)
  })

  it('exports useNonRestorableRoute and the doc names it', () => {
    expect(read('../viewer-kit.ts')).toMatch(/export \{ useNonRestorableRoute \} from/)
    expect(read('../../../docs/plugin-host-api.md')).toContain('useNonRestorableRoute()')
  })

  it('exports every kit 2 name the contract lists, and the doc names each', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    const functions = ['useKitLanguage', 'useKitMediaOrigin']
    for (const name of functions) {
      expect(kit).toContain(`export function ${name}`)
      expect(doc).toContain(name)
    }
    // The cap client lives in its own module (the settings form's folder field uses it too); the kit still exports it.
    expect(kit).toMatch(/export \{[^}]*\buseCapClient\b[^}]*\} from '.\/kit-cap-client.js'/)
    expect(read('../kit-cap-client.ts')).toContain('export function useCapClient')
    expect(doc).toContain('useCapClient')
    expect(kit).toContain('export const kitOrientation')
    expect(kit).toMatch(/export \{[^}]*\bScreenToolbar\b[^}]*\} from '.\/kit-toolbar.js'/)
    expect(doc).toContain('ScreenToolbar(')
    // The old header hook survives only as a deprecated bridge, and the doc says so.
    expect(kit).toMatch(/export \{[^}]*\buseKitShellHeader\b/)
    expect(doc).toMatch(/useKitShellHeader[^\n]*deprecated|deprecated[^\n]*useKitShellHeader/i)
    for (const name of ['useKitShellImmersive', 'useKitShellTopInset']) {
      expect(kit).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b`))
      expect(doc).toContain(name)
    }
    expect(kit).toMatch(/export \{[^}]*\buseNotice\b[^}]*\} from '..\/components\/ui\/confirm.js'/)
    expect(doc).toContain('useNotice()')
    for (const name of ['GlassSurface', 'Section', 'ToggleRow', 'SelectRow']) {
      expect(kit).toContain(`export { ${name} }`)
      expect(doc).toContain(name)
    }
    expect(kit).toContain('deadlineMs')
    expect(doc).toContain('deadlineMs')
  })

  it('exports DataList and DataListRow and the doc names them', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    expect(kit).toContain("export { DataList, type DataListProps }")
    expect(kit).toContain("export { DataListRow,")
    expect(doc).toContain('DataList<Row>(props')
    expect(doc).toContain('DataListRow(props')
  })

  it('exports DeviceControls and DeviceEvents additively (additive: added to host API 2 without a bump) and the doc names them', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    expect(kit).toContain("export { DeviceControls, DeviceEvents,")
    expect(doc).toContain('DeviceControls(props: { deviceId: number })')
    expect(doc).toContain('DeviceEvents(props: { deviceId: number; limit?: number })')
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
  })

  it('exports useKitIsAdmin over the hub-confirmed role and SettingsSchemaForm, and the doc names both (additive: added to host API 2 without a bump)', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    expect(kit).toMatch(/export function useKitIsAdmin\(\): boolean \{\s*return useIsAdmin\(\)/)
    expect(kit).toContain("export { SettingsSchemaForm,")
    expect(doc).toContain('useKitIsAdmin(): boolean')
    expect(doc).toContain('SettingsSchemaForm(props: { addonId: string; cap: string; scope?')
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
  })

  it('API 4 exports AppSections, the section toolbar split, the DataList table additions, and the doc names each', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    expect(kit).toMatch(/export \{[^}]*\bAppSections\b[^}]*\buseAppSectionsHidden\b[^}]*\} from '.\/AppSections.js'/)
    expect(kit).toMatch(/export type \{[^}]*\bKitColumn\b/)
    expect(kit).toMatch(/export \{ DataListRow,[^}]*DataListRowControl/)
    for (const name of ['AppSections(props', 'useAppSectionsHidden(hidden: boolean)', 'useAppSectionsSettingsAction()', 'KitColumn<Row>', 'mode?:', 'defaultOrder?', 'control?', 'badges?', 'menu?', 'dimmed?', 'titleLines?']) {
      expect(doc).toContain(name)
    }
    expect(doc).toMatch(/declares `hostApi: 4`/)
    expect(doc).toMatch(/Host API 5/)
  })

  it('exports the 1178 building blocks, and the doc names each (host API 5, widened by API 6)', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    const names = ['StatusPill', 'StatTile', 'KeyValueCard', 'Sparkline', 'SegmentedTabs', 'SearchField', 'FilterChips', 'LogView', 'JobProgress', 'FormSheet', 'SecretField', 'CodeBlock', 'ReorderList']
    for (const name of names) {
      expect(kit).toMatch(new RegExp(`export \\{ ${name},`))
      expect(doc).toMatch(new RegExp(`${name}(<T>)?\\(`))
    }
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
  })

  it('API 6 widens the kit additively and the doc names each addition', () => {
    const doc = read('../../../docs/plugin-host-api.md')
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toMatch(/## Host API 6/)
    for (const name of ['mediaType?', 'icon?: string', 'logo?: ReactNode', "note?: string", "'boolean'", "'select'", "'note'"]) {
      expect(doc).toContain(name)
    }
    expect(read('../../components/ui/segmented-tabs-model.ts')).toContain('readonly icon?: string')
    expect(read('../viewer-kit.ts')).toMatch(/FormFieldOption/)
  })

  it('API 7 exports the timeline core and the media hand-over, and the doc names each', () => {
    const kit = read('../viewer-kit.ts')
    const doc = read('../../../docs/plugin-host-api.md')
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(kit).toMatch(/export \{ Timeline,[^}]*TimelineProps[^}]*\} from '..\/timeline\/Timeline.js'/)
    expect(kit).toMatch(/export type \{ TimelineItem,/)
    expect(kit).toMatch(/export \{ useMediaDownload,/)
    expect(kit).toMatch(/export \{ MediaViewerModal as MediaViewer,/)
    expect(doc).toMatch(/## Host API 7/)
    for (const name of ['Timeline(props)', 'TimelineItem:', 'useMediaDownload()', 'MediaViewer(props)', 'merge?: boolean', 'filters?:', 'window: { fromMs; toMs }']) {
      expect(doc).toContain(name)
    }
  })

  it('the settings form writes only through Save: no write from a field handler', () => {
    const form = read('../kit-settings-form.tsx')
    const fields = read('../kit-settings-fields.tsx')
    expect(form).toContain("'updateScopedSettings'")
    expect(form.match(/capMutateOrThrow\(/g)).toHaveLength(1)
    expect(fields).not.toContain('updateScopedSettings')
    expect(fields).not.toMatch(/useMutation|capMutate/)
  })

  it('the host exposes the kit under its real module id', () => {
    expect(read('../host-modules.ts')).toContain("'@dominevo/viewer-kit': ViewerKit")
  })

  it('API 8 exports the bottom inset and the doc names it', () => {
    expect(read('../viewer-kit.ts')).toMatch(/useBottomNavInset as useKitBottomInset/)
    expect(read('../../../docs/plugin-host-api.md')).toContain('useKitBottomInset():    number')
  })
})

describe('host API 9 (planning#1247)', () => {
  const kit = read('../viewer-kit.ts')
  const doc = read('../../../docs/plugin-host-api.md')

  it('has its section in the doc, and the host is at least 9', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (9|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 9')
  })

  it('exports every addition from the kit and the doc names each', () => {
    const names = ['useKitStorage', 'useKitKeepFrame', 'useKitFrameActive', 'KIT_WIDE_BREAKPOINT']
    for (const name of names) {
      expect(kit).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b`))
      expect(doc).toContain(name)
    }
    expect(kit).toMatch(/WIDE_TABLE_MIN_WIDTH as KIT_WIDE_BREAKPOINT/)
    for (const prop of ['persistent?: ReactNode', 'onTitlePress', 'titleBadge', 'onClose', 'onAdd']) expect(doc).toContain(prop)
  })

  it('the toolbar and the tab strip carry the new props through to the draw', () => {
    expect(read('../kit-toolbar.tsx')).toMatch(/onTitlePress/)
    expect(read('../kit-toolbar.tsx')).toMatch(/titleBadge/)
    expect(read('../AppSections.tsx')).toMatch(/readonly persistent\?: React.ReactNode/)
    expect(read('../../components/ui/SegmentedTabs.tsx')).toMatch(/readonly onClose\?/)
  })
})

describe('host API 10 (planning#1252)', () => {
  const kit = read('../viewer-kit.ts')
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says at least 10 and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 10')
  })

  it('exports every addition from the kit and the doc names each', () => {
    for (const name of ['useKitPushStatus', 'useKitSendTestPush']) {
      expect(kit).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b[^}]*\\} from './kit-push.js'`))
      expect(doc).toContain(`${name}():`)
    }
    expect(kit).toMatch(/export \{ useKitLaunchParams \} from '.\/kit-launch.js'/)
    expect(doc).toContain('useKitLaunchParams():')
    expect(doc).toContain('/apps/<appId>?<key>=<value>')
  })

  it('the launch route is a deep-link family and its screen exists', () => {
    expect(read('../../navigation/pending-deep-link.ts')).toContain("'/apps',")
    expect(read('../../../app/(app)/(active-app)/(viewer)/apps/[appId].tsx')).toContain('AppLinkRoute')
  })
})

describe('host API 10 additions without a bump (planning#1198)', () => {
  const kit = read('../viewer-kit.ts')
  const doc = read('../../../docs/plugin-host-api.md')

  it('exports KitRichText, useKitClipboard and useKitShareFile, and the doc names each and the Timeline flat prop', () => {
    expect(kit).toMatch(/export \{ KitRichText,[^}]*\} from '.\/KitRichText.js'/)
    expect(kit).toMatch(/export \{ useKitClipboard,[^}]*\} from '.\/kit-clipboard.js'/)
    expect(kit).toMatch(/export \{ useKitShareFile,[^}]*\} from '.\/kit-share-file.js'/)
    for (const name of ['KitRichText(props)', 'useKitClipboard():', 'useKitShareFile():', 'flat?: boolean']) expect(doc).toContain(name)
  })

  it('stays at host API 10: the additions are detected by presence, so an older plugin is untouched', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('no version bump')
  })
})

describe('host API 11 (planning#1264)', () => {
  const kit = read('../viewer-kit.ts')
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 11 and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 11')
    const current = read('../host-registry.ts').match(/export const HOST_API = (\d+)/)?.[1]
    expect(doc).toContain(`(version ${current})`)
  })

  it('exports the file upload hook and the drop zone, and the doc names each', () => {
    expect(kit).toMatch(/export \{ useKitFileUpload,[^}]*\} from '.\/kit-file-upload.js'/)
    expect(kit).toMatch(/export \{ KitDropZone,[^}]*\} from '.\/KitDropZone.js'/)
    for (const name of ['useKitFileUpload():', 'KitDropZone(props)']) expect(doc).toContain(name)
  })
})

describe('host API 12 (planning#1270)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host is at least 12 and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 12')
  })

  it('the doc names the day-paging props', () => {
    for (const name of ['loadDay?(dayStartMs', 'onLoadDayError?(']) expect(doc).toContain(name)
  })
})

describe('host API 13 (planning#1268)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 13, the doc has the section and the kit exports KitScreenScroll', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 13')
    expect(read('../viewer-kit.ts')).toContain('KitScreenScroll')
  })
})

describe('host API 14 (planning#1093 S3)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 14, the doc has the section and the kit exports Selector', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 14')
    expect(read('../viewer-kit.ts')).toMatch(/export \{ Selector,[^}]*\} from '..\/components\/ui\/selector\/index.js'/)
  })

  it('the doc names the props a plugin sets and the fallback on an older host', () => {
    for (const name of ['selectAll', 'virtualise', 'labelOverrides', 'toolbar', 'footer', 'collapsible', 'searching', 'PickerSheet']) expect(doc).toContain(name)
  })
})

describe('host API 15 (planning#1264)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 15, the doc has the section, the kit exports useKitSharedFiles', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 15')
    expect(doc).toContain("useKitSharedFiles(inboxId: string | null): { files: readonly KitPickedFile[]; status: 'loading' | 'ready' | 'gone' }")
    expect(read('../viewer-kit.ts')).toMatch(/export \{ useKitSharedFiles,[^}]*\} from '.\/kit-shared-files.js'/)
  })

  it('the shared handles are the picked-file handles: one adopt path, one release hook', () => {
    expect(read('../kit-shared-files.ts')).toContain('adoptNativeFile')
    expect(read('../kit-file-upload.ts')).toContain('onKitFileReleased')
  })
})

describe('host API 16 (planning#1288)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the doc has the section, the kit exports useKitShareMedia', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 16')
    expect(doc).toContain("useKitShareMedia(): { share(request: { url: string; fileName?: string; mimeType?: string }): Promise<'shared' | 'downloaded' | 'failed'> }")
    expect(read('../viewer-kit.ts')).toMatch(/export \{ useKitShareMedia,[^}]*\} from '.\/kit-share-media.js'/)
  })

  it('the doc states the credential stays on the hub origin or the address elected for it', () => {
    expect(doc).toContain("attached when the resolved URL is on the connected hub's own origin or on the address elected for it")
    expect(doc).toContain('an address on any other origin is fetched WITHOUT it')
  })

  it('the Timeline props the doc names exist on the kit Timeline', () => {
    const timeline = read('../../timeline/Timeline.tsx')
    for (const prop of ['thumbRow?: boolean', 'zoomControls?: boolean', 'onLongPressEntry?: (item: TimelineItem) => void']) expect(timeline).toContain(prop)
  })
})

describe('host API 17 (planning#1292)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 17, the doc has the section, the kit exports useKitSendTestCall', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 17')
    expect(doc).toContain('useKitSendTestCall(): { send(input: KitTestCallInput): Promise<KitTestCallResult> }')
    expect(read('../viewer-kit.ts')).toMatch(/export \{ useKitSendTestCall,[^}]*\} from '.\/kit-test-call.js'/)
  })
})

describe('host API 18 (planning#1292)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is documented and still accepted by the host', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 18')
  })

  it('serverId is on both test inputs and the doc names it; useKitTestTargets is exported and documented', () => {
    expect(read('../kit-push.ts')).toContain('readonly serverId?: string')
    expect(read('../kit-test-call.ts')).toContain('readonly serverId?: string')
    expect(doc).toContain('serverId?: string')
    expect(read('../viewer-kit.ts')).toMatch(/export \{ useKitTestTargets,[^}]*\} from '.\/kit-test-targets.js'/)
    expect(doc).toContain('useKitTestTargets(): readonly { serverId: string; name: string; active: boolean }[]')
  })
})

describe('host API 37, the picture of a camera tile (planning#1696)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is exported, and the doc names its props and every state', () => {
    expect(kit).toMatch(/export \{ KitCameraPicture,[^}]*\} from '.\/KitCameraPicture.js'/)
    expect(kit).toMatch(/export \{ KIT_MAX_LIVE_PICTURES \} from '.\/kit-live-slots.js'/)
    const section = doc.slice(doc.indexOf('(`KitCameraPicture`)'))
    for (const name of ['deviceId', 'onPlayingChange', 'accessibilityLabel', 'onStatusChange', 'stillAt', 'KIT_MAX_LIVE_PICTURES', "'still'", "'starting'", "'live'", "'asleep'", "'offline'", "'unavailable'"]) expect(section, name).toContain(name)
  })
})

describe('host API 19 (planning#1289)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 19, the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 19')
  })

  it('the kit exports the gallery and the two pieces it is made of, and the doc names them', () => {
    const kit = read('../viewer-kit.ts')
    expect(kit).toMatch(/export \{ MediaGallery,[^}]*\} from '..\/components\/media\/MediaGallery.js'/)
    expect(kit).toMatch(/export \{ ActionButton,[^}]*\} from '..\/components\/ui\/ActionButton.js'/)
    expect(kit).toMatch(/export \{ FileTile,[^}]*\} from '..\/components\/ui\/FileTile.js'/)
    for (const name of ['MediaGallery', 'ActionButton', 'FileTile']) expect(doc).toContain(name)
  })

  it('the viewer plays an audio file through the media viewer', () => {
    expect(read('../../components/media/MediaViewerModal.tsx')).toContain("kind: 'audio'")
    expect(doc).toContain("kind: 'audio'")
  })
})

describe('host API 20 (planning#1259)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('the test push names a groupId, and the bucket names are gone from the kit and the doc', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('## Host API 20')
    expect(read('../kit-push.ts')).toContain('readonly groupId?: string')
    expect(doc).toContain('groupId?: string')
    expect(read('../kit-push.ts')).not.toMatch(/bucket/i)
    expect(doc).not.toMatch(/bucketId|bucket-not-found/)
  })
})

describe('host API 21 (planning#1468)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 21, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 21')
  })

  it('exports the generic pieces of a shell app, and the doc names each', () => {
    expect(kit).toMatch(/export \{ Button,[^}]*\} from '..\/components\/ui\/Button.js'/)
    expect(kit).toMatch(/export \{ ProgressStrip,[^}]*\} from '..\/components\/ui\/ProgressStrip.js'/)
    expect(kit).toMatch(/export \{ SaveDiscardBar,[^}]*\} from '..\/components\/ui\/SaveDiscardBar.js'/)
    expect(kit).toContain('export function Row(')
    expect(kit).toMatch(/export \{ ProgressRing,[^}]*\} from '..\/components\/ui\/ProgressRing.js'/)
    expect(kit).toMatch(/export \{ OptionRow,[^}]*\} from '..\/components\/ui\/OptionRow.js'/)
    expect(kit).toMatch(/export \{ useKitNetwork,[^}]*\} from '.\/kit-network.js'/)
    for (const name of ['Button', 'ProgressStrip', 'SaveDiscardBar', 'Row', 'ProgressRing', 'OptionRow', 'useKitNetwork', 'categoryA', 'xxxl']) expect(doc).toContain(name)
  })

  it('the kit theme carries the new type steps and category colours', () => {
    const tokens = read('../../theme/tokens.ts')
    for (const name of ['categoryA', 'categoryB', 'categoryC']) expect(tokens).toContain(name)
    expect(tokens).toContain('xl: 20, xxl: 26, xxxl: 30')
  })
})

describe('host API 22 (planning#1468)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 22, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 22')
  })

  it('exports the file store and its limits, and the doc names each', () => {
    expect(kit).toMatch(/export \{ useKitFiles \} from '.\/kit-files.js'/)
    for (const name of ['KIT_FILE_MAX_BYTES', 'KIT_FILES_MAX_TOTAL_BYTES', 'KitFileFailure', 'KitFileReadResult']) expect(kit).toContain(name)
    for (const name of ['useKitFiles', 'quota-exceeded', 'disk-full', 'no-file-system', 'KIT_FILE_MAX_BYTES']) expect(doc).toContain(name)
  })
})

describe('host API 23 (planning#1466)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 23, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 23')
  })

  it('exports the speech hooks, and the doc names every status and the feature check', () => {
    expect(kit).toMatch(/useSpeechOutput, useSpeechInput/)
    expect(kit).toContain("from './kit-speech.js'")
    for (const name of ['useSpeechOutput', 'useSpeechInput', 'openPermissionSettings', 'permission-needed', 'language-missing', 'nothing-heard', 'cancelled', 'busy', 'not-supported', 'permission-denied', 'check that the export exists', 'Do not declare 23']) {
      expect(doc).toContain(name)
    }
  })
})

describe('speech input readiness (planning#1532): a reason beside the status, no new API number', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')
  const model = read('../kit-speech-input-model.ts')

  it('adds no status: the availability union is the one an older app bundle switches on', () => {
    const output = read('../kit-speech-output-model.ts')
    expect(output).toContain("export type SpeechOutputAvailability = 'available' | 'language-missing' | 'not-supported'\n")
    expect(output).toContain("export type SpeechAvailability = SpeechOutputAvailability | 'permission-denied'\n")
    expect(model).toContain("export type SpeechInputAvailability = SpeechAvailability | 'permission-needed'")
    expect(model).toContain("export type SpeechInputReason = 'not-ready'")
    expect(model).toMatch(/readonly reason\?: SpeechInputReason/)
  })

  it('exports the types and documents the field, the feature check and why the number did not move', () => {
    expect(kit).toMatch(/type SpeechInputReadiness, type SpeechInputReason/)
    for (const name of ["reason?: 'not-ready'", 'availabilityDetail', "typeof input.availabilityDetail === 'function'", 'no new API number', 'never a status of its own', 'input-availability', 'What was heard and the `hints` are never written']) {
      expect(doc).toContain(name)
    }
  })

  it('declares availabilityDetail optional, as documented: a shell on this API number may not have it', () => {
    const hooks = read('../kit-speech.ts')
    expect(hooks).toContain('  availabilityDetail?(language: string): Promise<SpeechInputReadiness>\n')
    expect(hooks).not.toMatch(/availabilityDetail\(language/)
    expect(doc).toContain('availabilityDetail?(language)')
  })
})

describe('host API 24 (planning#1475)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 24 or later, the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('## Host API 24')
  })

  it('exports every name the Calendar and Intercom apps need, each from the module that owns it, and the doc names each', () => {
    const exported: Array<[string, RegExp]> = [
      ['TimeGrid', /export \{ TimeGrid, TIME_GRID_GUTTER, TIME_GRID_HOUR_HEIGHT,[^}]*TimeGridColumn[^}]*\} from '..\/components\/ui\/TimeGrid.js'/],
      ['SwatchGrid', /export \{ SwatchGrid,[^}]*\} from '..\/components\/ui\/SwatchGrid.js'/],
      ['TextField', /export \{ TextField,[^}]*\} from '..\/components\/ui\/TextField.js'/],
      ['SegmentedControl', /export \{ SegmentedControl,[^}]*\} from '..\/components\/ui\/SegmentedControl.js'/],
      ['ActionSheet', /export \{ ActionSheet,[^}]*\} from '..\/components\/ui\/ActionSheet.js'/],
      ['ErrorState', /export \{ ErrorState,[^}]*\} from '..\/components\/ui\/EmptyState.js'/],
      ['FilterChip', /export \{ FilterChip, SheetIconButton,[^}]*\} from '.\/kit-controls.js'/],
      ['SHEET_ICON_BUTTON_SIZE', /export \{ SHEET_ICON_BUTTON_SIZE \} from '..\/components\/ui\/SheetHeader.js'/],
      ['SCREEN_GUTTER', /export \{ SCREEN_GUTTER, CONTROL, ICON, TABULAR, withAlpha \} from '..\/theme\/tokens.js'/],
      ['useDateLocale', /export \{ useDateLocale, weekdayInitials \} from '..\/lib\/date-locale.js'/],
      ['remainingDismissMs', /export \{ remainingDismissMs, waitMs,[^}]*\} from '..\/activity\/present-after-dismiss.js'/],
      ['useKitFeature', /export \{ useKitFeature \} from '.\/kit-feature.js'/],
      ['useKitHubStorage', /export \{ useKitHubStorage \} from '.\/kit-hub-storage.js'/],
      ['useKitOpenHostScreen', /export \{ useKitOpenHostScreen,[^}]*\} from '.\/kit-host-screen.js'/],
      ['useKitWalkie', /export \{ useKitWalkie \} from '.\/kit-walkie.js'/],
    ]
    for (const [name, pattern] of exported) {
      expect(kit, name).toMatch(pattern)
      expect(doc, name).toContain(name)
    }
    expect(kit).toContain('export function useKitWideDetailLayout')
    expect(doc).toContain('useKitWideDetailLayout')
  })

  it('the feature check and the walkie name every state, and the doc says so', () => {
    for (const state of ['pending', 'granted', 'denied', 'unavailable', "'web' | 'no-native-module' | 'switched-off'", 'unanswered', 'personal-device-setup', 'MODAL_DISMISS_SETTLE_MS']) {
      expect(doc).toContain(state)
    }
    expect(read('../kit-feature-model.ts')).toContain("'pending' | 'granted' | 'denied' | 'unavailable'")
  })

  it('hands an app no native handle: the walkie exports only the hook and its types, never the port or the push-kit module', () => {
    expect(kit).not.toMatch(/intercom-native|dominevo-push-kit/)
    expect(read('../kit-walkie.ts')).not.toMatch(/dominevo-push-kit|intercom-native/)
    expect(read('../kit-walkie-model.ts')).not.toMatch(/dominevo-push-kit|intercom-native/)
  })
})

describe('host API 25 (planning#1475)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 25 or later, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 25')
  })

  it('exports each new name from the module that owns it, and the doc names each', () => {
    const exported: Array<[string, RegExp]> = [
      ['useKitCatalog', /export \{ useKitCatalog,[^}]*\} from '.\/kit-catalog.js'/],
      ['useKitFeatureRetry', /export \{ useKitFeatureRetry \} from '.\/kit-feature.js'/],
      ['KIT_THEME', /export \{ THEME as KIT_THEME \} from '..\/theme\/tokens.js'/],
    ]
    for (const [name, pattern] of exported) {
      expect(kit, name).toMatch(pattern)
      expect(doc, name).toContain(name)
    }
    for (const name of ['KitCatalogs', 'keySeparator', 'launchSeq', 'new object']) expect(doc, name).toContain(name)
  })
})

describe('host API 26 (planning#1518)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 26 or later, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (26|27|28|29|30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 26')
  })

  it('exports the section limit as the model constant: five from host API 26, six from 32', async () => {
    expect(kit).toMatch(/export \{ MAX_APP_SECTIONS as KIT_MAX_APP_SECTIONS \} from '.\/app-sections-model.js'/)
    const { MAX_APP_SECTIONS } = await import('../app-sections-model.js')
    expect(MAX_APP_SECTIONS).toBe(6)
  })

  it('the doc says how a bundle tells a five-section host from an older one, and no text still says four', () => {
    expect(doc).toContain('(kit.KIT_MAX_APP_SECTIONS ?? 4) >= 5')
    expect(doc).toContain('// 1..6, bar order')
    expect(doc).toContain('More than 6')
    expect(doc).not.toContain('1..4, bar order')
    expect(doc).not.toContain('More than 4')
    expect(doc).not.toContain('More than 5')
    // The bar is at the bottom at every width; the side list it once became on a wide window is gone.
    expect(doc).not.toContain('side list')
    expect(read('../AppSections.tsx')).not.toMatch(/lists 1\.\.4 sections|\/\*\* 1\.\.4,/)
  })
})

describe('host API 27 (planning#1520)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 27 or later, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (27|28|29|30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 27')
  })

  it('exports the hook from its module, with the types of its contract', () => {
    expect(kit).toMatch(/export \{ useKitAi \} from '.\/kit-ai.js'/)
    expect(kit).toMatch(/export type \{[^}]*\bKitAi\b[^}]*\} from '.\/kit-ai-types.js'/)
    expect(kit).toMatch(/export type \{ KitAiSchema \} from '.\/kit-ai-hub.js'/)
  })

  it('the hook returns exactly the members of the contract', () => {
    const hook = read('../kit-ai.ts')
    const returned = /return useMemo\(\s*\(\) => \(\{([^}]*)\}\)/.exec(hook)?.[1] ?? ''
    const members = [...returned.matchAll(/^\s*(\w+)\b/gm)].map((match) => match[1])
    expect(members).toEqual(['availability', 'revision', 'requestConsent', 'generate', 'structured', 'stream', 'translate', 'chat', 'chatChoices', 'openSettings'])
  })

  it('the doc says how to detect it, names every member, and says from which app openSettings opens the page', () => {
    expect(doc).toContain("typeof kit.useKitAi === 'function'")
    for (const name of ['availability', 'revision', 'requestConsent', 'generate', 'structured', 'stream', 'translate', 'openSettings']) expect(doc, name).toContain(name)
    for (const word of ['consent-needed', 'not-supported', 'busy', 'cancelled', 'only from a tap', 'offered on every platform from app 0.1.234 on', 'the call opened nothing']) expect(doc, word).toContain(word)
    for (const word of ['chat(input: AiChatInput)', 'images-not-supported', 'droppedTurns', "typeof ai.chat === 'function'", 'The hub answers a chat in pieces', 'a yes to text never covers a photo']) expect(doc, word).toContain(word)
  })

  it('has the hub engine in the seam, and one module where the hub is called', async () => {
    const { AI_HUB_SEAM } = await import('../kit-ai-hub.js')
    expect(AI_HUB_SEAM.engine).toMatchObject({ id: 'hub', place: 'hub' })
    // The hub is called in `kit-ai-hub-calls.ts` and nowhere else, and only through the typed helpers.
    const modules = readdirSync(new URL('..', import.meta.url)).filter((name) => /^kit-ai.*\.ts$/.test(name))
    expect(modules).toContain('kit-ai-hub-calls.ts')
    for (const name of modules) {
      const source = read(`../${name}`)
      expect(source, name).not.toMatch(/Untyped\(/)
      if (name !== 'kit-ai-hub-calls.ts') expect(source, name).not.toMatch(/from '..\/data\/cap-query|\.(query|mutate)\(|from 'expo\/fetch'|\bfetch\(/)
    }
    expect(read('../kit-ai-hub-calls.ts')).toMatch(/capQuery\(client, 'aiAssist', 'getAvailability'/)
  })

  it('the doc says what a schema is and when the hub serves', () => {
    const words = ["type: 'enum'", 'hub-unreachable', 'never sent to the hub instead', 'within host API 27', 'comes back as an empty string at the same place', 'it is not called at all', 'that cancel is the only call after the choice', 'carry the bound that was passed']
    for (const word of words) expect(doc, word).toContain(word)
    expect(doc).not.toContain('the hub is not an engine yet')
  })
})

describe('host API 28 (planning#1522)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host says 28 or later, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (28|29|30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 28')
  })

  it('exports the hook and the list of keys, each from the module that owns it', () => {
    expect(kit).toMatch(/export \{ useKitKeepKeys, type KitKeptKeys \} from '.\/kit-keep-keys.js'/)
    expect(kit).toMatch(/export \{ KIT_KEEPABLE_KEYS, type KitKeepableKey \} from '.\/kit-keep-keys-model.js'/)
  })

  it('the hook has the documented signature and returns exactly the two documented members', () => {
    const hook = read('../kit-keep-keys.ts')
    expect(hook).toContain('export function useKitKeepKeys(keys: readonly KitKeepableKey[], active: boolean): KitKeptKeys {')
    expect(hook).toMatch(/return \{ supported, held: [^}]*\}/)
    expect(doc).toContain('useKitKeepKeys(keys: readonly KitKeepableKey[], active: boolean): KitKeptKeys')
    expect(doc).toContain('KitKeptKeys = { supported: boolean; held: readonly KitKeepableKey[] }')
  })

  it('the doc lists exactly the keys the kit offers', async () => {
    const { KIT_KEEPABLE_KEYS } = await import('../kit-keep-keys-model.js')
    expect(doc).toContain(`KitKeepableKey = ${KIT_KEEPABLE_KEYS.map((key) => `'${key}'`).join(' | ')}`)
  })

  it('the doc says how to detect it, when the keys are given back and what always stays with the shell', () => {
    const words = [
      "typeof kit.useKitKeepKeys === 'function'",
      'KIT_KEEPABLE_KEYS',
      'supported',
      'held',
      'the union',
      'is hidden',
      'leaves the foreground',
      'crashes',
      'macOS',
      'Ctrl+Q',
      'Alt+F4',
      'Ctrl+Shift+R',
      'bridge API 4',
      'no bridge',
    ]
    for (const word of words) expect(doc, word).toContain(word)
  })

  it('hands an app no handle on the shell: the kit exports the hook and the list, never the bridge or the registry', () => {
    expect(kit).not.toMatch(/createKeepKeysRegistry|keyHolder|findDesktopBridge|dominevoDesktop/)
  })
})

describe('host API 29 (planning#1504)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')

  it('is advertised: the host offers it, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (29|30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 29')
  })

  it('exports the page, the form, the hook, the target wording and the outcome reader, each from its module', () => {
    expect(kit).toMatch(/export \{ AppRulesPage, type AppRulesPageProps \} from '.\/kit-rules-page.js'/)
    expect(kit).toMatch(/export \{ RuleForm,[^}]*\} from '.\/kit-rule-form.js'/)
    expect(kit).toMatch(/export \{ useAppRules, useRuleTargetsText,[^}]*\} from '.\/kit-app-rules.js'/)
    expect(kit).toMatch(/export \{\s*changeOutcome,[^}]*\} from '.\/app-rules-model.js'/)
  })

  it('the doc says how to detect it, names every export, and keeps the states apart', () => {
    const words = [
      "typeof kit.AppRulesPage === 'function'",
      'useAppRules',
      'useRuleTargetsText',
      'changeOutcome',
      'fieldHints',
      '`pending`',
      '`failed`',
      '`absent`',
      '`unavailable`',
      '`partial`',
      'nothing is sent',
      '`own-devices`',
      'must pass `ownerUserId`',
      'does not touch the shell',
    ]
    for (const word of words) expect(doc.slice(doc.indexOf('## Host API 29')), word).toContain(word)
  })
})

describe('host API 30 (planning#1504)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')
  const section = doc.slice(doc.indexOf('## Host API 30'))

  it('is advertised: the host is at 30 or later, and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (30|31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 30')
  })

  it('adds one optional last parameter, so a call of an older bundle stays as it was', () => {
    expect(read('../kit-app-rules.ts')).toContain('isMine: boolean, knownTargets?: readonly AppRuleKnownTarget[]) => TargetsText')
    expect(section).toContain('(targets, options, isMine: boolean, knownTargets?: readonly AppRuleKnownTarget[]) => TargetsText')
  })

  it('exports the type, and the doc says what present, absent and off mean', () => {
    expect(kit).toMatch(/type AppRuleKnownTarget,[^}]*\} from '.\/app-rules-model.js'/)
    for (const word of ['`knownTargets`', '`enabled`', 'Absent', 'gone', '`goneIds`', '`sendsNothing`', 'no new value export', 'whatever the options say']) expect(section, word).toContain(word)
  })
})

describe('host API 31 (planning#1577)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')
  const section = doc.slice(doc.indexOf('## Host API 31'), doc.indexOf('## Host API 32'))

  it('is advertised: the host says 31 or later, the doc has the section and the new bounds', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (31|32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('# Plugin host API (version 40)')
    expect(doc).toContain('accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with')
    expect(doc).toContain('## Host API 31')
  })

  it('exports the text functions of the plain log and every new type', () => {
    for (const name of ['plainLogLines', 'appendLogText', 'prependLogText', 'PlainLogLine', 'LogViewPlainProps', 'LogViewNote', 'MediaImageCache', 'KitShareCandidate', 'KitShareProgress', 'KitShareTemporaryOptions', 'KitShareTemporaryResult'])
      expect(kit, name).toContain(name)
  })

  it('only adds optional things, so an older bundle keeps what it has', () => {
    expect(read('../kit-toolbar.tsx')).toContain('readonly maxBarActions?: number')
    const viewer = read('../../components/media/MediaViewerModal.tsx')
    for (const prop of ['imageCache?: MediaImageCache', 'fitStage?: boolean', 'zoomImage?: boolean']) expect(viewer).toContain(`readonly ${prop}`)
    expect(read('../../components/ui/LogView.tsx')).toContain("readonly mode?: 'levels'")
  })

  it('the doc names every addition, how to find them, and what a browser cannot do', () => {
    for (const word of ["mode: 'plain'", '`onFollowChange`', '`onLoadEarlier`', '`openAtEnd`', "`imageCache: 'memory'`", '`fitStage`', '`zoomImage`', '`canShare`', '`shareTemporary`', '`needs-tap`', '`unavailable`', '`maxBarActions`', 'ActionSheet', "'plainLogLines' in"]) expect(section, word).toContain(word)
  })
})

describe('host API 32 (planning#1518)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const section = doc.slice(doc.indexOf('## Host API 32'), doc.indexOf('## Host API 33'))

  it('is advertised: the host says 32 or later and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (32|33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('## Host API 32')
  })

  it('exports where Settings is, and the doc says what each answer asks of the app', () => {
    expect(read('../viewer-kit.ts')).toMatch(/export \{[^}]*\buseAppSectionsSettingsPlacement\b[^}]*\} from '.\/AppSections.js'/)
    for (const word of ['useAppSectionsSettingsPlacement()', '`entry`', '`action`', '`none`', 'six entries', '`KIT_MAX_APP_SECTIONS`', 'text size']) expect(section, word).toContain(word)
  })
})

describe('host API 33 (planning#1602)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const kit = read('../viewer-kit.ts')
  const section = doc.slice(doc.indexOf('## Host API 33'), doc.indexOf('## Host API 34'))

  it('is advertised: the host says 33 or later and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (33|34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('## Host API 33')
  })

  it('exports every new name, and the doc names each', () => {
    for (const name of ['fuzzyScore', 'fuzzySearch', 'SelectionBar', 'SwipeRow', 'swipeAccessibility']) {
      expect(kit, name).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b`))
      expect(section, name).toContain(name)
    }
    for (const name of ['SelectionBarAction', 'SelectionBarProps', 'SwipeRowProps', 'SwipeAccessibilityProps', 'SwipeAccessibilityEvent', 'DataListRowSelection']) expect(kit, name).toContain(`type ${name}`)
  })

  it('only adds optional props to what exists, and the doc says what an app must do itself', () => {
    const row = read('../../components/ui/DataListRow.tsx')
    for (const prop of ['selection?: DataListRowSelection', 'swipeActions?: readonly DataListMenuItem[]']) expect(row).toContain(`readonly ${prop}`)
    expect(read('../../components/ui/FilterChips.tsx')).toContain('readonly leading?: React.ReactNode')
    expect(read('../../components/ui/FilterChip.tsx')).toContain('readonly leading?: ReactNode')
    for (const word of ['`matchesQuery` does, and is unchanged', '`selection?:', '`swipeActions?`', '`useKitBottomInset()`', '`visible`', '`leading?: ReactNode`', '`busy?`', '`inline?`', '`key`', '`persistent`']) expect(section, word).toContain(word)
  })
})

describe('host API 34 (planning#1691)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const section = doc.slice(doc.indexOf('## Host API 34'), doc.indexOf('## Host API 35'))

  it('is advertised: the host says 34 and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (34|35|36|37|38|39|40)\b/)
    expect(doc).toContain('## Host API 34')
  })

  it('exports the hook and its types, and the doc says what each answer asks of the app', () => {
    const kit = read('../viewer-kit.ts')
    for (const name of ['useKitOpenDevice', 'type KitOpenDevice', 'type KitOpenDeviceOptions', 'type KitOpenDeviceResult']) expect(kit, name).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b`))
    for (const word of ["typeof kit.useKitOpenDevice === 'function'", '`opened`', '`pending`', '`unavailable`', '`atMs`', 'module level', '`hostApi`']) expect(section, word).toContain(word)
  })
})

describe('host API 35 (planning#1685)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const section = doc.slice(doc.indexOf('## Host API 35'), doc.indexOf('## Host API 36'))

  it('is advertised: the host says 35 or later and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (35|36|37|38|39|40)\b/)
    expect(doc).toContain('## Host API 35')
  })

  it('exports the hook and its types, and the doc says what the app has to do', () => {
    const kit = read('../viewer-kit.ts')
    for (const name of ['useKitPlace', 'type KitPlace', 'type KitPlaceValue']) expect(kit, name).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b`))
    for (const word of ["typeof kit.useKitPlace === 'function'", '`ready`', '`value`', '`set(null)`', 'module level', '`hostApi`', 'link', 'has not answered']) expect(section, word).toContain(word)
  })

  it('the bounds in the doc are the ones the shell keeps to', () => {
    expect(section).toContain(`${String(MAX_KIT_PLACES_PER_APP)} names`)
    expect(section).toContain(`${MAX_KIT_PLACE_LENGTH.toLocaleString('en')} characters`)
  })
})

describe('host API 36 (planning#1665)', () => {
  const kit = read('../viewer-kit.ts')
  const doc = read('../../../docs/plugin-host-api.md')
  const section = doc.slice(doc.indexOf('## Host API 36'), doc.indexOf('## Host API 37'))

  it('is advertised: the host says 36 or later and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (36|37|38|39|40)\b/)
    expect(doc).toContain('## Host API 36')
  })

  it('says how an app lets a person pick who answers a conversation', () => {
    for (const type of ['AiAbility', 'AiAbilityChoices', 'AiAbilityPicks', 'AiAnsweredBy', 'AiChatChoice', 'AiChatRequirement', 'AiChatLine', 'AiJsonObject', 'AiJsonValue', 'AiHomeLeftOut', 'AiPersonLimit']) expect(kit, type).toMatch(new RegExp(`^  ${type},$`, 'm'))
    for (const word of ["typeof ai.chatChoices === 'function'", '`model-not-available`', '`ext`', '`onLine`', 'takesExt', '64 KiB', 'answeredBy', 'One group per ability', 'homeLeftOut', 'runs-per-minute']) expect(section, word).toContain(word)
  })

  it('says that the files of an app follow the person', () => {
    expect(KIT_FILES_END_WITH_PERSON).toBe(true)
    expect(kit).toMatch(/export \{[^}]*\bKIT_FILES_END_WITH_PERSON\b/)
    for (const word of ['kit.KIT_FILES_END_WITH_PERSON === true', 'another person signs in', '`no-scope`']) expect(section, word).toContain(word)
  })
})

describe('host API 37 (planning#1696)', () => {
  const kit = read('../viewer-kit.ts')
  const doc = read('../../../docs/plugin-host-api.md')
  const section = doc.slice(doc.indexOf('## Host API 37'))

  it('is advertised: the host is at least 37 and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (37|38|39|40)\b/)
    expect(doc).toContain('## Host API 37')
  })

  it('exports the pieces an app draws its controls with, and the doc says how to use each', () => {
    for (const name of ['useValueDrag as useKitValueDrag', 'type ValueDrag as KitValueDrag', 'type ValueDragOptions as KitValueDragOptions', 'ClimateDial', 'type ClimateDialProps', 'type ClimateDialValue']) expect(kit, name).toMatch(new RegExp(`export \\{[^}]*\\b${name}\\b`))
    const words = ["typeof kit.useKitValueDrag === 'function'", "typeof kit.ClimateDial === 'function'", "import { Svg, Path } from 'react-native-svg'", '`bind(style)`', '`cancel()`', '`onActivate`', "`start: 'finger'`", '`fill`', '`radius.tile`', '`sky.clearTop`', '`foregroundSubtle`', '`neutralFill`']
    for (const word of words) expect(section, word).toContain(word)
  })

  it('gives an app the radius of a tile and the sky from the tokens, as the kit types declare them', () => {
    expect(RADIUS.tile).toBe(24)
    expect(kit).toContain('radius: RADIUS, sky: KIT_SKY')
    expect(kit).toContain('{ clearTop: SKY.clearTop, clearBottom: SKY.clearBottom }')
  })

  it('tells an app that its devices changed', () => {
    expect(kit).toMatch(/export \{ useKitDeviceChanges \} from '.\/kit-device-changes.js'/)
    for (const word of ["typeof kit.useKitDeviceChanges === 'function'", 'useKitDeviceChanges(ids: readonly number[], changed: (ids: readonly number[]) => void): void', 'all of them', '300 ms', '`audio-metrics`', 'keep the interval']) expect(section, word).toContain(word)
  })

  it('sends a command now or not at all, and says which', () => {
    expect(kit).toMatch(/export \{[^}]*\btype KitCommandError, type KitCommandFailure, type KitCommandOptions\b[^}]*\} from '.\/kit-cap-client.js'/)
    for (const word of ['mutate(cap, method, input?, opts?: { signal?: AbortSignal; deadlineMs?: number })', '`not-sent`', '`refused`', '`unknown`', 'error.failure', 'never sent again', '5 seconds', "typeof kit.useKitDeviceChanges === 'function'"]) expect(section, word).toContain(word)
  })

  it('says whether the hub is there, and since when', () => {
    expect(kit).toMatch(/export \{ useKitHubConnection, type KitHubConnection, type KitHubConnectionStatus \} from '.\/kit-hub-connection.js'/)
    for (const word of ["typeof kit.useKitHubConnection === 'function'", "useKitHubConnection(): { status: 'connected' | 'connecting' | 'offline'; since: number }", 'when the app noticed the hub was gone', 'useKitNetwork']) expect(section, word).toContain(word)
  })

  it('names the module of this step in the list of the ids a bundle may ask for', () => {
    expect(doc.slice(0, doc.indexOf('## `@dominevo/viewer-kit` v2'))).toContain('(API 37) `react-native-svg`')
  })
})

describe('host API 37: the remote pad', () => {
  it('exports KitRemotePad, and the doc names its props and every state', () => {
    const doc = read('../../../docs/plugin-host-api.md')
    const section = doc.slice(doc.indexOf('**The TV remote of a device**'), doc.indexOf('**Whether the hub is there**'))
    expect(read('../viewer-kit.ts')).toMatch(/export \{ KitRemotePad,[^}]*\} from '.\/KitRemotePad.js'/)
    const states = read('../../components/remote/remote-pad-status.ts').match(/export type RemotePadStatus = ([^\n]+)/)?.[1]?.split(' | ') ?? []
    expect(states).toHaveLength(6)
    for (const word of ["typeof kit.KitRemotePad === 'function'", 'deviceId: number', 'maxWidth?: number', 'height?: number', 'hidePower?: boolean', 'onStatusChange?:', ...states]) expect(section, word).toContain(word)
  })
})

describe('host API 38 (planning#1785)', () => {
  const doc = read('../../../docs/plugin-host-api.md')
  const section = doc.slice(doc.indexOf('## Host API 38'))

  it('is advertised: the host is at least 38 and the doc has the section', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (38|39|40)\b/)
    expect(doc).toContain('## Host API 38')
    for (const name of ['fieldKeys', 'addon-action-button', 'HH:MM', 'hostApi: 38']) expect(section).toContain(name)
    expect(doc).toContain('fieldKeys?: string[] })')
  })
})

describe('host API 39 (planning#1801)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 39, the doc has the section, the kit exports the settings frame', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = (39|40)/)
    expect(doc).toContain('## Host API 39')
    expect(read('../viewer-kit.ts')).toMatch(/export \{ SettingsFrame, useSettingsDraft,[^}]*\} from '.\/settings-frame.js'/)
  })

  it('the doc names what an app says', () => {
    for (const name of ['settings.tabs', 'SettingsFrame', 'useSettingsDraft', 'SaveDiscardBar', 'KitScreenScroll']) expect(doc).toContain(name)
  })
})

describe('host API 40 (planning#1695)', () => {
  const doc = read('../../../docs/plugin-host-api.md')

  it('is advertised: the host says 40, the doc has the section, the kit exports the grid', () => {
    expect(read('../host-registry.ts')).toMatch(/export const HOST_API = 40/)
    expect(doc).toContain('## Host API 40')
    expect(read('../viewer-kit.ts')).toMatch(/export \{ EditGrid as KitEditGrid,[^}]*\} from '..\/components\/ui\/EditGrid.js'/)
  })

  it('the doc names what an app gives and is told', () => {
    for (const name of ['KitEditGrid', 'KIT_EDIT_GRID_HOLD_MS', 'onHover', 'onDrop', 'onResize', 'onStep', 'ghost']) expect(doc).toContain(name)
  })

  it('the bar of a choice has a soft look, typed and documented', () => {
    expect(read('../viewer-kit.ts')).toContain('type SelectionBarLook')
    expect(read('../../components/ui/SelectionBar.tsx')).toMatch(/readonly look\?: SelectionBarLook/)
    expect(doc).toContain('`look` of `SelectionBar`')
  })
})
