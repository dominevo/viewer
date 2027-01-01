import { ACTION_ENTRIES } from './entries/actions.js'
import { CALENDAR_KIT_ACTION_ENTRIES, CALENDAR_KIT_DATA_ENTRIES, CALENDAR_KIT_SHEET_ENTRIES } from './entries/calendar-kit.js'
import { CONTROL_ENTRIES } from './entries/controls.js'
import { DATA_ENTRIES } from './entries/data.js'
import { MEDIA_ENTRIES } from './entries/media.js'
import { REMOTE_ENTRIES } from './entries/remote.js'
import { ROW_ENTRIES } from './entries/rows.js'
import { SHEET_ENTRIES } from './entries/sheets.js'
import { TILE_ENTRIES } from './entries/tiles.js'
import type { GalleryEntry, GallerySection } from './gallery-types.js'

/**
 * The shared-component sections, in page order. The tokens section is drawn by `TokensBlocks`.
 * `playerSamples` are the blocks another app registered (`shell/contributions.ts`), `null` when none did.
 */
export const gallerySections = (playerSamples: readonly GalleryEntry[] | null): readonly GallerySection[] => [
  { id: 'actions', entries: [...ACTION_ENTRIES, ...CALENDAR_KIT_ACTION_ENTRIES] },
  { id: 'rows', entries: ROW_ENTRIES },
  { id: 'data', entries: [...DATA_ENTRIES, ...CALENDAR_KIT_DATA_ENTRIES, ...CONTROL_ENTRIES, ...REMOTE_ENTRIES] },
  { id: 'sheets', entries: [...SHEET_ENTRIES, ...CALENDAR_KIT_SHEET_ENTRIES] },
  { id: 'player', entries: [...(playerSamples ?? []), ...MEDIA_ENTRIES], incomplete: playerSamples === null },
  { id: 'tiles', entries: TILE_ENTRIES },
]

/**
 * Shared components with no gallery block, and why. The coverage spec fails on a shared component that is neither
 * drawn nor listed here, and on an entry here that is drawn after all or whose file is gone.
 */
export const GALLERY_ALLOWLIST: Readonly<Record<string, string>> = {
  'src/components/ui/AnchoredMenu.tsx': 'a popover placed on a measured anchor; drawn through RowsMenu and Selector',
  'src/components/ui/LogFollowSwitch.tsx': 'the follow switch of LogView, drawn in both of its entries',
  'src/components/ui/LogPlainRow.tsx': 'one row of the plain LogView, drawn in its entry',
  'src/components/ui/LogPlainView.tsx': 'the plain mode of LogView, drawn in its entry',
  'src/components/ui/AppModal.tsx': 'the wrapper around the native Modal, with no look of its own; SheetModal is drawn',
  'src/components/ui/CatalogIconSheet.tsx': 'the searchable icon sheet a SheetModal opens from CatalogIconPicker, which is drawn',
  'src/components/ui/NumberOrDeviceField.tsx': 'drawn over DeviceValueField, which resolves picked devices through the hub',
  'src/components/ui/CarouselPager.tsx': 'a paging container with no look of its own',
  'src/components/ui/ColorPickerRow.tsx': 'a row over a native colour picker module',
  'src/components/ui/confirm.tsx': 'a provider and hooks (useConfirm, useNotice, usePrompt); the dialog is a SheetModal',
  'src/components/ui/ConnectingIndicator.tsx': 'an absolute overlay driven by the live connection state',
  'src/components/ui/KitScreenScroll.tsx': 'a ScrollView with the bottom-bar inset added to its padding; no look of its own',
  'src/components/ui/DataList.tsx': 'a plugin list over hub rows; its row is the DataListRow look',
  'src/components/ui/DataListRowMenu.tsx': 'the menu of a DataList row, an anchored popover',
  'src/components/ui/DateTimePicker.tsx': 'a native date picker host',
  'src/components/ui/DialogHost.tsx': 'the host that mounts the confirm dialogs; no look of its own',
  'src/components/ui/DisplayMenu.tsx': 'an anchored menu composed from SegmentedControl, ToggleRow and MenuRow',
  'src/components/ui/FaceConfidenceBadge.tsx': 'reads the hub face model for its tint bands',
  'src/components/ui/FaceSuggestionRow.tsx': 'draws hub face crops; needs the hub',
  'src/components/ui/FolderSheet.tsx': 'browses folders through a PathSource, a hub call',
  'src/components/ui/GlassActionBar.tsx': 'the standard glass bar (planning#1302): the Cameras card footer, the actions of every screen header, the timeline toolbar and tools, the connecting pill',
  'src/components/ui/GlassSurface.tsx': 'the glass fill the other glass components draw on (GlassButton, GlassPanel)',
  'src/components/ui/HeaderOverflowMenu.tsx': 'an anchored menu in the screen header',
  'src/components/ui/IconButtonGroup.tsx': 'a row of GlassButton',
  'src/components/ui/KeyboardInset.tsx': 'a keyboard-avoiding scroll container with no look of its own',
  'src/components/ui/LibraryFilterBar.tsx': 'the Library tab filter bar over hub facets, built from FilterChip and Selector',
  'src/components/ui/RowsMenu.tsx': 'the menu of rows, a sheet or an anchored card by the window; its row is MenuRow, which is drawn',
  'src/components/ui/RenderErrorBoundary.tsx': 'an error boundary; it draws nothing until a render throws',
  'src/components/ui/save-slot.tsx': 'the hand-over of a bar to the screen scroller; it draws nothing, the bar is SaveDiscardBar',
  'src/components/ui/ScreenToolbar.tsx': 'a screen header slot with no look of its own',
  'src/components/ui/SlidingGlassPill.tsx': 'the sliding mark inside SegmentedControl and the tab bar',
  'src/components/ui/SnapSheet.tsx': 'a draggable panel that fills a full-screen host',
  'src/components/ui/SwipeRow.tsx': 'a gesture around a row; at rest it is the row, which DataListRow draws',
  'src/components/ui/Tooltip.tsx': 'a hover popover placed on a measured anchor',
  'src/components/ui/selector/SelectorList.tsx': 'the list inside Selector, drawn through it',
  'src/components/ui/selector/SelectorSurface.tsx': 'the sheet or popover inside Selector, drawn through it',
}
