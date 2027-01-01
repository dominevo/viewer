# Plugin host API (version 40)

The contract between the viewer shell and an addon that ships a React Native app (planning#908).
A change here that is not backwards compatible raises `HOST_API` (`src/plugins/host-registry.ts`).
Versions 2 to 19 and 21 to 40 are additive over 1, and 20 renames one field (see its section): the host accepts bundles declaring `hostApi` 1 to 40 and refuses 41 with
the "update the app" screen; a bundle declaring 10 on a host that only knows 9 is refused the same way. An app
built for 4 keeps loading on a host at 5. API 4 adds kit exports only (below), no module id; API 5 adds the module id `react-native-webview`, and API 37 `react-native-svg`; API 38, 39 and 40 add no module id.

## App entry

`apps.listApps` entry: `{ kind: 'rn-plugin', native, web, hostApi, version }`. `native` / `web` are asset
paths served at `/api/addon-assets/<addonId>/<path>`; `version` is the cache key (a new version is
fetched once, then read from disk / the Cache API). A `hostApi` above the app's own is refused with an
"update the app" screen, before any download.

## Bundle

Plain JS source, evaluated as `new Function('require', 'module', 'exports', source)`. It sets
`module.exports.default` (the root component) and `module.exports.hostApi` (a number, `<= 40` here).
Root props: `{ appId: string, initialPath: string }`. The root is mounted inside
`NavigationIndependentTree`: it brings its own navigator.

`require(id)` returns the host's module, or throws
`Error("module <id> is not provided by this app (host API 40)")`. Provided ids: `react`,
`react-native`, `react-native-video`, `expo-image`, `react-native-safe-area-context`,
`expo-linear-gradient`, `@tanstack/react-query` (the app's own client), `@react-navigation/native`,
`@react-navigation/native-stack`, `@dominevo/viewer-kit`, and (API 2, native code already in the binary)
`@react-native-async-storage/async-storage`, `expo-screen-orientation`, `react-native-volume-manager`, and (API 5) `react-native-webview` (native only: it has no web build and fails there with `module react-native-webview is not available in this build of the app (host API 40)`, so a plugin renders DOM on web and declares `hostApi: 5` when it requires it), and (API 37) `react-native-svg`
(on web the volume manager is a no-op stub with the same API). Pure-JS dependencies (zustand, …) are bundled
by the plugin; `expo-router` is not provided: a plugin navigates with `@react-navigation/native-stack` inside
its own independent navigation tree. The server's plugin build (`scripts/build-rn-plugin.ts`, `RN_PLUGIN_HOST_MODULES`) must list `react-native-webview` and `react-native-svg` too, or a plugin bundles its own copy.

### `dominevo-media-device` (planning#1762)

The viewer's own module for a media player, lazy, added without a `HOST_API` bump. Load it only with `import()` inside a
`try`, never on a static import or in `nativeModules`: a binary built before it rejects the import and the app still
opens. On web the four functions are no-ops.

```ts
getBrightness(): Promise<number>            // 0..1. Android: the window's level, else the system's
setBrightness(value: number): Promise<void> // only while the app is active (ignored otherwise); clamped; NaN is refused
restoreBrightness(): Promise<void>          // Android: the window follows the system again; iOS: the level before the first set
addOutputListener(listener: (change: { connected: boolean; kind: 'wired' | 'bluetooth' | 'other' }) => void): { remove(): void }
```

- iOS also restores the level by itself when the app leaves the foreground (Control Center included). On the way back the
  viewer applies again the last level the open app set.
- The level and the listeners belong to the app's frame: when the frame closes, reloads or crashes the viewer restores the
  level and removes the app's listeners. While the app is kept mounted but hidden the level is restored, `setBrightness`
  is ignored and the listeners hear nothing; they listen again when the app is shown.
- One `connected: true` for each output that appears after subscribing; none for what was already there, and none for the
  route moving between the receiver and the speaker.
- One `connected: false` with its kind when an output goes away. iOS reports the output in use. Android reports any wired
  or Bluetooth output that is removed, in use or not, and no other kind.
- No name, no identifier, no permission. The audio session is never configured or activated.

## `@dominevo/viewer-kit` v2

```ts
useKitTheme(): { mode: 'dark' | 'light'; colors: ColorTokens; spacing; radius; typography }
useCapQuery<T = unknown>(cap: string, method: string, input?: object, opts?: { enabled?: boolean; staleTimeMs?: number; refetchIntervalMs?: number; deadlineMs?: number; keepPrevious?: boolean }): UseQueryResult<T>
  // data is null when the hub has no such cap/method; a failed call is the query error;
  // deadlineMs: a call the hub never answers errors after that long; keepPrevious: keep the last answer while the input changes
useCapMutation<TIn extends object = Record<string, unknown>, TOut = unknown>(cap: string, method: string): UseMutationResult<TOut, Error, TIn>
  // TIn / TOut are the plugin's own declaration of the cap (PluginCaps in the plugin's types); the host only carries them
useCapClient(): { query(cap, method, input?, opts?: { deadlineMs?: number }): Promise<unknown>; mutate(cap, method, input?, opts?): Promise<unknown> }   // for useQueries / fan-out / writers; `opts` of mutate is host API 37
useHubUrl(): (path: string) => string                       // absolute URL on the connected hub
useAuthHeaders(): (url: string) => Record<string, string> | undefined   // for Image / Video `source.headers` and requests; the connected hub and `useKitMediaOrigin().origin` only (see below)
Icon(props: { name: string; size?: number; color?: string })   // icon-catalog key, e.g. 'film'
haptics: { tap(): void; action(): void; detent(): void; result(success: boolean): void }
EmptyState(props: { title: string; body?: string; icon?: string; action?: { label; onPress }; tone?: 'neutral' | 'danger' })
SkeletonBox(props: { style? })
SheetModal(props)  SheetHeader(props)  PickerSheet(props)   // the viewer's own props
MenuRow(props: { label: string; onPress: () => void; icon?: string; destructive?; selected?; disabled?; leading?: ReactNode; trailing?: ReactNode; testID?: string })
useConfirm(): (o: { title; message?; confirmLabel?; cancelLabel?; destructive? }) => Promise<boolean>
useNotice(): (o: { title; message?; dismissLabel? }) => void   // one OK button
ScreenToolbar(props: { title?; subtitle?; onBack?: () => void; actions?: readonly KitHeaderAction[] })   // the section toolbar at the top of the plugin's content
useT(): (key: string, fallback: string, vars?: Record<string, string | number>) => string   // `vars` (API 24) fill {{name}} slots; a `count` picks the plural form
useHostBack(handler: () => boolean): void                    // optional: answers a Back forwarded to the host; true = went back inside the plugin, false = leave the app
useNonRestorableRoute(): void                                 // optional: call from a screen that must not reopen by itself; when the app is reopened, also after a restart, that route is left out (a screen that mounts a `react-native-video` Video is marked automatically; one that mounts it only after a read should call this itself, first thing). See "Where the person was"
GlassSurface(props)  Section(props)  ToggleRow(props)  SelectRow(props)   // the viewer's own props
DataList<Row>(props: DataListProps<Row>)                       // compact list over a headless table model (see below)
DataListRow(props: DataListRowProps)                          // the row to render inside it
DeviceControls(props: { deviceId: number })                    // the device's state and controls: the accessory panel's own row for that device id
DeviceEvents(props: { deviceId: number; limit?: number })      // the device's recent events (commands sent to it, changes it made), newest first; limit defaults to 20, at most 100
useKitIsAdmin(): boolean                                       // the hub's own answer (auth.me) that the signed-in user is an admin; false while unanswered or on a hub that cannot say
SettingsSchemaForm(props: { addonId: string; cap: string; scope?: 'cluster' | 'device-defaults' | 'node'; nodeId?: string; sectionIds?: string[]; fieldKeys?: string[] })   // an addon's settings drawn from the schema the hub serves for them
useKitLanguage(): { preference: string; resolved: 'en' | 'it' | string }   // the viewer's language setting; re-renders on change
useKitMediaOrigin(): { origin: string | null; ready: boolean; reportFailure(): void }   // hub address for media bytes: the viewer's raced origin (mixed-content rules on web), the connected hub until it answers
kitOrientation: { unlock(): Promise<void>; lockPortrait(): Promise<void> }   // guarded: no-ops on web
logger: { debug | info | warn | error }(scope: string, message: string, data?: unknown)
```

### Where the person was

The host writes the navigation state of the `NavigationContainer` it hands the plugin to this device, per hub, person and app, and the app
starts from it after an app switch, a restart and an update of the app. What an app has to know:

- Params must be plain JSON. A route given anything else (a function, a class instance), or a param that reads as a credential, is left out
  of what is written, and the person comes back to the screen below it.
- A route that called `useNonRestorableRoute()` is left out, and the host remembers its NAME for as long as that version of the app runs:
  no route of that name is written. A route that comes back all the same, because the app was ended before the screen said it, is closed
  as soon as it does, before a `Video` in it is rendered, unless the person has touched the app by then.
- An app opened by a link starts on the link, not on the memory.
- A place that takes the app down as it reopens is forgotten: Try again starts the app at its front door.
- An app without a `NavigationContainer` keeps its page with `useKitPlace` (host API 35).

### Shell bar and section toolbar (API 3)

```ts
type KitHeaderAction = { id: string; icon: KitIconName | LucideIcon; label: string; onPress: () => void; badge?: boolean }
ScreenToolbar(props: { title?: string; subtitle?: string; onBack?: () => void; actions?: readonly KitHeaderAction[] })
useKitShellHeader(spec: { title?; subtitle?; actions? } | null): void   // deprecated: declared into the bar, like ScreenToolbar
useKitShellImmersive(on: boolean): void                // no shell bars / rail while on
useKitShellTopInset(): number                          // the top inset the page must still spend
```

`useKitShellHeader` is deprecated: it stays so a plugin published before the constant bar keeps working (what it declares goes into the one shell bar); new code uses `ScreenToolbar`.

There is ONE bar over a plugin app (the strip: avatar where no rail carries it, the app's name from its
`app-source` label, the ⋯ menu). A section's title, subtitle, its Back inside the app and its actions are the
plugin's `ScreenToolbar`, which DECLARES them into that bar: the title replaces the app's name, Back sits
after the avatar, its actions sit at the right. "Reload" and "About this app" are the shell's own entries and
are always the last ones in the ⋯ menu. The toolbar draws no second row (a plugin that took the
whole window with `useKitShellImmersive` has no bar, and then the toolbar draws as a row at the top of its
content). The component and its props are unchanged, so no plugin changes. `KitIconName` is a glyph name (`search`, `settings`, `filter`,
`refresh`, `heart`, `star`, `plus`, `pencil`, `share`, `download`, `trash`, `info`, `check`, `close`, `more`)
or a catalog icon name (as on `EmptyState` / `MenuRow`); an unknown one draws the neutral glyph. The
actions that do not fit the width go behind `⋯`. `useKitShellImmersive(true)` is for a USER's fullscreen
(a player) and hides the strip and the shell rail. The shell's bottom tab bar is never drawn while a plugin
app is open: a plugin draws its own.

### Sections, toolbar and tables (API 4)

Added by planning#960; a plugin that needs them declares `hostApi: 4` and guards with `typeof kit.AppSections === 'function'` only
if it also wants to run on an older host. The shell standard they implement is `docs/design/2026-12-06-shell-app-standard.md`
in the server repository.

```ts
AppSections(props: {
  sections: readonly { id: string; label: string; icon: KitIconName; badge?: boolean | number; render: () => ReactElement }[]   // 1..6, bar order (1..4 before host API 26, 1..5 before 32)
  initial?: string
  settings?: { schema?: { addonId: string; cap: string; sectionIds?: string[]; fieldKeys?: string[] }; render?: () => ReactElement }
  onChange?: (id: string) => void
  stateKey?: string          // names a place of the app within one run of its bundle; default 'app'
})
useAppSectionsHidden(hidden: boolean): void          // a pushed screen hides the selector while mounted
useAppSectionsSettingsAction(): KitHeaderAction | null   // one-section and six-section apps: Settings as a toolbar action
useAppSectionsSettingsPlacement(): 'entry' | 'action' | 'none'   // API 32: where the app's Settings is
```

`AppSections` draws the viewer's own bottom bar (same glass capsule, sliding pill and glyph faces as the viewer's tabs)
at the bottom at every width (capped in width and centred on a large window), and reserves the bar's footprint so content is never under it. More than 6
sections (4 before host API 26, 5 before 32, see those sections), a missing icon, a duplicate id or the id `settings` throws in development and is logged and dropped in
production. The Settings entry is appended and drawn by the kit ONLY when the app has something for the user: its
`settings.render`, or the schema form for an admin (`useKitIsAdmin()`); otherwise there is no entry. One section draws
no bar, and six sections fill it (the bar never holds more than six entries; five before host API 32); Settings is then the toolbar action
`useAppSectionsSettingsAction()` returns, and opens as a pushed screen whose Back returns to the section it was opened from. A pushed screen (editor, detail) calls `useAppSectionsHidden(true)` and answers
the host Back itself with `useHostBack`: handlers run most recent first, so Back pops the pushed screen before it leaves
the app. The app reopens on the section the person left, on this device and per hub and person, also after a restart: that section is the
app's, not one `stateKey`'s. Within one run of the bundle a `stateKey` the app has not used yet asks for `initial`, and one it used returns to what it showed;
an app opened by a link opens on `initial`, so the section the link names wins. `onChange` is called when the section shown is a restored one and not `initial`.
A stored section the app does not offer falls back to `initial`; if it is offered within 5 seconds (it depended on what the hub answers) it is shown then.

`ScreenToolbar` (API 4): without any `overflow: true` action the toolbar behaves as before (declared order, actions
fitted to the width, the rest behind `⋯`). When an action sets `overflow: true`, the standard rule applies: at most two
actions are drawn, the `plus` create action always the last of them, and every other action sits behind the `⋯` menu. Actions are icons with a spoken `label`, never text buttons.
`KitHeaderAction` gains `overflow?: boolean`.

`DataList` (API 4) keeps its API and adds:

```ts
DataList<Row>(props: DataListProps<Row> & {
  mode?: 'auto' | 'rows' | 'columns'         // default 'auto': rows under 720 px, real columns from 720 px (the 720 content cap is lifted)
  columns?: readonly KitColumn<Row>[]        // the phone roles; draws the pinned column header (tap: asc, desc, default)
  state?: 'loading' | 'error' | 'ready'      // skeleton rows of the final shape / the retry state
  error?: { message: string; onRetry?: () => void }
  empty?: { icon: string; title: string; body?: string; action?: { label: string; onPress: () => void } }
  onEndReached?: () => void; loadingMore?: boolean
  groupBy?: { key: (row) => string; label: (key: string) => string }
  defaultOrder?: (row: Row) => string        // with no sort picked: this name ascending, ties broken by keyExtractor
  onRowPress?: (row: Row) => void            // columns mode
  renderRow: (row: Row, fold: { detail: string }) => ReactElement   // fold.detail: the muted second line the detail columns make
})
KitColumn<Row> = { id: string; label: string; mobile: 'primary' | 'keep' | 'detail' | 'sheet' | 'hidden'; width?: number | 'flex';
                   align?: 'start' | 'end'; headerIcon?: KitIconName; value?: (row) => unknown; text?: (row) => string | null; cell?: (row) => ReactElement }
```

Roles are the admin table's (D862 / D1091): exactly one `primary`, at most two `keep` beside it, `detail` columns fold into one
muted line (` · `-joined, column order), `hidden` and `sheet` are not drawn on the phone. A `sheet` column is not reachable on a phone yet (there is no sheet UI): that is a follow-up, so declare only data the phone can do without. A table with no or two primaries, or
more than two `keep` columns, throws in development. Rows keep the position they had at the last sort, filter or search change:
a row flipped by its own switch does not jump; a different set of rows takes a new snapshot. The headless `TableColumn.mobile`
and its stable tie-break belong to `@dominevo/ui-library`; until it carries them the roles are declared on `KitColumn`.

`DataListRow` (API 4) adds `titleLines?: 1 | 2`, `control?: { kind: 'switch'; value; label; disabled?; onChange }` (one instant
control, 44 px target, its press never reaches `onPress`), `badges?` (`{ label; tone?; icon?; muted? }`, at most three then `+N`),
`menu?` (`{ id; label; icon?; destructive?; onPress }`, the `⋯`: a card on the button on a wide window, a sheet on a compact one) and `dimmed?`.

### Deep links

`/media/...` links open the Media app when the hub's `media` app is an `rn-plugin`, with `initialPath` =
the sub-path: `/media` → `/`, `/media/series` → `/series`, `/media/movies` → `/movies`,
`/media/series/<id>?season=N` → `/series/<id>?season=N`, `/media/movie/<id>` → `/movie/<id>`,
`/media/play/<id>` → `/play/<id>`, `/media/search` → `/search`, `/media/settings` → `/settings`
(`src/plugins/media-deep-link.ts`). While the app is still a native route the link renders that route.

The shell draws the strip above every plugin (app name, ⋯ menu with reload) and removes the top safe-area
inset from what the plugin sees, so a plugin must not pad the top again. `useHostBack` is an
addition to host API 1: it answers a Back the plugin's own toolbar forwards to the host.

`icon` on `EmptyState` / `MenuRow` / `Row` is a catalog icon name, like the one `Icon` takes. A plugin that needs a native module the binary does not contain cannot be loaded:
the registry is the whole surface.

`DeviceControls` and `DeviceEvents` (planning#949) are the device detail a plugin's own sheet shows for a
device id: `DeviceControls` is the same row the camera accessory panel draws (the hub's row model with its
value and control; the registry control when the hub has no model), `DeviceEvents` reads the hub's device
transitions (who commanded the device and what it changed by itself). Also added to host API 2 without a bump:
a plugin guards them like `DataList` (`typeof kit.DeviceControls === 'function'`) and on an older app keeps its
own content.

`useKitIsAdmin` and `SettingsSchemaForm` (planning#945) let an addon app carry an administration section
that is NOT a hand-written form. `SettingsSchemaForm` reads `addonSettings.getScopedSettings({ addonId,
cap, scope })` — the schema the admin UI derives the same addon's settings form from — and draws it with
the viewer's own settings rows (the cells of a section in one card); one definition, two renderers. Field types drawn: `text`, `textarea`, `number`
(min / max, typed text validated), `boolean`, `select`, `multiselect` (`creatable` adds typed values),
`password`, `addon-action-button` (host API 38), `info` (HTML read as plain text), `editable-array` (rows of the scalar field types above,
`reorderable`, `fixedRows`, `rowTitleTemplate`, `minRows` / `maxRows`), `node-path` (a folder on the
field's node, chosen in a sheet that walks `filesystemBrowse` from the top of that node's disk; a
chosen folder can be removed again; a "Type a path" row in the sheet jumps to a typed or pasted
folder, such as another drive of a Windows node; `list` keeps one row per folder and stores an array or, with
`listStorage: 'lines'`, one path per line; a hub that has no folder browsing, or refuses it to the
session, gets a typed field instead (one path per line for a `lines` list; a list stored as an array
is then a read-only "Edit in the admin UI" row); a node named by a field the form lacks is a read-only
row),
`group` and `sub-tabs` flattened;
`showWhen` conditions hide a field by a sibling's value. Any other type (a device action, a colour, a
device picker) is a read-only "Edit in the admin UI" row, never a crash. Edits stay in a local draft;
the Save bar appears with the number of changes and sends ONE `updateScopedSettings` patch of the keys
that differ (Discard restores the served values; Save is blocked while a typed number is invalid). A
`password` field arrives as a view (`{ $secret, v, set }`) or `null`, never a value: the form shows one box
with "Set" / "Not set"; typing replaces, and for a stored secret with a reference an administrator has an
eye (planning#1785): the press asks `keychainAdmin.reveal` and the value is shown in that box only. While it is
left alone it is not in the draft, a cache or a log, and a Save does not send it. Once a person edits it, what is
in the box is what they typed and is a draft like any other. It is masked again on a second press, when the sheet
or the page is left, when the app leaves the front, when the session or hub changes, and after a Save, which reads
the stored view again (the view's `v` is the number of its format: nothing in it says that a value was replaced
under the same reference). Saving without a change sends nothing; emptying a box that showed a value removes it
(`{ $secretClear: true }`), and a stored value that cannot be shown has a "Clear" button instead. The form asks
for the value itself: an app cannot call `keychainAdmin.reveal` through the kit, which refuses it. The draft is
one per addon, capability, scope, node, hub and person: a new session of the same person keeps it. The eye needs nothing from the app and an older viewer simply
has none. The hub refuses the write to a non-admin whatever the app draws:
`useKitIsAdmin()` only decides whether the section is shown. Added to host API 2 without a bump; a plugin
guards both like `DeviceControls` (`typeof kit.SettingsSchemaForm === 'function' && typeof
kit.useKitIsAdmin === 'function'`, evaluated once at module level so the hook is never called when absent)
and on an older app hides the section.

## Trust

A plugin runs with the app's full privileges. Only first-party or signed addons may ship one, and the
hub admin installs it.

## DataList — a headless table, drawn compact

The table logic is `useDataTable(definition, rows)` from `@dominevo/ui-library/headless` (bundled
in the plugin, not a host module). `DataList` is the viewer's presentation of what it returns: a sticky
header with a search field and a sort button (the menu of the sortable columns: a card on the button on a wide window, a sheet on a compact one; the current column flips
direction), the Library's filter bar (one chip per filter, each opening the same anchored multi-select picker
with the counts in its rows, whatever the number of options; a boolean filter is an answer pair "X" /
"Not X"; a Reset chip while something is narrowed), then the rows and "N of M · sorted by X".

```tsx
const table = useDataTable(definition, rows)
<DataList
  table={table}
  sortColumns={definition.columns.filter((c) => c.sortable).map((c) => ({ id: c.id, label: c.label }))}
  keyExtractor={(row) => row.id}
  renderRow={(row) => <DataListRow title={row.name} subtitle={row.room} thumbnail={{ uri: row.image, glyph: 'thermometer' }}
                                   values={[row.value]} status="warning" statusLabel="Low battery" onPress={() => open(row)} />}
/>
```

`table` is the controller as returned (the kit reads `rows`, `totalCount`, `filteredCount`, `filters`,
`filtersActive`, `search`, `sort`, `setSearch`, `toggleFilter`, `clearFilters`, `setSort`). Optional:
`searchPlaceholder`, `optionLabel(filterId, value)`, `emptyText`. The row's `status` is
`success | warning | danger | info | neutral`; `statusGlyph` / `thumbnail.glyph` are icon-catalog keys.
Added to host API 2 without a bump (additive, like `useNotice`): a plugin that needs it declares
`hostApi` 2 and must treat a missing export as "update the app" via its own guard.


## Host API 3

API 3 raises the floor for an app that draws its section title with the kit's `ScreenToolbar`: an older viewer has no such export, so such an app declares `hostApi: 3` and an older viewer refuses it with the "update the app" screen instead of crashing at render. The ids a plugin may require are unchanged. API 4 does the same for an app that uses `AppSections`, the toolbar's two-action rule or the new `DataList` / `DataListRow` props: it declares `hostApi: 4`.

## Host API 5

API 5 adds the module id `react-native-webview` (native only). A plugin that requires it declares `hostApi: 5`, so an older viewer refuses it with the "update the app" screen by version instead of failing on the missing module. On web the require throws "module react-native-webview is not available in this build of the app (host API 5)" (no web build): the plugin renders DOM there and never requires it.

### Building blocks for admin-style plugins (planning#1178, host API 5)

Added to host API 5 together with the webview module (unshipped, so no further bump): a plugin that uses any of them declares `hostApi: 5`. Strings the components draw (status words, "Follow", "Copy", …) come from the viewer's catalog (`v2.kit.*`, en + it); pass `label` where a plugin needs its own wording. A missing value is always the dash `—`, never `0`; an unanswered status is `unknown`, never `offline`. Source: `src/components/ui/`; every state on one page: the dev-only `/kit-showroom` route.

```
StatusPill(props: { status: 'online'|'degraded'|'failed'|'updating'|'offline'|'unknown'; label?; size?: 'sm'|'md' })
toStatusKind(raw: string | null | undefined): StatusKind     // server words and aliases; anything else → 'unknown'
StatTile(props: { label; value: number|string|null|undefined; unit?; format?: { decimals? }; trend?: { delta: number|null; goodWhen?: 'up'|'down'; label? }; children? })
KeyValueCard(props: { title?; items: { key; label; value; unit?; mono? }[] })
Sparkline(props: { samples: (number|null)[]; label: string; width?; height?; tone? })   // null = a gap in the line
SegmentedTabs<T>(props: { options: { id: T; label; count?: number|null; disabled? }[]; value: T; onChange; scrollable?; onClose?; onAdd? /* API 9 */ })
SearchField(props: { value; onChange; placeholder?; autoFocus? })
FilterChips(props: { options: { id; label; disabled?; leading? }[]; selected: string[]; onChange; mode?: 'single'|'multi' })
matchesQuery(text, query): boolean   toggleChip(selected, id, mode): string[]
LogView(props: { lines: LogViewLine[] /* oldest first */; level?; onLevelChange?; query?; initialFollow?; empty? })
filterLogLines(lines, minLevel, query?)   LOG_LEVELS
JobProgress(props: { title; state: JobState; onRetry? })     // JobState: queued | running{progress} | succeeded | failed{error:{name,message?}}
advanceJob(state, event), JOB_QUEUED                         // start | progress(fraction|null) | succeed | fail(error) | retry
FormSheet(props: { visible; title; fields: FormFieldSpec[]; values; secrets?; onChange; onSecretChange?; serverErrors?; submitLabel?; busy?; onSubmit; onCancel })
SecretField(props: { label; isSet: boolean; change: SecretChange; onChange; error?; disabled? })
SecretChange = { kind: 'keep' } | { kind: 'set'; value } | { kind: 'clear' }   KEEP_SECRET   secretPayload(change): string | null | undefined
CodeBlock(props: { code: unknown /* string as is, else JSON */; copyable?; maxHeight? })
```

## Host API 6

API 6 adds no module id: it widens the kit, all additive (an app built for API 5 draws exactly as before). An app that uses any of the following declares `hostApi: 6`, so an older viewer refuses it by version.

```
DataListThumbnail: { uri?; headers?; mediaType?: string /* 'image/svg+xml' when the address has no .svg */; glyph? }
   // SVG (an addon logo) is fetched with `headers` and drawn on iOS / Android too; raster and SVG are fitted whole (contain), never cropped; a failed load falls back to `glyph`
icon names (EmptyState.icon, MenuRow.icon, DataListRowBadge.icon, DataListMenuItem.icon, KitHeaderAction.icon, DataList empty.icon)
   // resolve through the full icon catalog (`users`, `server`, `shield`, …), not a short list; an unknown name is the neutral glyph
SegmentedTabs option:   { id; label; count?; disabled?; icon?: string }   // labels beat icons: when any label would not fit beside its icon at the strip's width, ALL icons drop (never icon-only)
StatTile(props):        { …; icon?: string }
StatusPill(props):      { …; icon?: string }   // replaces the status glyph; the word still carries the meaning
KeyValueCard item:      { key; label; value; unit?; mono?; icon?: string }
ScreenToolbar(props):   { …; logo?: ReactNode } // the app's own logo, between Back and the title
FormSheet(props):       { …; note?: string }    // read-only text above the fields
FormFieldSpec:          kind 'boolean' (value 'true' | 'false' in `values`), 'select' ({ options: { value; label }[]; value stored as the option's value; `placeholder` names "nothing chosen yet"), 'note' ({ text }, no value, never an error)
```

`SecretField` and `FormSheet` never receive a stored secret: the hub tells the app only whether one is set (`isSet`), and the field reports a change (keep / replace / clear), not a value. `secretPayload` turns it into the write: `undefined` leaves the secret alone, a string replaces it, `null` removes it.

## Host API 7

API 7 adds no module id: it widens the kit, all additive (an app built for API 6 draws exactly as before). An app that uses any of the following declares `hostApi: 7`, so an older viewer refuses it by version.

```
Timeline(props):        { items: TimelineItem[]; window: { fromMs; toMs }; merge?: boolean /* default false: one card per item */;
                          renderThumb?(args: { item; width; height }): ReactElement; captionFor?(item): string; onItemPress?(item);
                          filters?: { label; active; render(close): ReactNode } /* the Filters chip and the panel it opens over the timeline */;
                          zoomIndex?: number; overlay?: ReactNode /* over the empty axis: loading / empty / failed */ }
TimelineItem:           { id; atMs; endMs?; kind; deviceId; caption: string | null; thumbnail: { url?; mintUrl?; fallbackId? } | null; members }
useMediaDownload():     (request: { url; fileName; mime; headers? }) => Promise<boolean>   // false: the operator got nothing (see below for the desktop window)
MediaViewer(props):     the viewer's media modal: { visible; title; media: ViewerMedia; metaRows; actions?; beforeMeta?; footerHint?; accent; mediaId; onMediaError; closeLabel; onClose }
```

`useAuthHeaders()(url)` answers the hub sign-in only for an address the sign-in belongs to: the origin of the connected hub (same scheme, host and port), or the origin the viewer elected for that hub, the one `useKitMediaOrigin().origin` hands out. Every other address answers `undefined`, whoever named it (a hub answer included), and so do a local file, a signed link, and a relative address outside the browser. Build the address with `useHubUrl()` or on `useKitMediaOrigin().origin` and the header follows; an app never takes part in the election. The answer is decided when the function is called, so a function kept from an earlier render is right for an address elected since. An address elected for one hub means nothing once another hub is connected or the session ended. A hub reached over https never elects a plain-http address: its media then comes from the connected hub.

`useMediaDownload` on a phone or tablet follows the same rule: the `Authorization` header of the request goes only to the connected hub or to the address elected for it. Any other address is still downloaded, with every other header the request carries and without that one.

`useMediaDownload` inside the desktop window (shell bridge API 4): the window saves the file itself, with the `Authorization` header of the request and nothing else, behind its own save dialog, and the promise resolves when the file is written. This holds ONLY for an absolute `http(s)` address on the origin of the connected hub (same scheme, host and port); the window is narrower than `useAuthHeaders` here, because it holds a sign-in for the connected hub alone. Any other address (another hub, the elected media address, a public link, another port, a relative path, or no connected hub) is opened as before: no header is sent, the `headers` of the request are ignored, and no notice is raised. A save dialog the person closed answers `true` (nothing went wrong, nothing to say). A refusal or a failed download answers `false` and the host has ALREADY told the person why, so an app adds at most a short line of its own.

`Timeline` draws newest at the top, scrolling down goes back in time; it fills the height its parent gives it (`flex: 1`). A failed or unanswered read is the consumer's to say through `overlay`: an empty axis alone means nothing was found.

## Host API 8

API 8 adds no module id: it widens the kit, additively. An app that uses it declares `hostApi: 8`.

```
useKitBottomInset():    number   // points the floating bottom bar covers; 0 outside AppSections' bar
kitScrollBottomPadding(base: number, inset: number): number   // base + inset: a scroller's bottom padding
```

`AppSections` no longer shortens the app's body: the body runs to the window edge and the bar floats over it. A kit `DataList` and the Settings page add the inset themselves; a hand-rolled `ScrollView` / `FlatList` pads its bottom with `kitScrollBottomPadding(base, useKitBottomInset())` so the last row clears the bar.

## Host API 9

API 9 adds no module id: it widens the kit, additively (planning#1247). An app that uses any of the following declares `hostApi: 9`, so an older viewer refuses it by version instead of drawing it half.

```
useKitStorage(namespace: string): { ready: boolean; getItem(key): Promise<string | null>; setItem(key, value): Promise<void>; removeItem(key): Promise<void> }
   // a small key-value store on this device, keyed by the active hub AND the signed-in user: two hubs or two people never share an entry.
   // `ready` is false until both are known, and every call rejects until then. Values are strings: serialise your own.
SegmentedTabs(props):   { …; onClose?: (id) => void; onAdd?: () => void }
   // onClose gives every tab a × (spoken "Close <label>") and makes the strip scroll; onAdd draws a "+" after the strip, outside the scroll.
   // Closing is the app's decision: the active tab stays until the app changes `value`.
KIT_WIDE_BREAKPOINT:    720      // window width from which a kit table shows real columns; use it for your own wide layouts
AppSections(props):     { …; persistent?: ReactNode }
   // stays mounted whichever section is active, fills the area above the sections and below the bar (touches pass through
   // where it draws nothing), reads the bar's footprint with useKitBottomInset(), and may call useAppSectionsHidden like a pushed screen.
useKitKeepFrame(enabled = true): void   // call from the app's root: ask the shell to keep this app's frame mounted (hidden) when the user switches app
useKitFrameActive(): boolean            // true while this frame is the app on screen AND the application is in the foreground
ScreenToolbar(props):   { …; onTitlePress?: () => void; titleBadge?: number }
   // the title becomes a button (announced as one; the badge is part of its spoken label); titleBadge draws a count after the title (99+ above 99).
```

**Keeping a frame.** The shell keeps ONE plugin frame alive: the app the user just switched away from, if it called `useKitKeepFrame`. The frame stays mounted behind the next app (`display: none`), so its state, sockets and sessions survive. It is released, and comes back as a fresh mount, after 10 minutes hidden, on a memory warning, on a server change, or when another app that opted in takes the slot. A deep link into the app also opens it fresh. While hidden the frame claims no shell header, no immersive mode and no Back, and the bar of the app on screen is untouched; stop your own timers, polling and streams while `useKitFrameActive()` is false.

**Gating on the additions.** The viewer refuses a bundle whose `hostApi` is higher than its own, so an app built for 9 never runs on a shell without these exports: declare `hostApi: 9` in the bundle and use them freely.

## Host API 10

API 10 adds no module id: it widens the kit, additively (planning#1252). An app that uses any of the following declares `hostApi: 10`; an app that wants to run on an older viewer detects each export by its presence (`typeof kit.useKitPushStatus === 'function'`, evaluated once at module level) and hides what it cannot do.

```
useKitPushStatus():     { state: 'unsupported' | 'unknown' | 'not-asked' | 'denied' | 'registering' | 'registered' | 'error';
                          detail: string | null; deviceName: string | null; requestPermission: () => void }
   // push on THIS phone, from the viewer's own registration runtime (the Settings "Receive notifications" row reads the same facts).
   // 'unknown' = the phone's permission has not been read yet: show nothing, never "not asked". 'registering' also covers a phone that
   // never synced with this hub. detail is localized; deviceName is this phone's name on the hub once registered. requestPermission opens the viewer's
   // pre-permission screen (not asked, blocked) or retries the registration (registering, error); it does nothing otherwise. The app steps
   // aside while the screen is up; an app that is not on screen does not open it.
useKitSendTestPush():   { available: boolean; send: (input: { media: ('image' | 'gif' | 'video' | 'live')[]; cameraId: number | null })
                          => Promise<{ ok: true } | { ok: false; error: string }> }
   // a test notification to THIS phone, the Settings panel's choices: any of the four media kinds (empty = the plain push) and the camera
   // the media is rendered from (required with a media kind). The host fills in this phone's device and installation ids; the app never sees them.
   // `available` is false while the phone is not registered on this hub. ok is true when the hub sent the push; a refusal comes back as a localized error.
useKitLaunchParams():   Readonly<Record<string, string>>
   // the query the app was opened with: the same object for one launch, a new one when the app is launched again with other params.
```

**Added to API 10 afterwards (planning#1198), no version bump.** These are additive exports: an app that wants them on a viewer that predates them detects each by presence at module level (`typeof kit.KitRichText === 'function'`) and keeps its plain rendering otherwise. An app that needs them declares nothing new; the version number stays 10.

```
Timeline(props):        { …; flat?: boolean }   // plain cards: no -2/0/+2 degree tilt, a neutral border (the kind colour stays on the caption's dot). Default off.
KitRichText(props):     { text: string; size?: number; muted?: boolean; numberOfLines?: number; selectable?: boolean; onLinkPress?(href: string); testID?: string }
   // a notification body as Text, never as markup. Accepts plain text, the HTML subset b strong i em u a br p ul ol li code, markdown
   // (**bold**, *italic*, `code`, [text](url), "- " and "1. " lists, "# " headings, a blank line = a new paragraph), or a mix. Any other tag is dropped and
   // its text kept. A link needs an http, https, mailto or tel address (anything else keeps its text, no link) and opens through the viewer's link opener.
useKitClipboard():      { copy(text: string): Promise<boolean> }   // true: the text is on the clipboard. Never throws.
useKitShareFile():      { share(file: { name: string; mimeType: string; text: string }): Promise<'shared' | 'downloaded' | 'failed'> }
   // web: the browser downloads it ('downloaded'); phone: a cache file and the system share sheet ('shared'); 'failed': the operator got nothing.
```

`Timeline` cards are sized for their 16:9 picture plus caption at any width; an app built before this fix drew them in a slot that cut the caption off from a 380 px wide timeline up.

**Opening an app at a place.** A viewer URL opens an `rn-plugin` app with a query:

```
/apps/<appId>?<key>=<value>&…        /apps/notifications?section=settings&settingsPage=phone
```

The shell opens the app and passes the query as the app's entry path `/?<query>` (`initialPath`) and through `useKitLaunchParams()`. A link with no query (`/apps/<appId>`) opens the app at its root. An app the hub does not offer, or one that is not an `rn-plugin`, lands on the Viewer home. Values are strings; empty ones are dropped. Deep links, push taps and the hub's link builder use this shape (`src/apps/app-launch-link.ts`).

## Host API 11

API 11 adds no module id: it widens the kit, additively (planning#1264). An app that uploads a person's file declares `hostApi: 11`; an app that wants to run on an older viewer detects the export by presence (`typeof kit.useKitFileUpload === 'function'`, evaluated once at module level) and hides the control.

```
useKitFileUpload():  {
  pickFiles(options?: { kinds?: 'documents' | 'media' | 'any'; multiple?: boolean }): Promise<{ name: string; size: number | null; mimeType: string | null; handle: string }[]>
  uploadFile(handle: string, request: { url: string; method?: 'PUT' | 'POST'; headers?: Record<string, string> },
             options?: { onProgress?(p: { sent: number; total: number }): void; signal?: AbortSignal }):
    Promise<{ ok: true; status: number; body: string } | { ok: false; failure: 'http' | 'network' | 'cancelled' | 'unknown-handle'; status: number | null; body: string }>
  release(handle: string): Promise<void>
  adoptFiles(files: File[]): { name; size; mimeType; handle }[]   // web and Electron: files dropped on the page
}
   // pickFiles: the system document picker (a hidden file input on the web); [] when the person cancels or the picker fails. 'any' is the default.
   // uploadFile: phone: the file streams from disk through the native upload task as a binary body; web: the browser streams the File through XMLHttpRequest.
   // Neither ever puts the bytes in JS as a string. total is 0 while unknown. A 2xx is ok; any other status is failure 'http' with the answer's body (a hub refusal's
   // { reason } JSON), so the app reads the reason there. Never throws. Pass the headers from useAuthHeaders(url) and the URL from useHubUrl().
   // release: forget the handle and delete the phone's cache copy; call it when the upload is done or abandoned.
KitDropZone(props):  { onFiles(files: KitPickedFile[]): void; disabled?: boolean; style?; children: (state: { active: boolean }) => ReactNode }
   // web and Electron: wrap a list; `active` is true while a FILE is dragged over it (a text selection does not count). Dropped files arrive already registered:
   // give each handle to uploadFile. Draws nothing of its own. On the phone it renders the children untouched and never calls onFiles.
```

An app built for 11 never runs on a shell without these exports: the viewer refuses a bundle whose `hostApi` is higher than its own.

## Host API 12

API 12 adds no module id: it widens the core `Timeline` with day paging, additively (planning#1270). An app that passes `loadDay` declares `hostApi: 12`; an older viewer ignores an unknown prop and would show only the first page, so the app must not rely on it.

```
Timeline(props):  { …; loadDay?(dayStartMs: number): Promise<TimelineItem[]>; onLoadDayError?(dayStartMs: number, error: unknown): void }
```

- Clustering needs no new prop: `merge: true` already folds items by the camera timeline's rule (`clusterByZoom`: one card covers the span its height spans at the zoom, members page in the card's carousel through `renderThumb` / `captionFor`). `flat` is only the plain look (no tilt, neutral border); it never changed placement.
- `loadDay` is called with a LOCAL midnight when the scroll comes within one viewport of the oldest end of the axis. The first call is for the day just before `window.fromMs` (that day itself when `fromMs` is mid-day; repeated ids are dropped, the consumer's own items win). Its items join `items` and the axis grows to that midnight. At most one call is in flight; each day is asked once; at most 30 days are paged.
- A new `loadDay` identity is a new query (a filter changed): paged days are dropped and paging starts over, so memoise it. A rejected day (or a `loadDay` that throws) is not retried until then; the viewer logs it, `onLoadDayError` says which one failed (an error it throws is contained), and the app decides whether to show it through `overlay`.

## Host API 13

API 13 adds no module id: it adds the kit export `KitScreenScroll`, a ScrollView for a screen of an addon app (planning#1268). An app that uses it declares `hostApi: 13`; an older viewer has no such export.

```
KitScreenScroll(props):  every ScrollView prop (contentContainerStyle, refreshControl, keyboardShouldPersistTaps …)
```

- Under `AppSections` the floating bottom bar is drawn over the screens, so a plain `ScrollView` ends behind it and its last rows cannot be reached. `KitScreenScroll` adds the bar's inset to the content's bottom padding on its own.
- The padding you declare is the base: `contentContainerStyle` `paddingBottom`, else `paddingVertical`, else `padding`, else 0. The result is `base + inset`; every other style key is kept. Outside `AppSections`, inside a sheet (it covers the bar), and whenever the side rail is shown, the inset is 0 and the padding is exactly yours.
- Use it for every screen-level scroller instead of `ScrollView` and do not add the inset yourself (`useKitBottomInset` / `kitScrollBottomPadding` stay for lists that are not a ScrollView, such as a `FlatList`: pass `kitScrollBottomPadding(base, useKitBottomInset())` there).
- The host's own Settings section renders through it, so there is one rendering.

## Host API 14

API 14 adds no module id: it adds the kit export `Selector`, the viewer's one selector (sheet on a phone, anchored card on a regular window) that every filter and picker uses (planning#1093 S3). It is the same component the host draws; a plugin never styles its own.

```
Selector(props):  kind 'single' | 'multi' | 'menu', label, options | groups, value, onChange, state ('ready' | 'loading' | 'failed'),
                  trigger 'chip' | 'none' (+ open / onOpenChange / anchor), searchable, emptyMeans ('all' | 'none', multi),
                  selectAll (multi), virtualise (true | false | 'auto'), labelOverrides, toolbar, footer, emptyMessage, testID
```

- `selectAll` adds a "Select all" button to the header (it ticks every row the search leaves; what was ticked stays) and a Select all / Clear to each titled group, which touches only that group.
- `virtualise` defaults to `auto`: from 60 rows up the list is windowed (one `FlatList` the surface does not wrap in a scroller), so hundreds of cameras never mount hundreds of rows. A group header is a row of the window.
- `labelOverrides` replaces words of one selector (`failed`, `noMatches`, `searchPlaceholder`, …) where the shared ones do not fit.
- The search box shows from 8 rows up, as on every selector; `searchable` forces it on or off.
- `collapsible` folds groups with a chevron (several groups only; one of 8 rows or more starts folded unless it holds a tick or a search runs; Select all still reaches folded rows); `searching` tells it the owner's own search is running.
- `toolbar` is drawn under the search row and `footer` under the list (filter chips, a count, a note): the owner narrows `groups` itself and runs its own search with `searchable: false`.
- Older host: an app that wants the selector tests for the export (`typeof kit.Selector === 'function'`, never a version number) and keeps its own `PickerSheet` list otherwise. Declare the `hostApi` you already had: the bundle then still loads on a host at 13.

## Host API 15

API 15 adds no module id: it adds the kit export `useKitSharedFiles`, the files a person sent to an app from the system share sheet (planning#1264). An app that uses it declares `hostApi: 15`; an older viewer has no such export (detect it by presence, as for `useKitFileUpload`).

```
useKitSharedFiles(inboxId: string | null): { files: readonly KitPickedFile[]; status: 'loading' | 'ready' | 'gone' }
```

- How an app gets files: the app entry declares `acceptsFiles?: { route: string; maxBytes?: number }` (a PROPOSED server field; the viewer lists no app without it, and ignores a value it cannot read). The viewer's "Send to…" sheet lists those apps, refuses (by file name) an app whose `maxBytes` a file exceeds, and opens the picked one at `route?share=<inboxId>`. The app reads the id with `useKitLaunchParams().share` and passes it to the hook.
- `files` are `KitPickedFile` descriptors (`name`, `size`, `mimeType`, `handle`) in the order they were shared. The handles are the SAME kind `useKitFileUpload().pickFiles` returns: `uploadFile(handle, request)` and `release(handle)` take them unchanged. Any file type is accepted; what to do with it is the app's concern.
- `status`: `loading` until the inbox is read; `ready` with at least one file; `gone` when the inbox does not exist (released, older than 24 h, never written) or `inboxId` is `null`. `gone` has no files.
- Lifetime: the inbox folder is deleted when every handle of it is released, and any inbox older than 24 h is deleted when the app starts. Release what the app has finished with (uploaded or dismissed). Calling the hook twice for one inbox answers the same handles.
- Not available on the web: a share target needs the native app, so `status` is `gone` there.

## Host API 16

API 16 adds no module id: it adds kit exports and props for a plugin `Timeline` (planning#1288). An app that uses them declares `hostApi: 16`; an older viewer lacks them (detect `useKitShareMedia` by presence; an unknown `Timeline` prop is ignored there).

```
useKitShareMedia(): { share(request: { url: string; fileName?: string; mimeType?: string }): Promise<'shared' | 'downloaded' | 'failed'> }
Timeline props (all optional, additive):
  thumbRow?: boolean                      // default: merge || onLongPressEntry !== undefined
  zoomControls?: boolean                  // the camera timeline's range - and +; zoomIndex is the start
  onLongPressEntry?: (item: TimelineItem) => void
```

- `thumbRow`: on by default with `merge` (intended: the Notifications Activity tab, the one plugin timeline, gets the row; pass `thumbRow={false}` for the single picture). A card is the camera timeline's horizontally scrollable row, one thumbnail per entry of the cluster. `renderThumb` is called per entry (with the smaller panel size) and `onItemPress` names the entry pressed, not the cluster's anchor. `false` keeps the single 16:9 picture.
- `zoomControls`: draws the same glass `-` range `+` as the camera timeline, stepping the same ladder (`stepZoomIndex`). The Timeline keeps the level itself; a changed `zoomIndex` prop resets it.
- `onLongPressEntry`: a hold on one thumbnail (450 ms, with the camera's growing-pill feedback). The camera's action menu never opens on a plugin timeline. Offer share here with `useKitShareMedia`, or save with `useMediaDownload`.
- `useKitShareMedia().share`: fetches `url` (absolute, or a hub path), then opens the system share sheet (native) or Web Share / a download (web). `fileName` defaults to the URL's last path segment, `mimeType` to the extension's (else `image/jpeg`). The hub credential follows `useAuthHeaders`: attached when the resolved URL is on the connected hub's own origin or on the address elected for it; an address on any other origin is fetched WITHOUT it (the host never sends the hub's token elsewhere). Never throws: `failed` means the person got nothing.
- `SegmentedTabs` pills now share one height and, when they fit, one width (no new prop).

## Host API 17

API 17 adds no module id: it adds kit exports for a plugin that tests notifications (planning#1292). An app that uses them declares `hostApi: 17`; an older viewer lacks `useKitSendTestCall` (detect it by presence).

```
useKitSendTestPush().send(input: { media: ('image'|'gif'|'video'|'live')[]; cameraId: number | null; groupId?: string })
  : Promise<{ ok: true } | { ok: false; error: string; reason?: 'group-not-found' }>
useKitSendTestCall(): { send(input: KitTestCallInput): Promise<KitTestCallResult> }
KitTestCallInput = { cameraId?: number; delaySeconds?: 0 | 5 | 10 | 30; ringSeconds?: number; end?: { kind: 'withdrawn' | 'answered-elsewhere'; afterSeconds: number } }
KitTestCallResult =
  | { status: 'sent'; callId: string; cameraId: number; ringSeconds: number; end?: KitTestCallInput['end'] }
  | { status: 'scheduled'; callId: string; cameraId: number; ringSeconds: number; startsAtMs: number; end?: KitTestCallInput['end'] }
  | { status: 'refused'; reason: KitTestCallRefusal; retryAfter?: number; detail?: string; error: string }
  | { status: 'failed'; error: string }
KitTestCallRefusal = 'not-own-device' | 'installation-mismatch' | 'rate-limited' | 'no-call-token' | 'camera-not-visible' | 'no-camera' | 'camera-busy' | 'not-ringable' | 'not-sent'
```

- `groupId` (on the test push; host API 20 names it so): the notification group to simulate, so the phone shows the group's identity (avatar, the name this person sees). A group that does not exist, or that the person may not test (an administrator: any; anyone else: one this phone is a member of), answers `{ ok: false, reason: 'group-not-found' }` with a localized `error`; any other failure has no `reason`. Absent: the plain test.
- `useKitSendTestCall().send`: rings THIS phone as a doorbell call, the ring a doorbell press sends. The host fills in the phone's device and installation ids; the app never sees them. Every input field is optional: no `cameraId` rings the first doorbell the person can see (else the first camera), no `delaySeconds` rings now, no `ringSeconds` uses the doorbell's ring time, no `end` lets the ring run out unanswered. `end.afterSeconds` must be shorter than the ring.
- `sent`: the ring left now. `scheduled`: it leaves at `startsAtMs` (a failure after that is not reported). `refused`: the hub said no, `reason` names why (`retryAfter` is seconds, for `rate-limited`; `detail` is the call push's own drop reason, for `not-ringable`) and `error` is localized. `failed`: the hub was not reached, this phone is not registered, or it did not answer in time. Never throws.

## Host API 18

API 18 adds no module id: it lets the Notifications app test a saved server other than the active one (planning#1292). An app that uses it declares `hostApi: 18`; an older viewer lacks `useKitTestTargets` (detect it by presence) and ignores `serverId`, testing the active server.

```
useKitTestTargets(): readonly { serverId: string; name: string; active: boolean }[]
useKitSendTestPush().send(input: { ...; serverId?: string })
useKitSendTestCall().send(input: { ...; serverId?: string })
```

- `useKitTestTargets`: the saved servers this phone holds a push registration on, with the hub's own name (else the label this phone saved it under) and whether it is the server the app is connected to. A server with no registration of this phone is not listed.
- `serverId` (on the test push and the test call): which saved server to test. Absent: the active server, exactly as before. Present: that hub is called with its own stored session, not the active one's. A `serverId` that is not a saved server, a server where this phone is not registered, or one this phone is signed out of, answers `{ ok: false, error }` (push) or `{ status: 'failed', error }` (call) with a localized `error` and calls no hub; it never falls back to the active server.
- `useKitSendTestPush().available` still describes the active server only.

## Host API 19

API 19 adds no module id: it adds the media gallery of one notification (planning#1289). An app that uses it declares `hostApi: 19`; an older viewer lacks the exports (detect them by presence).

```
MediaGallery({ items, load, canDelete, onShare, onSave, onDelete, onRetry, onStartLive }): JSX.Element
ActionButton({ label, icon, onPress, disabled?, danger? }): JSX.Element
FileTile({ kind, uri?, headers?, missing?, selected?, duration?, label, onPress? }): JSX.Element
MediaViewer media: { kind: 'audio', url, headers? }   // new arm, played with controls
```

- `MediaGallery` shows a 16:9 pane, a strip of tiles (only with more than one file), one detail line and an action row. Items are `{ id, kind: 'live' | 'still' | 'gif' | 'clip' | 'audio' | 'crop', label?, time?, size?, source?, durationLabel?, cropOf?: 'person' | 'face', url?, thumbUrl?, headers?, missing?: { reason, date? } }`. The component orders them live, still, gif, clip, audio, crop (stable inside a kind).
- Selection: the first still, else the first file that is not live, else the first. A live view is never selected, and never starts, by itself: `onStartLive(item)` runs only on a tap (the kit has no live player; the caller decides what starting means).
- `load` is `'loading'` (skeletons, actions disabled), `'ready'` or `'unknown'` (the read failed: "could not be read" with Try again, which calls `onRetry`). `ready` with no items shows "This notification has no files".
- Actions: Share, Save, Full screen, Delete. Share, Save and Full screen are disabled for a live view and a missing file. Delete is not drawn for a live view, a missing file or when `canDelete` is false; it asks through the confirmation dialog, calls `onDelete`, then raises a notice and moves the selection to the neighbouring file. Save raises a "saved to this device" notice after `onSave` resolves. Share and Save callbacks do the transfer themselves.
- Full screen is the kit `MediaViewer`, paged through the recorded files (the live view is skipped).
- `ActionButton` and `FileTile` are the tile and the button the gallery is made of, exported so an app draws the same ones.

## Host API 20

API 20 adds no module id: it renames the group field of the test push (planning#1259). `useKitSendTestPush().send` takes `groupId` and answers `reason: 'group-not-found'`; the names it had at API 17 to 19 are gone. An older viewer ignores `groupId` and sends the plain test.

## Host API 21

API 21 adds no module id: it adds the generic pieces of a shell app (planning#1468). An app that uses them declares `hostApi: 21`; an older viewer lacks the exports (detect them by presence).

```
Button({ label, onPress, kind?: 'primary' | 'secondary' | 'danger', size?: 'md' | 'lg', disabled?, busy?, grow?, testID? })
ProgressStrip({ progress: Progress, width, color, trackColor, height })   // Progress = { kind: 'known', fraction } | { kind: 'unknown' }
SaveDiscardBar({ onSave, onDiscard, message?, dirty?, saving?, saveDisabled?, testID? })
Row({ label, description?, value?, icon?: string, onPress?, danger?, right?, last?, leading?, selected?, disabled?, action?, footnote?, testID? })
ProgressRing({ value: number | null, size?, strokeWidth?, children?, label?, testID? })
OptionRow({ label, state: 'idle' | 'chosen' | 'right' | 'wrong', onPress, disabled?, testID? })
useKitNetwork(): { kind: 'wifi' | 'cellular' | 'ethernet' | 'other' | 'offline' } | null
```

- `Button`, `ProgressStrip` and `SaveDiscardBar` are the viewer's own, exported as they are. `Row` is the settings row of a `Section` card; its `icon` is a catalog icon name, as on `MenuRow`, and an unknown name draws the neutral Layers glyph (never nothing, never an error).
- `ProgressRing`: `value` is `0..1`, or `null` when how far is not known. Unknown is a short arc that turns and announces no number, never an empty ring (under the system's Reduce Motion setting the arc is static and still announces no number); 0 is a known empty ring that announces 0. `children` are drawn in the middle. `label` is read out with the value.
- `OptionRow` is a radio: `chosen` is its checked state (`aria-checked`), not a word in its name, so the app wraps the options of one question in a radiogroup. Right and wrong are drawn with a shape (check, cross) and a word ("Right", "Wrong"), and the word is part of the accessible name ("Paris, Right"); colour only reinforces. The row is at least 44 px high, wraps a long option and grows with the system text size.
- `useKitNetwork`: the kind of link this device is on, `null` until the platform answers. No signal strength and no cellular generation are exposed. On the web the kind comes from the browser's connection API where it has one, else `other`; `offline` follows the browser's online state.
- Theme: `useKitTheme().typography.size` gains `xl` 20, `xxl` 26 and `xxxl` 30, and `colors` gains `categoryA`, `categoryB` and `categoryC` (generic categories: the meaning is the app's own, always paired with a word or a shape, never colour alone).
- Every state is on the dev-only `/kit-showroom` route.

## Host API 22

API 22 adds no module id: it adds a file store for text (planning#1468). An app that uses it declares `hostApi: 22`; an older viewer lacks the export (detect it by presence). Not for small values: those stay in `useKitStorage`, whose entries are capped by the platform's key-value store.

```
useKitFiles(namespace: string): KitFiles
KitFiles = {
  availability: { available: true, maxFileBytes, maxTotalBytes } | { available: false, why: 'no-scope' | 'no-file-system' | 'invalid-namespace' }
  write(name, text):  Promise<{ ok: true, bytes } | KitFileFailure>
  read(name):         Promise<{ ok: true, text, bytes } | { ok: false, reason: 'not-found' } | KitFileFailure>
  remove(name):       Promise<{ ok: true, existed } | KitFileFailure>
  list():             Promise<{ ok: true, files: { name, bytes }[] } | KitFileFailure>      // sorted by name
  usage():            Promise<{ ok: true, usedBytes, limitBytes } | KitFileFailure>
}
KitFileFailure =
  | { ok: false, reason: 'unavailable', why }                        // same `why` as availability
  | { ok: false, reason: 'invalid-name', why: 'empty' | 'too-long' | 'separator' | 'control-character' | 'reserved-prefix' | 'not-text' }
  | { ok: false, reason: 'invalid-text' }                            // the text has a lone surrogate, which cannot be written as UTF-8
  | { ok: false, reason: 'too-many-files', count, limit }            // a NEW name when the app already has 1000 files; replacing is still allowed
  | { ok: false, reason: 'too-large', bytes, limitBytes }            // one file over 1 MiB
  | { ok: false, reason: 'quota-exceeded', bytes, usedBytes, limitBytes }   // the app would pass 20 MiB (usedBytes excludes the file being replaced)
  | { ok: false, reason: 'disk-full' }
  | { ok: false, reason: 'io-error', message }
KIT_FILE_MAX_BYTES = 1048576, KIT_FILES_MAX_TOTAL_BYTES = 20971520, KIT_FILES_MAX_COUNT = 1000, KIT_FILE_NAME_MAX_BYTES = 80
```

- Scope: the active hub, the signed-in user and `namespace`, the three `useKitStorage` uses. Two apps, hubs or users never see each other's files. Until the hub and the user are known the store is `unavailable` (`no-scope`); there is no shared fallback.
- Nothing throws for an expected case; every answer is a value. A failed read is `io-error`, never an empty string; a failed `usage` or `list` is a failure, never 0 bytes or no files; a missing file is `not-found` (and `remove` of a missing file succeeds with `existed: false`). Running out of space is `disk-full`, distinct from `too-large` and `io-error`, but it is best effort: iOS words every failed write alike, so the viewer compares the free space with what the write needed, and a full disk can still answer `io-error`. Check `ok` before using the rest.
- Limits are in UTF-8 bytes: 1 MiB per file, 20 MiB and 1000 files per app. Text with a lone surrogate is refused (`invalid-text`), so the bytes written are always the bytes reported. A refused write changes nothing; the existing file stays. Writing a file replaces it; only the difference counts against the 20 MiB.
- Names are refused, never changed: empty, over 80 UTF-8 bytes, containing `/`, `\` or a control character, starting with `.` or `~`, or not valid text. Two names that differ only by case are two files, on every platform.
- Writes are whole or absent: the text goes to a temporary file in the same folder and is moved over the final name, with the old file kept aside until then (iOS replaces by deleting the destination first, so a plain move is not enough). A crash leaves at most a leftover that is never listed or counted and is cleaned on the next call (a leftover that cannot be deleted stays outside the 20 MiB). `remove` deletes the kept-aside copy first and answers `io-error`, the file untouched, if it cannot. Calls on one hub run one at a time: two writes of one name end with one whole content, and writes made at once cannot pass 20 MiB together.
- Where: the app's document directory (`<documents>/kit-files/<hub>/<user>/<namespace>/`), not the cache the system may clear. The folder is NOT excluded from the device backup: the viewer has no way to set that today, so the files are included in the iCloud / device backup.
- Who keeps them (host API 36, `KIT_FILES_END_WITH_PERSON === true`): the person who signs out and in again on that hub finds the files. When ANOTHER person signs in there, the files of everybody else on that hub are deleted; when the hub is removed from the device, all of its files are. A deletion that fails is tried again at the next start or sign-in and never holds the sign-in. A call from an app still on screen for the person who left answers `unavailable` (`no-scope`), so a late write does not bring the folder back. A viewer without the constant deletes nothing.
- Web: `unavailable` with `why: 'no-file-system'`. The web build has no file system the viewer already uses for this, so there is no web backend.

## Host API 23

API 23 adds no module id: it adds a voice and ears for an app, `useSpeechOutput` and `useSpeechInput` (planning#1466). Speech needs a native release, so a viewer on API 23 can still lack it: **check that the export exists (`typeof kit.useSpeechOutput === 'function'`) and keep declaring the API you need today. Do not declare 23**; an older shell would refuse the whole app instead of hiding the exercise. When the export exists but the binary has no speech packages, every call answers `not-supported`; nothing throws.

```
useSpeechOutput(): {
  revision: number                                              // goes up when the app comes back to the screen: ask availability again
  availability(language): Promise<'available' | 'language-missing' | 'not-supported'>      // speaking needs no permission
  voices(language): Promise<{ id, name, language, quality: 'default' | 'enhanced' }[]>
  speak({ text, language, voiceId?, rate? }): Promise<'done' | 'stopped' | 'busy' | 'error'>
  stop(): void
}
useSpeechInput(): {
  revision: number
  availability(language): Promise<'available' | 'language-missing' | 'not-supported' | 'permission-denied' | 'permission-needed'>   // never asks for the microphone
  availabilityDetail?(language): Promise<{ status: <as availability>, reason?: 'not-ready' }>   // newer shells only: check that it is a function
  recognizeOnce({ language, maxAlternatives?, timeoutMs?, hints? }): Promise<
      { status: 'heard', transcript, alternatives: string[] }
    | { status: 'nothing-heard' | 'cancelled' | 'busy' | 'error' }
    | { status: 'language-missing' | 'not-supported' | 'permission-denied', reason?: 'not-ready' } >
  cancel(): void
  openPermissionSettings(): Promise<void>                       // the system page of this app; nothing in a browser
}
```

`language` is a BCP 47 tag (`de-DE`). `rate` 1 is the system's normal speed on both systems (about 0.7 is slow); a missing or broken value is 1 and the range is 0.25 to 2.

**Statuses**
- `available`: the language can be used now. `language-missing`: the system knows the language but its voice or model is not installed (Android; the app cannot download it and shows written steps). `not-supported`: no engine, no such language, a binary without the speech packages, or a browser (input).
- `permission-denied`: the microphone (or, on iOS, speech recognition) was refused; `openPermissionSettings()` opens the page where it is changed. `permission-needed` (input availability only): not asked yet. `availability` never asks; the first `recognizeOnce` does, and only after the language is known to be usable.
- `speak`: `done` it finished; `stopped` another `speak`, `stop()`, leaving the app screen, or `recognizeOnce` ended it (exactly one result per call); `busy` see below; `error` an empty or over-long text (4000 characters), an unknown `voiceId`, a failed engine, or an engine that never answered (a timer ends it).
- `recognizeOnce`: `nothing-heard` silence or the timeout with nothing said (`timeoutMs` default 10 s, at most 60 s; the last partial result is kept when the timer ends the run); `cancelled` `cancel()` or the app left the screen; `busy` below; `error` anything else the system reported.

**`reason: 'not-ready'`** (planning#1532, no new API number): the language is one the system recognises and this phone is not ready for it now. The person can change that in the system settings and try again, without restarting anything: the phone is read again on every `availability`, `availabilityDetail` and `recognizeOnce`, and `revision` goes up when the app comes back from the settings.
- It is a field BESIDE the status, never a status of its own, and the set of statuses has not changed. An app bundle written before it reads `status` and behaves exactly as it did; a status that bundle does not know would have fallen through its `switch`. That is why the host API number did not move: nothing an older app reads has changed, and an app that wants the reason needs no newer shell to load.
- Read it as `result.reason === 'not-ready'` on a `recognizeOnce` result, and from `availabilityDetail(language)` before the microphone is offered. `availabilityDetail` is missing on an older shell: check `typeof input.availabilityDetail === 'function'` and fall back to `availability`. A shell without it never sends `reason` either.
- iOS sends it with `not-supported`: dictation is switched off, the language's model is not on the phone, or the recognizer is not available. Android sends it with `language-missing`: the model is supported and not downloaded.
- Offer the way to the settings and a second try, and keep the way to skip: see the next list for why it is not a promise.

**What cannot be told apart**
- iOS has no "installed languages" answer: the system lists the languages it recognises at all and says, per language, whether a recognizer works on the device now. A listed language whose recognizer says no is answered `not-supported` with `reason: 'not-ready'`, and that covers both a model that is not on the phone yet (or dictation switched off) and a phone that will never recognise that language without the network. A language the system does not list is plain `not-supported`. iOS never answers `language-missing`. Output and Android input can tell a missing model from an unsupported language.
- On iOS a recognition that fails because assets are not installed, because Siri or dictation is disabled, or because the recognizer is unavailable arrives as one error word; all three are `not-ready` and which one it was is not known. The line in the log carries the system's sentence, which separates the unavailable recognizer from the other two and not those two from each other.
- `not-allowed` from the recognizer with the microphone granted is `not-supported` with `reason: 'not-ready'` on iOS (most likely on-device recognition unavailable for the language; the recognizer says the same word for a start that failed and for a request the system did not authorise) and `error` on Android.
- Voice `quality` is best effort; a premium voice is reported as `enhanced`. With no `voiceId`, `speak` takes the best voice of the exact region, else of the language: premium, enhanced, ordinary, then synthetic and novelty voices. A voice list can be empty while the engine starts; it is read once more before output says `not-supported`.
- Every `speak` leaves one line in the app log (scope `speech`, sent to the hub at `info`): the voice that spoke, why that one, the status and its reason, the text's length and never the text. The voices installed for a language are written when that list changes.
- Every `recognizeOnce` leaves one line too (`recognize …`), a start refused before the system was asked included: `status`, `reason`, `end` (how it ended: `final-result`, `engine-end`, `engine-error`, `timeout`, `cancel-called`, `frame-left`, `unmounted`, `frame-hidden`, `audio-held`, `audio-taken`, `recognizing`, `not-available`, `permission-refused`, `no-engine`, `setup-failed`, `start-threw`), `error` and `code` (the recognizer's own word and Android's number), `language` asked and `locale` handed to the system, `permission`, `microphone`, `speech`, `onDevice`, `listed`, `installed`, `serviceAvailable`, `ms`, `app` and the recognizer's sentence as `detail`. What was heard and the `hints` are never written. An input availability answer is written (`input-availability …`) when it differs from the last one written for that app and language, so an app that never offers the microphone still leaves the reason.
- Recognition is on the device only. Android below 13 (API 33) answers `not-supported`: there the system may use the network. `hints` bias recognition on iOS and are ignored on Android; a hint never forces a match.

**`busy`**: a live view or grid with sound, an intercom call, a call, the walkie, or a video with sound owns the audio. Speech never takes it, and a claim that appears while speaking or listening stops it at once (`busy`) and leaves the audio session to the new owner. A ringing, unanswered call has no signal yet. `recognizeOnce` stops the app's own speech first; `speak` while a recognition runs is `busy`.

**Other apps' music**: keeps playing under speech. Recognition does interrupt it on both systems; afterwards iOS gets its session back (others are notified) and music resumes. With the silent switch on, speech is still heard on iOS.

**Lifetime**: both hooks stop what they started when the app's frame is no longer the visible app, when the application goes to the background, and on unmount. `stop()` and `cancel()` act only on what the same hook instance started: another hook's speech or recognition keeps going. A function kept from an earlier render follows the frame's state at the moment it is called: it makes no sound for a hidden frame and works again when the frame is back. Web: output uses the browser's voice (and `busy` still applies); input is always `not-supported`.

## Host API 24

API 24 adds no module id: it adds what a Calendar and an Intercom app need to run as bundles with the screens they replace unchanged (planning#1475). Every name below is additive; **check the export exists (`typeof kit.useKitWalkie === 'function'`) and keep declaring the API you need today.**

**Presentational pieces, as the viewer draws them**
```
TimeGrid(props: TimeGridProps)   TIME_GRID_GUTTER = 48   TIME_GRID_HOUR_HEIGHT = 40       // types TimeGridColumn, TimeGridBlock, TimeGridStripItem
SwatchGrid<T extends string>(props: { swatches: Swatch<T>[], selected, onSelect, testID? })
TextField(props: TextFieldProps)   SegmentedControl<T>(props)   ActionSheet(props: { visible, title, actions, onClose, testID? })
ErrorState(props: { title, body?, onRetry?, retryTestID?, fill?, testID? })
FilterChip(props: { label, value?, count?, menu?, active, onPress, icon?: string, anchorRef?, disabled?, raised?, role?, ... })   // icon is a catalog icon NAME
SheetIconButton(props: { icon: string, label, onPress, tone?, disabled?, testID? })   SHEET_ICON_BUTTON_SIZE = 32          // icon is a catalog icon NAME
```
`EmptyState` also takes `fill?: boolean` (centre in the parent, default, or sit inline), `testID?` and `action.testID?`. Unknown icon names draw the neutral Layers glyph, like `Row`.

**Tokens and formatting**: `SCREEN_GUTTER`, `CONTROL` (`sm 28`, `md 34`, `lg 44`), `ICON` (`sm 14`, `md 16`, `lg 18`), `TABULAR` (tabular numerals), `withAlpha(color, alpha)`; `useDateLocale()` (the BCP 47 tag the app speaks, with the device's region when it speaks the same language) and `weekdayInitials(locale)` (seven initials, Monday first). `useKitWideDetailLayout()`: whether the window is tablet-proportioned, so a detail may sit beside its list.

**Between two native sheets**: `remainingDismissMs(closedAtMs | null, nowMs)`, `waitMs(ms)` and `MODAL_DISMISS_SETTLE_MS` (450): a sheet that opens while the previous one is still animating out is presented onto a controller that is being dismissed and the dismissal is lost. Wait out `remainingDismissMs` before presenting the next one.

**Reads**: `useCapQuery(cap, method, input, { retry })` takes `retry?: boolean | number` (`false` shows a failed read at once). `useT()`'s function takes `vars`.

**`useKitFeature(feature: string): 'pending' | 'granted' | 'denied' | 'unavailable'`**: whether the signed-in user holds a feature (`calendars.edit`, ...; an admin holds all). `pending`: the hub has not answered who this session is. `unavailable`: that read failed, is waiting for the network, or the hub is disconnected (past the short reconnect grace the viewer already applies), and nothing is cached; it goes back to `pending` while the viewer reconnects and to `granted` / `denied` with the answer. An answer already read stays as it was through a disconnect. Neither is `denied`: claim a refusal only from `denied`. The hub's list decides. Viewers before 0.1.239 answer `denied` for every id they were not built with, administrators included, so a feature newer than that needs 0.1.239.

**`useKitHubStorage(namespace): KitStorage`**: like `useKitStorage`, but keyed by the hub only, so one copy is shared by every person who opens the app on this device. `ready` is false until a hub is known. Switching hub gives the app another store (the previous hub's entries are never read or written). Reads, writes and removes of one key run one after another, so a write or remove that lands during the first read wins. The namespace `calendar`, key `prefs` ADOPTS the hub's copy the built-in Calendar kept before it became an app: the first read, when the new key is empty, copies that value into the new key and records that it did; after that the old key is never consulted, so `removeItem` stays removed (even if the app is killed right after). The old key is copied, not moved or deleted, because the built-in Calendar still reads and writes it: from the adoption on the two copies diverge.

**`useKitOpenHostScreen(): (screen: string) => boolean`**: opens a screen the viewer owns, by name. Known: `personal-device-setup`. Returns `false` and does nothing for any other name, and when the app is not the one on screen. The app steps aside while the screen is up and is back, still mounted, when the person leaves it.

**`useKitWalkie(): KitWalkie`**: the walkie-talkie. The native engine and the audio claim stay in the host; an app gets rows, a state and verbs.
```
KitWalkie {
  support: { status: 'checking' } | { status: 'supported' } | { status: 'unsupported', why: 'web' | 'no-native-module' | 'switched-off' }
  registration: 'pending' | 'unknown' | 'registered' | 'missing'          // missing: this phone is not a personal device on the hub
  targets: { status: 'pending' } | { status: 'unanswered' } | { status: 'answered', groups: KitWalkieTarget[], devices: KitWalkieTarget[] }
  doNotDisturb: boolean   canBeCalled: boolean
  talk: { phase: 'idle' } | { phase: 'starting' | 'talking' | 'refused', target: KitWalkieTarget }
  press(key: string): void    release(): void    dismissRefusal(): void    setDoNotDisturb(enabled: boolean): void    refresh(): void
}
KitWalkieTarget { key, kind: 'group' | 'device', name, ownerName: string | null, state: 'ready' | 'dnd' | 'unreachable', talkable: boolean }
```
`unanswered` is a hub that did not answer, never "nobody to call". `press` takes a target's `key` and does nothing for a key outside the answered list or a target that is not `talkable`; `release` must follow every `press` (a finger lifted, the app leaving the screen: the hook gives the floor back when it unmounts or the application leaves the foreground). While the hook holds the floor the app's audio is claimed, so a live view and speech yield to it. The floor and the claim are given back when the finger lifts (`release`), on unmount, when the application leaves the foreground, when the app's frame is hidden while still mounted (`useKitFrameActive` false: a kept frame, another app in front), and when the active hub changes. The rows always belong to the current hub: in the render the hub changes `targets` is `pending` again and no old row can be pressed, and an answer that was still on its way for the old hub is dropped, never shown for the new one. `press` does nothing while the app's frame is hidden, so a kept frame cannot start talking. A microphone is never left open behind another app.

## Host API 25

API 25 adds no module id: it adds what the Calendar app needs to draw exactly as the screen it replaces did (planning#1475). Every name is additive; **check the export exists (`typeof kit.useKitCatalog === 'function'`).**

**`useKitCatalog(catalogs: KitCatalogs): KitCatalogText`**: the app's own texts.
```
KitCatalog = Readonly<Record<string, string>>                       // flat: key -> text, `{{name}}` slots, `key_one` / `key_other` plural forms
KitCatalogs = { en: KitCatalog } & Record<string, KitCatalog>      // by language code; `en` is required, it is the fallback
KitCatalogText = (key: string, vars?: Record<string, string | number>) => string
```
Hand it the same object every render (a module constant). The text comes from the language the viewer speaks (`it-IT` reads `it`), follows a language change at runtime, falls back to `en` for a key the language lacks, and answers the key itself when nobody has it. A `count` in `vars` picks `key_one` / `key_other` as the language's plural rules say. Keys are looked up whole (`keySeparator` is off: `calendar.title` is one key, not a path). Each catalogues object has a private instance (built on first use and kept while the object lives); a non-constant object, such as one built in the render, builds a new instance and returns a new `t` every render, so pass a module constant. `vars` fill slots only: a var named `lng`, `ns` or `defaultValue` does not change the lookup, and an empty language reads `en`. Two apps, or an app and the viewer, never see each other's keys. `useT` is unchanged and still reads the viewer's catalog.

**Launch params**: `useKitLaunchParams()` hands the app a **new object** for every navigation that opens it (a link, a widget tap, a drawer tap), even when the params equal the last ones; a re-render of the same navigation, or the frame being hidden and shown, keeps the same object. This applies to every bundle, whatever `hostApi` it declares: an effect that depends on the params runs again at each open, equal params included. Compare by identity to apply a landing target once per launch (`useRef` of the last object handled). No params is always the same frozen empty object. The host counts navigations in the app store (`launchSeq`).

**`KIT_THEME: Record<'dark' | 'light', ColorTokens>`**: the colours of both themes, whichever is active. Measure against `KIT_THEME.dark` to pick an automatic colour that does not change with the theme (what the built-in Calendar does).

**`useKitFeatureRetry(): () => void`**: asks the hub again after `useKitFeature` said `unavailable` (the `auth.me` read). It changes nothing while the read is in flight.

## Host API 26

API 26 adds no module id: `AppSections` takes five sections where it took four (planning#1518). The one new name is additive; **check the export exists (`(kit.KIT_MAX_APP_SECTIONS ?? 4) >= 5`).**

**`KIT_MAX_APP_SECTIONS: number`** (5, and 6 from host API 32): how many sections of its own an app may hand to `AppSections`. A host before API 26 has no such export and keeps the first four: a fifth section throws there in development and is logged and dropped in production. An app that cannot do without its fifth section declares `hostApi: 26`; an app that also runs on an older host reads the constant and hands over at most that many.

**Five sections and Settings** (hosts at API 26 to 31; from 32 on this is the case of SIX sections, see that section): the bar never holds more than five entries. One to four sections behave as before, with the Settings entry appended after two to four. With five sections there is no Settings entry: when the user has something in Settings, `useAppSectionsSettingsAction()` returns the toolbar action, as it does for a one-section app, and `null` otherwise. Put it in the `ScreenToolbar` of each section. Settings then opens as a pushed screen: the bar is hidden while it is open, and Back (the host's and the toolbar's) returns to the section it was opened from. `onChange` is called with `settings` when it opens and with that section's id when it closes, by Back or because Settings stopped having content for the user while open (it does not reopen by itself afterwards). An open Settings is not kept between mounts for such an app: a remount shows the section it was opened from, with the bar, and `onChange` is NOT called for it, as for any mount; an app that mirrors the active section resets its copy when it mounts. An app left with no section at all shows Settings without a Back.

## Host API 27

API 27 adds no module id: it adds the kit export `useKitAi`, the shell's assistant (planning#1520). It is additive: **check the export exists (`typeof kit.useKitAi === 'function'`)** and offer nothing when it does not. An app that cannot do without it declares `hostApi: 27`.

```
useKitAi(): KitAi<KitAiSchema>

KitAi = {
  availability(requirement: AiRequirement): AiAvailability   // a read: asks nothing, downloads nothing, sends no text
  revision: number                                           // rises when an answer of availability may have changed
  requestConsent(requirement: AiRequirement): Promise<'granted' | 'declined'>   // only from a tap
  generate(input: AiGenerateInput): AiRun<{ text: string; truncated: boolean }>
  structured(input: AiStructuredInput<KitAiSchema>): AiRun<{ value: unknown }>   // the app still parses the value
  stream(input: AiStreamInput): AiRun<{ text: string; truncated: boolean }>      // onText gets the whole text so far
  translate(input: AiTranslateInput): AiRun<{ texts: readonly string[]; engine: 'translator' | 'model' }>   // all or nothing
  chat(input: AiChatInput): AiRun<{ text: string; truncated: boolean; droppedTurns: number }>   // one answer to a whole conversation
  openSettings(): void
}
AiRun<T> = { result: Promise<({ status: 'done'; reach: AiReach } & T) | AiFailure>; cancel(): void }
AiRequirement = { task: 'generate'; languages: string[]; reach?: 'any' | 'device-only' } | { task: 'translate'; from: string; to: string; reach?: 'any' | 'device-only' } | { task: 'chat'; languages: string[]; images?: boolean; reach?: 'any' | 'device-only' }
AiChatInput = { instructions?: string; turns: AiChatTurn[]; languages: string[]; maxOutputChars?: number; reach?: 'any' | 'device-only'; onProgress(progress: { phase: 'thinking' | 'writing'; text: string }): void }
AiChatTurn = { role: 'person' | 'assistant'; text: string; images?: string[] }   // images: kit image ids, on the person's turns only
AiAvailability = { state: 'available'; reach; limits; capabilities } | { state: 'consent-needed'; reach } | { state: 'preparing'; reach } | { state: 'unavailable'; reason } | { state: 'unknown' }
AiFailure = { status: 'cancelled' | 'busy' | 'error' | 'invalid-output' } | { status: 'refused'; by } | { status: 'too-long'; limits } | { status: 'limit-reached'; retryAfterMs; reason?; retryAt?; limit? } | { status: 'consent-needed'; reach; for? } | { status: 'unavailable'; reason }
KitAiSchema = { type: 'object'; properties: Record<string, AiSchemaNode> }   // a closed subset, described below
```
The full types are exported from the kit (`AiGenerateInput`, `AiLimits`, `AiUnavailableReason`, ...).

**The schema of `structured`** is the closed subset every engine can honour, the `AiSchema` of `@dominevo/types`. It is NOT free JSON Schema. The root is `{ type: 'object', properties }`; a property is a leaf, `{ type: 'array', items: <leaf or object of leaves>, maxItems? }`, or one more `{ type: 'object', properties }` of leaves. The leaves are `{ type: 'string', maxLength? }`, `{ type: 'enum', values: string[] }`, `{ type: 'integer' | 'number', minimum, maximum }` (both bounds are required) and `{ type: 'boolean' }`. An object declares 1 to 24 properties, named like identifiers. Every property is required, and an unknown keyword (`required`, `enum` on a string, `pattern`, ...) makes the run end with `error` before anything is sent. The shell checks the answer against the schema on every engine (`invalid-output` when it does not fit); the app still parses the value. An `enum` may name a value twice; the values are a set, and the device's model is handed each once. A string's `maxLength` counts UTF-16 units, as `String.length` does: the device's model counts characters, so its answer is cut to the bound (never through a character) before it is checked.

`KitAiSchema` was narrowed to this subset **within host API 27**, without a new version: 27 first declared it as an open JSON object, and no engine existed yet to honour any schema, so no app could have had a structured answer from the wider type. An app written against the first declaration whose schema is free JSON Schema gets `error` from `structured` wherever an engine serves it.

**Every outcome is a value.** Nothing here throws and no promise rejects. An app never names an engine or a model: it reads `reach`, where the text goes (`device`, `hub-local`, `hub-cloud`), and may narrow it with `reach: 'device-only'`.

**One assistant for the whole shell.** Every app shares the same engines, the same consent and the person's one choice of where the assistant works. The device has one model: while another app's run holds it, a run answers `busy`. Calling the hook is what loads the engines; reading `availability` before they answered is `unknown`, which is a skeleton and then a retry, never "not available".

**Availability.** Call it in render and read it again when `revision` rises (the object the hook returns changes with it). `unavailable` carries the reason, each with a different next step for the person: `not-supported` (no engine serves this here: the web, Android, an iOS build or system without the models, and a hub without the capability), `device-not-eligible`, `system-setting-off`, `language-not-supported`, `language-missing`, `hub-not-configured`, `hub-not-permitted`, `hub-session-renewing` (only the result of a `chat`, never of `availability`), `hub-unreachable`, `images-not-supported`, `model-not-available` (only for a chat that names who answers, host API 36), `excluded-by-choice`, `switched-off`. The engines are the system engines of iOS and the hub (its `ai-assist` capability). The hub serves when it is connected, has a model for people and the person holds the feature; otherwise its reason is `hub-unreachable`, `hub-not-configured` (also while an administrator has not allowed an online service) or `hub-not-permitted`, and a hub without the capability is `not-supported`. A hub that does not answer is `unknown` for a bounded time and then `hub-unreachable`. The hub is asked what it offers only while the person's choice lets a run go there: with the assistant switched off, or "only this device", it is not called at all. A run that is on the hub when the person makes that choice ends with `cancelled` at once, and the hub is told to stop it: that cancel is the only call after the choice. The hub answers a text run in one piece: `stream` calls `onText` once, with the whole text. A run the connection dropped ends with `unavailable: hub-unreachable`; it is never sent again, and the hub is told to stop it, once, when the connection is back, for the same person only. An answer the shell could not read is `error`, not `hub-unreachable`.

**What the hub is not sent.** The hub has fixed bounds on a run's input, and the shell answers a breach of them itself, with no call: `instructions` over 20 000 characters, a `prompt` or one text over 200 000, a `context` over 20 000 or more than 200 `texts` is `too-long`, and its `limits` carry the bound that was passed (`maxInputChars`, or `maxBatch` for the count) in place of the policy's figure; a language tag the hub cannot read (it takes `en`, `pt-BR`, `zh-Hant-TW`: letters, then `-` parts of 2 to 8 letters or digits, 35 characters at most) is `unavailable: language-not-supported`. An empty string in `texts` is not an error: it is not sent, and comes back as an empty string at the same place; `texts` that are all empty are `done` without a call. While the shell's Assistant page is not offered (see `openSettings` below) no engine is assembled and no hub is called: every requirement is `not-supported`.

**A chat.** `chat` answers the last turn of `turns`, which is the person's; the whole conversation is sent on every run, and the app keeps it. It was added to the hook after its first release: check `typeof ai.chat === 'function'` on what the hook returned. `onProgress` gets `thinking` once, then `writing` with the whole text so far, and nothing after the end; the last text is the answer. After `cancel()` the result is `cancelled` and the text already shown is the app's to keep.

- **What does not fit is left out**, oldest first, always a turn of the person together with the answers it got, and never the last turn. `droppedTurns` says how many turns the engine did not get. A last turn that does not fit alone is `too-long`.
- **Photos count for the whole conversation.** A photo in an old turn is sent again, so the requirement needs `images: true` while ANY turn has one. An engine that cannot look at photos (`capabilities.images` is `null`) is passed over; when no other may answer, nothing is sent, not even the text. The reason is then `images-not-supported` only when an engine would answer the chat without the photo; when none would (the device's assistant is switched off, say), it is the reason that holds without the photo too. The device's model cannot look at photos yet.
- **A slow answer is not cut while it is being written.** A chat ends as `error` when no new piece of the answer comes for three minutes, or after ten minutes in all. The other verbs have three minutes in all.
- **`reach` of the result is where the text really went.** It can differ from the one `availability` said: a conversation that lost its photos because it was too long goes where a chat without photos goes.
- **The hub answers a chat in pieces**, when it offers one: a hub that says nothing of chat serves none, and a chat there is `not-supported`, with no call. What it offers a chat is apart from its other runs (another model, another `reach`, other limits), so ask `availability({ task: 'chat', languages })`, with `images: true` when a turn has a photo, and never the `generate` requirement. The answer of a connection that broke is `unavailable: hub-unreachable`; it is not sent again by itself, and the text shown so far is the app's to keep. `cancel()` closes the request, which stops the hub's model. A sign-in to the hub that ran out, as after a long sleep, is `unavailable: hub-session-renewing`: the shell renews it, sends nothing again, and the person can ask again in a moment. The shell has no photos to send yet, so a chat with a photo is `images-not-supported` on the hub too.

**Consent.** A text that stays on the device asks nothing. A text that goes to the hub needs the person's agreement, once per person and reach (a chat is asked about apart, by who may answer it, and each photo that goes online by itself, so a yes to text never covers a photo: see "Host API 36"): `availability` says `consent-needed`, and the app calls `requestConsent` **only from a tap**. The shell shows its own sheet, one at a time, with everybody who may answer a chat; a second request while one is open joins it. Dismissing the sheet in any way is `declined`, and so is a request from an app that is hidden. A run that needs a consent the person has not given ends with `consent-needed` and does not open the sheet. One case is different, a chat the hub stops in the middle (host API 36).

**Runs end with their frame.** A run is `cancelled` when the app is hidden, the shell goes to the background, the component that called the hook unmounts, or the signed-in person or the hub changes. A hidden app starts nothing: its run answers `cancelled` at once. `cancel()` after the end does nothing. A device run that fails or is refused ends with that status; it is never sent to the hub instead.

**`openSettings()`** opens the shell's Assistant page, where the person switches the assistant on or off and picks where it works. A call from an app that is not the one on screen opens nothing. The page is offered on every platform from app 0.1.234 on. Before that release the call opened nothing (it wrote a diagnostic line and returned) and every app was told `not-supported`, so do not build a flow that depends on the page opening; show the notice for the reason as well.

**Logs.** The shell writes one line per run with the verb, the engine, the outcome, the duration and the lengths; for a chat also how many turns, dropped turns and photos. It never writes a prompt, an instruction, an answer or a translated text, and an app must not log them either.

## Host API 28

API 28 adds no module id: it adds the kit exports `useKitKeepKeys` and `KIT_KEEPABLE_KEYS`, for a surface that needs key combinations the desktop window's menu takes (planning#1522). A terminal needs Ctrl+R and Ctrl+W, which reload and close the window on Windows and Linux. Both names are additive: **check the export exists (`typeof kit.useKitKeepKeys === 'function'`)** and do nothing when it does not. An app that also runs on an older host does not need to declare `hostApi: 28`.

```
useKitKeepKeys(keys: readonly KitKeepableKey[], active: boolean): KitKeptKeys

KitKeptKeys = { supported: boolean; held: readonly KitKeepableKey[] }
KitKeepableKey = 'ctrl+a' | 'ctrl+c' | 'ctrl+m' | 'ctrl+r' | 'ctrl+v' | 'ctrl+w' | 'ctrl+x' | 'ctrl+y' | 'ctrl+z'
KIT_KEEPABLE_KEYS: readonly KitKeepableKey[]   // the same list, as a value
```

**What it does.** While `active` is true the shell keeps its menu off exactly these key presses, and each one reaches the page as an ordinary key event (inside a frame, the frame's document gets it). The hook swallows nothing and adds no key handler. `keys` may be a new array every render; a value outside the list is ignored.

**`active` is the surface's own focus.** Pass `true` only while the surface has the keyboard. A terminal drawn in a frame reports the `focus` and `blur` of its own window to the app, and the app passes that. The keys are held only while all of this is true: the caller is mounted, `active` is true, the app's frame is the one on screen and the application is in the foreground (`useKitFrameActive`). They are given back when `active` goes false, on unmount, when the app's frame is hidden while still mounted (a kept frame, another app in front), when the application leaves the foreground, and when the bundle crashes (its tree is unmounted). An app that is not on screen cannot hold a key: a hidden frame declares nothing, whatever it passes.

**Several callers.** The shell holds one list for the page. The kit declares the union of every live caller, and a caller that stops takes only its own keys with it: two terminals, or two apps, do not release each other.

**The answer.** `supported` is true in a desktop shell that can keep keys (bridge API 4) and false on a phone, in a plain browser and in an older desktop shell, where the hook is a no-op that calls nothing. `held` is the caller's keys the shell said it holds: empty until the shell answers, while not held, and when the shell refuses. On macOS the shell accepts none, so `supported` is true and `held` stays empty: the menu takes Cmd shortcuts there, never Ctrl plus a letter, so the keys reach the terminal anyway. `supported: false` is not a failure to show the person: in a plain browser the browser keeps its own shortcuts, and nothing the page does changes that.

**The shell lets go by itself** when the window loses the keyboard, navigates, reloads or crashes. The kit declares again when the top window gets the keyboard back. When the keyboard returns straight into a frame, the top window is not told: the frame's own `focus` report, passed as `active`, is what declares again, which is one more reason to drive `active` from the surface. Until then `held` can still list keys the shell has already let go: it is the last answer, not a live reading.

**What always stays with the shell.** Only Ctrl plus one letter, with no other modifier, can be held, and Ctrl+Q (quit) is not offered by the kit at all. Alt+F4, Ctrl+Shift+R, F11, every Cmd shortcut on macOS, the window's close button and a menu item chosen by mouse always work, whatever an app holds. Key handling inside the page is untouched, because a held key is delivered, never swallowed.

**Where it does not reach.** A web app the shell shows in a framed view has no bridge, so it cannot hold keys; this hook is for a bundle that runs in the shell's own page.

## Host API 29

API 29 adds no module id: it adds the kit exports `AppRulesPage`, `RuleForm`, `useAppRules`, `useRuleTargetsText` and `changeOutcome`, for the notification rules an app declares on the hub (its `app-rules` capability, planning#1504). They are drawn inside the app that uses them and compose existing kit parts: this version does not touch the shell. **Check the export exists (`typeof kit.AppRulesPage === 'function'`)**; an app that also runs on an older host keeps its declared `hostApi` and hides what needs them. An app that is only this page declares `hostApi: 29`.

```
AppRulesPage({ addonId?: string; title?: string })
RuleForm({ visible, kind, rule, targetOptions, onSave, onDelete?, onTest?, onClose, words?, fieldHints? })
useAppRules({ addonId?: string; scope: 'mine' | 'all'; ownerUserId?: string }): AppRules
useRuleTargetsText(): (targets, options, isMine: boolean) => TargetsText
changeOutcome(raw: unknown): RuleOutcome   // for an app that calls `appRules` itself
```

**`AppRulesPage`** is the body of a screen, without a header. `addonId` narrows it to one app and `title` is that app's name, used when the app does not answer. A person sees their own rules and the house rules the hub lets them read; an administrator has "For me" and "For everyone" when the apps offer both.

**`useAppRules`** answers `state`: `pending` (not answered yet), `failed` (it did not answer, or cannot now), `absent` (this hub has no rules of apps) or `ready`. An empty list is only ever `ready`. Each of the `sources` has its own status: `ok`, `partial` (some entries were left out; `skipped` says how many, `null` when unknown) or `unavailable` (that app did not answer, so its rules are missing, not absent). `targetOptions: null` means the destinations could not be read. `save`, `setEnabled`, `remove` and `test` never throw: each answers one `RuleOutcome` (`saved`, `done`, `invalid`, `conflict`, `not-found`, `refused`, `no-answer`). Only `saved` and `done` mean the change was made; `no-answer` is never sent again by itself. `save` takes only the settings that changed, `test` takes all of them.

**`RuleForm`** draws the form a kind declares over a draft of its own. `onSave` gets the changed settings only, `onTest` gets every setting. A field this app cannot draw is named and keeps its value. `words` replaces the general titles ("Edit digest"). `fieldHints`, by field key, says what the form's schema cannot: `emptyText` is what nothing chosen means ("All"), and `restsWhile` names the field that decides while it holds something.

**Whose rules.** Nothing is asked until the hub said who is asking: until then `state` is `pending`, or `failed` when that read failed, and `retry` asks it again. For an administrator, scope `'all'` answers everybody's rules, while the destinations offered are the administrator's own. A caller that uses scope `'all'` with `RuleForm` must pass `ownerUserId` (the owner of the rule that is open), or the form offers the wrong person's destinations.

**Destinations.** What an empty choice means is the hub's answer, in the rule's `targets`; the list and the form say the same. `ids` with none: nothing is sent. `own-devices` (an older hub): the phones and tablets of the rule's owner. For a new rule, with no destination chosen nothing is sent. `useRuleTargetsText` says so and sets `sendsNothing`: draw that as a warning on a rule that is on. A chosen destination that is gone stays chosen and is listed in `goneIds`; what makes one gone is under Host API 30. `not-shown` means that this person is not told where the rule sends; it is never sent back.

## Host API 30

API 30 adds no module id and no new value export: it adds what the hub knows of the destinations a rule already names (planning#1504). The type `AppRuleKnownTarget` is new, `SourceRule` and `AppRule` may carry `knownTargets`, a target option may carry `enabled`, and the function `useRuleTargetsText` returns takes one more, optional parameter.

```
AppRuleKnownTarget = { id: string; label: string; enabled: boolean }
useRuleTargetsText(): (targets, options, isMine: boolean, knownTargets?: readonly AppRuleKnownTarget[]) => TargetsText
```

**What the hub knows.** `knownTargets` is about every id of the rule's `targets`. Present: an id that is missing there is gone, whatever the options say (they are another read and may be older), and one with `enabled: false` receives nothing. Absent (an older hub, or a destination that could not be read or may not be shown): nothing is known, so nothing is claimed. `targetOptions` may be incomplete: an id that is missing only there is not gone. When it is `null`, the names come from `knownTargets`. An option without `enabled` is neither on nor off.

**The words.** An app that draws its own list passes the rule's `knownTargets`. A destination that is off says so beside its name. `goneIds` holds only the ones the hub says are gone; one without a name is counted as one with an unknown name. `sendsNothing` is also set when `knownTargets` is present and every chosen destination is gone or off. Without the parameter nothing is called gone. `AppRulesPage` and `RuleForm` do all this by themselves, from the rule they are given.

An older host ignores the parameter, and calls every id gone that `options` lacks. An app that relies on the new words declares `hostApi: 30`; one that also runs on an older host passes the parameter anyway.

## Host API 31

API 31 adds no module id. It adds what an app needs to show, share and act on a file that is not the hub's own (planning#1577): one new part, `KitPdfView`, and additions to parts that exist. Every addition is optional: an app that asks for none keeps what it has.

```
LogView(props: LogViewProps | LogViewPlainProps)
LogViewPlainProps = { mode: 'plain'; lines: PlainLogLine[]; followable?; initialFollow?; openAtEnd?; onFollowChange?(following); partLabel?;
                      hasEarlier?; loadingEarlier?; onLoadEarlier?(); note?: { icon: 'info' | 'lock'; text }; empty?; testID? }
plainLogLines(text)   appendLogText(lines, text)   prependLogText(lines, text)      // PlainLogLine[], PlainLogLine = { id: number; text: string }
MediaViewer(props):   + imageCache?: 'memory' | 'memory-disk'; fitStage?: boolean; zoomImage?: boolean
useKitShareMedia():   + canShare(file?: { fileName?; mimeType? }): boolean
                      + shareTemporary(request, options?: { onProgress?({ receivedBytes, totalBytes }); signal?: AbortSignal }): Promise<KitShareTemporaryResult>
KitShareTemporaryResult = 'shared' | 'cancelled' | 'unavailable' | 'needs-tap' | 'failed'
ScreenToolbar(props): + maxBarActions?: number
SearchField(props):   + onSubmit?()                                       // Enter; the field keeps the focus
KitPdfView(props)                                                         // a PDF; its props are below
```

**A text file or a raw log.** `LogView` with `mode: 'plain'` draws the text as it is, without levels, and brings its own search (every result marked, a count, previous and next), its follow switch and its line about the loaded part. It has no margin of its own. Build `lines` with the three functions, never by hand: they join a line that a read cut in two, and their ids hold the reader's place when text arrives on either side.
- Follow: the end stays in view as text is added. A scroll up or a search stops it, reaching the end resumes it. `onFollowChange` says so: read the file again only while it is on. `followable: false` for a file that does not grow.
- `openAtEnd` opens the text at its last line without following it, for the last part of a large file. Without it only a view that follows on mount opens there; a view that follows goes to the end whatever it says.
- Earlier lines: with `hasEarlier`, `onLoadEarlier` is called by the link and when the person scrolls up to the first line, once at a time. Set `loadingEarlier` while it runs.
- The search covers the loaded lines, and says so when `partLabel` or `hasEarlier` is set. It stops at 50000 results.

**An image that is not to be kept.** `imageCache: 'memory'` writes no copy of the image on the device; the default also keeps one on disk. In a browser the server's `Cache-Control` decides, so send `no-store`. `fitStage` caps the stage so that the details stay in the window. `zoomImage` adds pinch, double tap and wheel to an image.

**A share that leaves nothing behind.** `shareTemporary` deletes its copy when the panel closes, also after a cancel or a failure, and the next start of the app deletes what a killed app left. On Android the answer comes when the person is back in this app, which can be before the other app has read the file: there the copy is deleted about a minute after the answer, and an app that reads it later than that does not find it. If this app is in the background or closed when the minute ends, the copy is deleted when it comes back or at its next start. It never throws, and never downloads in a browser: `unavailable` instead. `needs-tap` is the browser saying that the tap is too long ago (a large file took its time): offer a button that shares again. The same request (same address, name and type) made within two minutes shares the bytes that already came, without a second download; then they are dropped. A long name is shortened before its extension. Hide the action when `canShare` is false. `share` is what it was, and keeps its copy until the next share.

**The bar of a pushed screen.** `maxBarActions` keeps at most that many actions in the bar (0 to 2, a larger number is 2) and puts the rest behind the three dots. An action with `overflow: true` is always behind them, so mark only those that never belong in the bar.

`ActionSheet`, and the sheet a `DataList` row opens on a phone, scroll the rows that do not fit; the title and Cancel stay. `ActionSheet` then ends half-way through a row, so that it is plain there are more. Nothing to pass.

An older host ignores the new props: its `LogView` cannot draw a plain line, so test `'plainLogLines' in kit` first, `'KitPdfView' in kit` before a PDF, and `'shareTemporary' in useKitShareMedia()` before a share. An app that relies on them declares `hostApi: 31`.

### A PDF on the screen

`KitPdfView` shows a PDF the same way on iOS, Android and the web: a page counter and two zoom buttons over a column of pages.

```
KitPdfView({
  source: { url: string } | { bytes: Uint8Array },
  maxBytes?: number,                                  // at most, and by default, 25 MB
  webLinks?: boolean,                                 // default false
  onRetry?: () => void,
  failureActions?: readonly { label: string; onPress: () => void }[],   // two are drawn, one beside "Retry"
  failureText?: (failure: KitPdfFailure) => string | undefined,
  testID?: string,
})
```

It fills its parent, which needs a height. It draws no title and no close button: those belong to the screen.

**The source.** `url` is an absolute address or a path on the connected hub; the kit adds the hub's credential where the address may have it. A redirect is refused. A one-time address works once, so pass `onRetry` and give a new `source` there; without it "Retry" reads the same address again. Hold `bytes` in state or a memo: a new array is a new file.

**When it does not open.** `failure.why` is `damaged`, `password`, `tooLarge` (with `size`, `null` when unknown, and `limit`), `tooManyPages` (over 10 000), `unreachable` (with the hub's `status` and `reason`, each `null` when unknown) or `failed` (also when the page itself did not start within 20 seconds). A download that receives nothing for 30 seconds is `unreachable`. Neither limit counts the time the app is in the background: it starts again when the app comes back. The kit has words for all of them; `failureText` replaces the explaining line, for a refusal of your own server. `failureActions` are the other ways to the file, such as Download.

**The file is untrusted.** It is drawn by a page bundled with the app that may make no request and has no storage and no access to the app's data. Scripts and forms in the file never run. A content policy does not stop a page from moving itself to another address; that would take a flaw in the PDF code. The phone app refuses such a move, and wherever the page is found at another address the view closes it and shows `failed`; on the web, and on Android when the app answers late, this happens after the request has left. Links do nothing, unless `webLinks` is set: then a tap on an http or https link shows the address (the site in full, a long rest cut) and opens it outside the app after the person agrees.

**Nothing is kept.** The file stays in memory and is dropped when the view closes. The server that gives the address must answer `Cache-Control: no-store`, or the system may keep a copy of its own.

**Limits.** Only the pages on the screen and one on each side are drawn, twelve at most, and the others are released. A file in Chinese, Japanese or Korean that does not carry its own character maps may show pages without that text.

**Rebuilding the page.** `assets/pdf/pdf-page.html` is built from `embed/pdf/` and `shared/pdf/` by `npm run build:pdf-page` and committed. A spec fails when the sources changed and the page was not rebuilt.

## Host API 32

API 32 adds no module id: the bar of `AppSections` holds six entries, Settings included, where it held five (planning#1518). The one new name is additive; **check the export exists (`typeof kit.useAppSectionsSettingsPlacement === 'function'`).**

**Where Settings is.** With two to five sections, Settings is an entry at the end of the bar when the user has something in it. With six sections the bar is full, and Settings is the toolbar action, exactly as with five sections on an older host. An app that hands over five sections and `settings` gets the entry by itself on this host, whatever `hostApi` it declares: `useAppSectionsSettingsAction()` then answers `null`. As an entry, Settings is a section like the others: the bar stays, its toolbar has the title and no Back, and it is remembered like them.

**`useAppSectionsSettingsPlacement(): 'entry' | 'action' | 'none'`** says which case the app is in, so it never counts sections. Call it inside `AppSections`, as the action hook.

- `entry`: Settings is in the bar. Draw no Settings button of your own.
- `action`: put what `useAppSectionsSettingsAction()` returns in the `ScreenToolbar` of each section.
- `none`: this user has nothing in Settings (or the call is outside `AppSections`). Draw no button.

`null` from `useAppSectionsSettingsAction()` therefore always means "draw no button", in every host version, for an app that handed `settings` to `AppSections`. Do not fall back to a button of your own on `null`: on this host it is a second way to a page already in the bar. An app that keeps a Settings page outside the kit does not hand `settings` over, and draws its button itself.

**`KIT_MAX_APP_SECTIONS`** is 6.

**Six entries in the width of a phone.** A bar of six has less side margin and inner padding, at the same height; a bar of five or fewer is drawn as before. The slots are equal while every label fits its share. A label that needs more takes the width from entries that have some to spare, and no entry is narrower than 44 pt on a phone. All labels have one size: they follow the system's text size while the row has room, then stop growing. When they do not fit even at the usual 10 pt they shrink together, to 9 pt at the least; past that a label ends in an ellipsis. So keep a label to one word: six labels fit a 320 pt phone at the usual size while the longest two add up to 100 pt and the others are within 32 pt each.

## Host API 33

API 33 adds no module id. It adds what a list needs to be searched with mistakes, chosen from and swiped (planning#1602, planning#1600). Every addition is a new name or an optional prop; **check the export exists (`typeof kit.SelectionBar === 'function'`)**, which tells the new props of `DataListRow` and of the chips too: an older host ignores them.

**`fuzzySearch(items, query, textOf)`** returns the items that match, best first, equal ones in their original order. An empty query returns every item as it was. `textOf` gives one text or several (the title and the original title; `null` is skipped) and the best one counts. **`fuzzyScore(text, query): number | null`** is the rule for one text: 0 is best, higher is worse, `null` is no match.

- Case, accents, apostrophes and punctuation do not count: "dinverno" and "d'inverno" find the same title. A word split by punctuation counts joined too ("spiderman" finds "Spider-Man", "dont" finds "Don't"), and two words of the query count as one ("spider man" finds "Spiderman").
- Every word of the query must match a word of the text: whole, as its beginning, or with a few mistakes (a wrong, missing or extra letter, two neighbours swapped). The order of the words does not matter.
- Mistakes allowed: none in a word of up to 3 letters or with a digit in it ("2023" never finds 2024), in one of 4 only two neighbours swapped ("faor" finds "faro", "list" does not find "Lost"), one mistake from 5 to 7 letters, two from 8. Up to 7 letters the first letter has to be right, or swapped with the second. From 5 letters a mistake is forgiven in a word still being typed as well, when its first letter is right.
- It does not look inside a word: "vento" does not find "Controvento". `matchesQuery` does, and is unchanged.

The words of the last list searched are kept until the next search, so a list of a few thousand titles can be searched at every key; an empty query lets them go.

**`DataListRow` `selection?: { shown; checked; disabled?; onToggle }`** is the row of a list that is choosing.

| `shown` | `disabled` | The row |
| --- | --- | --- |
| `true` | | the box is drawn, a press anywhere calls `onToggle`, never `onPress`; a screen reader hears a checkbox |
| `true` | `true` | the box is drawn, the row is dimmed and does nothing |
| `false` | `true` | the list is choosing and this row takes no part: no box, dimmed, inert |
| `false` | | as without the prop |

While choosing, `menu`, `control`, `trailing` (the chevron) and the swipe are not offered. Keep facts in `values`, `badges` and `subtitle`: they stay.

**`SelectionBar({ actions, note?, visible?, children, testID? })`** wraps the page and floats what can be done with the chosen items over its lower edge, above the bar of `AppSections` when there is one, at the right on a large window. An action is `{ id; label; icon; onPress; disabled?; destructive?; busy? }`: one is a full-width button, two to four are equal tiles, and a fifth throws in development and is dropped in production. With no action there is no bar, as with `visible={false}`. `note` is one line under them.

```tsx
<SelectionBar visible={choosing} actions={[{ id: 'delete', label: t('deleteCount'), icon: 'trash', destructive: true, disabled: chosen.size === 0, onPress: remove }]} note={t('filesKept')}>
  <HistoryList />
</SelectionBar>
```

- The kit reserves the space. Inside `children` the bottom inset already counts the panel, so `KitScreenScroll` and `DataList` end above it with nothing to do. A scroller of your own adds `useKitBottomInset()`, read in a component **below** `SelectionBar`, not in the one that draws it.
- What `AppSections` draws in `persistent` lies over the page and over this panel, and the kit does not count it: hide it or lift it while choosing.
- Keep it mounted and switch `visible`: the page is not remounted and the list keeps its place.
- The panel has no count and no way out: put them in the `ScreenToolbar` (`title`, `onBack`), and confirm a destructive action with `useConfirm`.

**`DataListRow` `swipeActions?`** takes one or two items of the shape of `menu`. A swipe to the left reveals them; one row is open at a time and a press on it closes it. The gesture gives up on a vertical move, on a move to the right and in the strip along the left edge, so the list scrolls and the system's back gesture works. A swipe is never the only way:

- a screen reader offers the actions on the row itself;
- in a web window from `KIT_WIDE_BREAKPOINT` up there is no swipe: the row's `menu` is the way, and a row without a `menu` shows these in one;
- in a narrow web window with a keyboard only the `menu` is reachable, so give the row one there too.

**Give a row that swipes the item's id as its `key`**, `DataListRow` and `SwipeRow` alike: whether it is open is the row's own state, and a list that reuses its rows would show another item with Delete open.

**`SwipeRow({ actions, enabled?, children, testID? })`** is the same swipe around a row of your own. Spread **`swipeAccessibility(actions)`** on that row's `Pressable`, give the row a menu for a wide window, and pass `enabled={false}` while the list is choosing.

**Chips.** `FilterChip` and the options of `FilterChips` take `leading?: ReactNode`, drawn before the label (a small face); 18 pt or less keeps the chip's height. **`ActionButton`** takes `busy?` (a spinner in place of the icon, no second press) and `inline?` (the icon beside the label, for a button alone in its row).

## Host API 34

API 34 adds no module id. It adds the way to the page of a device (planning#1691). Detect it by presence, once, at module level, because a hook may not come and go between renders. The bundle keeps the `hostApi` it already declares, so it still loads in an app that is not updated:

```ts
import * as kit from '@dominevo/viewer-kit'

const useOpenDevice = typeof kit.useKitOpenDevice === 'function' ? kit.useKitOpenDevice : () => null

const openDevice = useOpenDevice()
const result = openDevice?.(device.id, { atMs: event.startedAt })
```

**`useKitOpenDevice(): (deviceId, options?: { atMs? }) => 'opened' | 'pending' | 'unavailable'`**. The app names a device by the id the hub gave it, the shell picks the page: a camera opens its camera page, anything else its device page. No route crosses the kit.

| Answer | Meaning | The app |
| --- | --- | --- |
| `opened` | the page is opening | nothing to do |
| `pending` | not now: the device list has not answered yet or could not be read, or the app is not the one on screen (nothing opens then) | says so, or lets the person press again; it is not "missing" |
| `unavailable` | the list answered and this person has no such device, or the id is not a positive whole number | says the device is not available |

- **Back returns to the app as it was**, also after the person switched to another camera there. While a camera page is up the app stays mounted, with its state and place, but it is hidden and `useKitFrameActive()` answers `false`: stop polling and streams as for any hidden app. A tab of the Viewer chosen from there leaves the app.
- **`atMs`** (epoch ms, not seconds) opens a camera at that recorded moment. It is ignored for any other device, and when it is not a finite number above zero. When the recording of that moment is not available the camera page opens live, says so and offers to try again: the app does not have to check first.
- The list is the one of the signed-in person and is read only while a component that uses the hook is mounted. Call it in the screen that has the button, not at the root of the app.

**A hidden frame, in every app** (kept, aside for a camera page, or under a page of the shell), whatever `hostApi` it declares:

- it does not receive Android's Back: neither the `NavigationContainer` nor a `BackHandler` listener of the app is asked;
- its sound and video are its own to stop, with `useKitFrameActive()`: the host pauses nothing, so a film or a song goes on out of sight until the app says otherwise.

## Host API 35

API 35 adds no module id. It adds `useKitPlace`, for an app that keeps its page in its own state (planning#1685): the open rule, the room. An app with a `NavigationContainer`, and the section of `AppSections`, already come back by themselves (see "Where the person was"). Detect it by presence, once, at module level, because a hook may not come and go between renders. The bundle keeps the `hostApi` it already declares, so it still loads in an app that is not updated:

```tsx
import * as kit from '@dominevo/viewer-kit'

function useOwnPlace() {
  const [value, set] = useState<unknown>(null)
  return { ready: true, value, set }
}
const usePlace = typeof kit.useKitPlace === 'function' ? kit.useKitPlace : useOwnPlace

function Rooms({ rooms }: { rooms: readonly Room[] | undefined }) {   // undefined: the list has not answered
  const place = usePlace('room')
  const roomId = typeof place.value === 'string' ? place.value : null
  const room = rooms?.find((r) => r.id === roomId)
  const { set } = place
  const gone = roomId !== null && rooms !== undefined && room === undefined
  useEffect(() => { if (gone) set(null) }, [gone, set])

  if (!place.ready || (roomId !== null && rooms === undefined)) return <Skeleton />
  if (room !== undefined) return <RoomPage room={room} onBack={() => set(null)} />
  return <RoomList rooms={rooms} onOpen={(r) => set(r.id)} />
}
```

**`useKitPlace(name: string): { ready: boolean; value: unknown; set(value: KitPlaceValue | null): void }`**. The place IS the state: do not keep a second copy of it. `value` changes with `set`, and every part of the app that asks for the same name sees the same place.

| `ready` | `value` | Meaning | The app |
| --- | --- | --- | --- |
| `false` | `null` | not read yet (a slow disk; at most about a second) | draws its loading state, not its first page |
| `true` | `null` | nothing remembered | opens its first page |
| `true` | anything else | where the person is | checks it, then opens it |

- **Check `value` before using it.** It may have been written by another version of the app. What does not have the shape you expect is treated as none.
- **`set(null)` forgets the place.** Call it when the person goes back to the list, and when the place does not exist any more (a deleted rule, a removed room). A list that has not answered, or whose read failed, does not say the place is gone: forget only on an answer without it.
- **A link wins.** In an app that a link, a search result or a notification opened with a path or parameters, `value` is `null` and the place of that name is over once the hook is mounted. Open what `useKitLaunchParams()` names and `set` it, so that the app reopens there. This holds for a link that reaches an app already open too. An app that is opened plainly, or shown again after it was hidden, stays where it is.
- **A place is where the person IS, not what they chose.** A link ends every place the app mounts, so a choice that has to survive one (which network, which controller) belongs in `useKitStorage`.
- **Call the hook at the root of the app**, not in the tab that shows the place: a link then ends the stored place also when that tab is not mounted.
- An app that serves several sources (two controllers, two networks) puts the id of the source in the value: `{ source: 'ccu-1', room: '12' }`. The same id may exist in another source.
- `set` is for where the person goes. Called before `ready` by an effect, with nobody having touched the app, it is ignored, and the log says so. When the disk took too long (`ready` with `value: null`), a page the app sets by itself is shown but does not replace what is stored; the next thing set after the person has touched the app, pressed a key or clicked in it does.
- **What is kept**: plain JSON of up to 1,000 characters, under up to 8 names of an app (the ones set longest ago go first), a name of up to 64 characters. Ids, not data. A place that reads as a credential is not kept: it works until the app is closed, the one stored before it is forgotten, and the log says so. Refused are a name, or a member at any depth, with a word that plainly says secret (`password`, `secret`, `token`, `authorization`, `apiKey`, `authCode`, `pin`, ...; `key`, `nodeKey`, `state`, `session` and `code` are fine), and a text that is a signed token (`eyJ…`), a `secret://` reference, `Bearer …`, `password=…` and the like, an address with a user or a credential in its query, a token with a well-known beginning (`ghp_`, `sk-ant-`, `AKIA`, ...), or one unbroken run of 64 or more letters, digits and `_ + / = -`. A uuid, a hexadecimal id of up to 64 characters, a long number and an address with `#` or `?` are kept. Any other secret is NOT recognised: never `set` one.
- **Where**: on this device, per hub, person and app, across a restart and an update of the app, in a browser as well. It is removed when the person signs out, when somebody else signs in and when the hub is removed. `useKitStorage` is not: use that for preferences.
- Two browser windows, or two frames of one app, do not move each other; the place set last is the one that comes back.
- A place that takes the app down is forgotten: when a crash while drawing ends the app, every place that came from the disk and was not changed since is dropped, however long the app had been open, and Try again starts without them. So does the app after two openings in a row that ended within seconds. Do not `set` a screen that starts to play, or a form not saved yet.

## Host API 36

API 36 adds no module id. Its additions are detected by presence, one by one; the bundle keeps the `hostApi` it already declares, so it still loads in an app that is not updated.

**The files of an app follow the person** (`useKitFiles`, see "Host API 22"). `kit.KIT_FILES_END_WITH_PERSON === true` says that this viewer deletes a person's files when another person signs in on that hub, and everybody's when the hub is removed; the same person signing out and in again keeps them. An app that keeps something personal in `useKitFiles` checks the constant first, and does not keep it when it is absent: an older viewer never deletes those files. When a call answers `unavailable` with `no-scope`, the person it was made for is not the one signed in: drop the write, do not try it again.

**Who answers a conversation** (`useKitAi`, planning#1665). The hook's object has one more method, and a chat four more fields. Check `typeof ai.chatChoices === 'function'`: it says that all of this section is there.

```
chatChoices(requirement: AiChatRequirement): readonly AiAbilityChoices[]

AiAbilityChoices = { ability: AiAbility; choices: AiChatChoice[] }
AiAbilityPicks = { chat?: 'auto' | string }
AiAbility = 'chat' | 'pictures' | 'talk' | 'read'
AiChatChoice = { id: string; label: string; reach: AiReach | null; provider: string | null; owner: 'house' | 'mine' | null; usesYourData: boolean; images: AiImageAbility | null; features: string[]; abilities: AiAbility[]; contextTokens: number | null; takesExt: boolean; availability: AiAvailability }
AiChatRequirement = { task: 'chat'; languages: string[]; images?: boolean; reach?: 'any' | 'device-only'; choice?: AiAbilityPicks; conversation?: string; turns?: AiChatTurn[] }
AiChatInput = { ...; choice?: AiAbilityPicks; conversation?: string; ext?: AiJsonObject; onLine?(line: AiChatLine): void }
the result of a chat = { ...; ext?: 'sent' | 'not-taken'; homeLeftOut?: AiHomeLeftOut }
the result of every verb = { status: 'done'; reach; answeredBy?: { id: string; label: string }; ... }
AiHomeLeftOut = 'declined' | 'nobody-asked' | 'other'
AiChatLine = { type: string; [key: string]: AiJsonValue }
```

- **One group per ability**, and today there is one: `chat`, who answers a conversation. Skip an ability you do not know. Looking at photos is something a model can do (`images`, and `pictures` among its `abilities`), not something to pick for. A group is listed only while one of its choices can be used (`available` or `consent-needed`): no group, no setting. An empty list does not say why; `availability` does (`unknown` while nothing is known yet).
- **The choices** have this device first, when it has an engine that chats, then every model the hub lists for this person. A hub that lists none, or is not reached, adds nobody. Read the list again when `revision` rises. It never sends text. An entry that cannot be used now stays in the list: its `availability` is what `availability` answers to the same requirement with that `choice`, so hand the conversation over as it is (`turns`, `conversation`) and each entry says what THIS conversation gets from it. `owner` says whose account it is, the house's or the person's own (`null` for this device); `usesYourData` that its provider may use what is sent to improve its models.
- **`id` is opaque.** It is `device`, or the hub's own id of the model: the one the hub's `getChoices` answers and `setChoice` takes, so a choice kept on the hub is handed over as it is. Keep it with the conversation and hand it back, `choice: { chat: id }`, in the requirement of `availability` and `requestConsent` and in `chat`. Without a `choice`, or with `auto`, a chat is automatic: who answers then, and in which order, is the hub's list. A pick for anything else than `chat` is `model-not-available`, never left out in silence. A kept id may be missing from the list later (the model was removed): ask `availability` with it, which says what is wrong. Show it as chosen and not available; never send `auto` in its place.
- **A photo** in ANY turn makes the conversation one with photos. A picked model that can look at photos gets it. One that cannot keeps the texts of the conversation, and the hub's own model for photos answers this message: `answeredBy` says which. When the hub has none, it is `images-not-supported`. With this device picked **a photo never leaves it**: `images-not-supported` too, while the device's model cannot look at photos. Offer the person another choice there. A long conversation whose photos were left out to make it fit is one without photos.
- **A choice narrows, it never widens.** What the person set on the Assistant page, and the app's own `reach`, are applied first: a choice outside them is `excluded-by-choice`.
- **Nobody answers in its place.** A chat whose choice cannot answer ends with the reason: `model-not-available` when the hub does not offer that model to this person any more, `images-not-supported`, or any other. Show it and let the person pick again.
- **`answeredBy`** names the model of the hub that replied, when the hub says it, for a chat and for every other verb; with `reach: 'device'` it was this device.
- **`conversation`** is the app's own name for the conversation: 1 to 200 characters, the same for as long as it lasts, never used again for another one. What was agreed to under it is kept on this device only. A hub that answers the chat is told the name, never the app's id: use one that says nothing about the person. Give it, with the same `turns`, to `availability`, `requestConsent`, `chatChoices` and `chat`. Two apps with the same name for one do not share anything. The shell needs it for the two questions that are about one conversation:
  - *A photo that goes online* is asked about once per photo, provider and conversation. The photo is known by its image id, so give one id to one photo. Without `conversation` or `turns` the shell could not keep the answer: `requestConsent` is `declined` with no sheet, and the photo is not sent. A photo for the hub's own model is asked about once for all. An image id is at most 2000 characters: a chat with a longer one is `error`. A conversation with more than 1000 photos for somebody online is `too-long`, and nobody is asked.
  - *A conversation that was on this device* and is now answered by the hub or online: the sheet says that the earlier messages go too, and asks also when that place was agreed to before. The shell records by itself where a conversation is answered; one with earlier messages that it does not know is asked about. Without `conversation` this question cannot be asked: an app that lets the person change who answers must give it.
- **A yes ends with its person.** What was agreed to is deleted from this device when another person signs in on that hub, and everybody's when the hub is removed; the same person signing out and in again is not asked anew.
- **Consent stays the shell's.** The app names the conversation and calls `requestConsent` from a tap; it cannot say that the person agreed, and nothing it hands over stands for a yes. When a chat is automatic one sheet names everybody the hub may use, "one of these answers", and one yes covers them all. Somebody new in that list, or one whose provider may use what is sent since the last yes, is asked about again and is marked as new; one that leaves, or another order, never asks.
- **The hub may stop a chat before it starts**, because its list changed since it was read. The shell then opens the same sheet by itself, in the middle of the run, and after a yes the same run goes on; `cancel()` closes the sheet, and no other one. The time the person takes does not count towards the bounds of the chat, but the sheet waits five minutes at most: then it closes and the run ends as after a no. After a no the run ends with `consent-needed`, where `for` says about what: `text` or `images`.
- **The data of the house** is a third question, `home`: the model wants to read the house, and somebody online would be given what it reads. The shell asks this one too, with the same sheet, and hands the answer to the hub, which keeps it; nothing of it is kept on this device. After "Not now" the same run goes on and is answered WITHOUT the data of the house, so a no here is not the end of the chat. `consent-needed` with `for: 'home'` reaches the app only when nobody answered the sheet or the hub did not take the answer: do not ask again by yourself. The hub may ask in the middle of an answer: the text then starts anew, so always draw the whole text `onProgress` gives.
- **`homeLeftOut`** of a chat's result says that the model wanted the data of the house and answered without a part of it: `declined`, the person said no; `nobody-asked`, there was nobody to ask; `other`, a later hub has a reason of its own. Absent, nothing was left out. The answer is a good one: say it softly, if at all. The shell says nothing of it.
- **`limit-reached` with `reason: 'quotas-resting'`**: every free account the hub may use has reached its limit. `retryAt` is when the first is back, in milliseconds since 1970, or `null` when nobody knows. Without a `reason` it is the person's own limit, with `retryAfterMs` (`null` when nobody knows), and `limit` says which one when the hub does: `runs-per-minute` or `tokens-per-day`.
- **`features`** are the hub's own words for what else it lets that model do. The shell passes them on and acts on none; treat a word you do not know as absent.
- **`ext`** is a plain JSON object for the hub, at most 64 KiB as JSON, passed on unread. One that is not plain JSON, or is larger, ends the run with `error` and nothing is sent. It is sent only to a hub that says it reads one (`takesExt`), because another hub refuses a request with a field it does not know. The chat runs either way, and `ext` of the result says `sent` or `not-taken`: check `takesExt` first when the chat makes no sense without it.
- **`onLine`** gets every line of the hub's answer whose `type` the shell does not know, in its place among the texts, and nothing after the end. Such a line is no part of the text. Read it as data of the hub: field by field. Once a line was handed over, a conversation that turns out too long ends as `too-long` instead of being asked again without its oldest turns.

**Photos** (`useKitImages`, planning#1665). A person adds photos to an app, and the app hands their ids to `chat` in `images` of a turn. Check `typeof kit.useKitImages === 'function'`; without it, draw no button.

```
useKitImages(namespace: string): KitImages

KitImages = {
  sources: ('camera' | 'library' | 'files')[]
  add(source, max: number): Promise<{ images: KitImage[]; problems: KitImageProblem[] }>
  find(ids: string[]): Promise<KitImageFound[]>
  keep(ids: string[]): Promise<boolean>
  remove(ids: string[]): Promise<boolean>
  openSystemSettings: (() => void) | null
}
KitImage = { id: string; width: number; height: number }
KitImageFound = { id; state: 'here'; uri: string } | { id; state: 'gone' } | { id; state: 'unread' }
KitImageProblem = 'permission-denied' | 'type-not-supported' | 'too-large' | 'too-many' | 'storage-full' | 'failed'

AiAbilityChoices = { ...; seeing: { label: string | null; reach: AiReach; provider: string | null } | null }
```

- **`sources`** is what this device and this build of the native app have, in the order to show them. Draw a row only for one that is there, and no button when it is empty. A phone whose native app has no picker for its photo library offers `files` instead. In a browser `library` is the browser's own chooser.
- **`add`** only from a tap; in a browser the chooser opens only from the tap itself, so call it before any `await`. On a phone the shell waits for a sheet that is closing. No images and no problems: the person closed the picker. Some photos may be added and others not: `problems` says each reason once.
  - `permission-denied`: the phone does not let the app use the camera or the photos. Offer `openSystemSettings`, which is `null` in a browser.
  - `type-not-supported`: not a photo, or one this device cannot open. `too-large`: more than 25 MiB, still too large when shrunk, or one this device has not the memory to draw. `too-many`: the first `max` were added. `storage-full`: no room on the device, or in the 200 MiB one app has for one person. `failed`: anything else.
- **The original goes nowhere.** The photo is drawn anew on the device, at most 1600 pixels a side and 2 MiB, and written without the place, the time, the device or any note. The app sees only that copy.
- **`find`** answers for each id, in order. Draw `uri` with an image on this device and do not keep it: ask again. `gone`: there is no such photo any more, so leave its id out of `turns`, or the chat ends as `error`. A photo that could not be read when the chat was sent ends it as `error` too, with its id in `photo`, and nothing was sent: say which photo it is. `unread`: nobody knows now; do not say that it is gone.
- **`keep`** when the id is written down in the app's own files. A photo that was added and not kept is deleted at the next start of the app. `false`: one of them is not there, or could not be kept. **`remove`** when what named it is deleted.
- **They follow the person**, like the files of an app: deleted when another person signs in on that hub and when the hub is removed. In a browser they last as long as the page, and are never found again after it is loaded anew.
- **`seeing`**, next to `choices`, is who looks at a photo when the hub answers with a model that cannot: the hub's own model for photos. `label` is `null` when the hub does not say which model it is; name `provider` then, or your hub. `seeing` is `null` when nobody can. It is not somebody to pick, and it never stands in for this device.

## Host API 37

What an app needs to draw its own controls (planning#1696). It adds the module id `react-native-svg` and the kit exports below. The exports and the theme values are detected by presence; a bundle with `react-native-svg` at the top of a file declares `hostApi: 37`.

**A value that is dragged** (`useKitValueDrag`): a tile whose fill is its level, a tall slider in a sheet. It is the gesture of the viewer's own slider, on a box the app draws. Decide once, at module level, with `typeof kit.useKitValueDrag === 'function'`.

```
useKitValueDrag({ value: number | null; min; max; step; axis?: 'x' | 'y'; start?: 'value' | 'finger'; inset?: number;
                  label: string; valueText: string; disabled?: boolean;
                  onPreview?(value: number | null): void; onCommit(value: number): void; onActivate?(): void }): KitValueDrag
KitValueDrag = { bind(style?): ViewProps; shown: number | null; fraction: number | null; dragging: boolean; length: number; cancel(): void }

const drag = useKitValueDrag({ value: level, min: 0, max: 100, step: 1, label: name, valueText, onCommit: send, onActivate: toggle })
<View {...drag.bind(styles.tile)}>
  <View style={{ width: `${(drag.fraction ?? 0) * 100}%`, ... }} />
  <Pressable onPress={toggle} onLongPress={() => { drag.cancel(); openSheet() }} tabIndex={-1}>...</Pressable>
</View>
```

- **`bind(style)`** goes on the box that is dragged, with the box's style as its argument, not as a prop of its own. The hook measures that box: the whole of it is the way from `min` to `max`. `inset` leaves out half a thumb at each end.
- **A movement along the axis takes the finger**, one across it scrolls, for as long as the finger stays down. Until about 8 points it is neither. A drag that began ends the press and the long press of a `Pressable` inside the box. The other way round is the app's: call `cancel()` when a long press opens something, or the same finger would go on to drag.
- **The page holds still** during a drag when it is a `KitScreenScroll` or a `SheetModal`. A plain `ScrollView` or list does not. With `axis: 'y'` the drag goes the way the page scrolls: a scroll that starts on the box moves the value and sends it, so leave room beside the box for the thumb that scrolls, and do not make a whole row of the page such a box.
- **The values** are counted from `min`, `step` by `step`, however the control is moved: from 16.5 by 1 they are 16.5, 17.5 and so on, and `max` ends them. `ClimateDial` counts the same way.
- **`onPreview`** gives each new value once, and `null` at the end. **`onCommit`** comes once, at the release, also when the value is the one it had. After it `shown` is `value` again: keep the sent value on the screen until the hub answers.
- **Nothing is sent** when a second finger comes down, when the app leaves the screen, when the system takes the touch away, or after `cancel()`. The old value is back, and that finger can do no more. The same when what was touched is replaced on the screen while the page is held: a live update that swaps the view under the finger (another `key`, an icon for a spinner) ends the gesture, and the page scrolls again. Change the props of what is inside instead of swapping it, or give it `pointerEvents: 'none'`.
- **`disabled`**: nothing on the box does anything, by finger, screen reader or key: no drag, no step, no `onActivate`, and a `Pressable` inside is not pressed. A screen reader says it is disabled. What must still work, such as a way to its details, goes beside the box.
- **Where a drag begins.** By default at the value there is: a finger put down anywhere on a tile makes no jump, and an unknown value (`null`) cannot be dragged. With `start: 'finger'` it begins at the place that is touched, also for an unknown value. Give everything inside the box `pointerEvents: 'none'` then: a phone measures the place in the innermost view.
- **A screen reader** finds one adjustable element with `label` and `valueText`, a step at a time. What is inside the box is not found by it: `onActivate` is what a double tap, Enter or Space does.

**The dial of a thermostat** (`ClimateDial`), the one of the viewer's device page. `typeof kit.ClimateDial === 'function'`.

```
ClimateDial(props: { label: string | null; valueText: string; range: { min; max; step } | null;
                     current: number | null; target: number | null; band?: { low; high } | null;
                     activity: 'works' | 'waits' | 'ring' | 'off'; color: string; background?: string;
                     movable?: boolean; onPreview?(value: ClimateDialValue | null): void; onCommit?(value: ClimateDialValue): void;
                     size?: number; children?: ReactNode; testID?: string })
ClimateDialValue = { kind: 'target'; target: number } | { kind: 'band'; low: number; high: number }
```

- The coloured stretch goes from the room (`current`) to the `target`, or between the two ends of the `band`. `activity` says how it is drawn: filled, an outline while the device waits, a thin line for a mode without a temperature, or nothing.
- `color` is a colour of the theme, the one of the mode. `background` is the colour of the tile it is drawn on, seen inside the outline; the grey track is then drawn to be seen on any colour. Without it the dial is drawn for the page.
- Only a finger put down on a handle moves it. The numbers in the middle are `children`, drawn by the app: `onPreview` tells which ones to show during a drag. The height is about 0.85 of `size`.
- `label` makes a dial with one target adjustable by a screen reader. A dial with a band is only read out: put steps for each end beside it. `label: null` when steps beside the dial do the same.

**A trend that fills its tile**: `Sparkline` with `fill` is as wide as its box, a column or a row, from edge to edge (beside something else in a row it takes the room that is left), `height` tall, with the area under the line filled. A `null` is a gap in the line and in the area. An older host ignores `fill` and draws the small line. `tone` gains `heat`.

**Drawing**: `import { Svg, Path } from 'react-native-svg'`, by name and from the root; a subpath (`react-native-svg/css`) is refused. It is the viewer's own copy, today 15.x, on iOS, Android and the web. Keep to the shapes, `Path`, `G`, `Defs` with gradients and `ClipPath`. Prefer `Sparkline`, `ProgressRing` and `ClimateDial` where they fit.

**Theme**: `useKitTheme()` gains `radius.tile` (24), and `sky.clearTop` / `sky.clearBottom`, a clear sky that is the same in both themes. A blind is drawn with tokens that were there: the slats in `foregroundSubtle`, the lines between them in `neutralFill`, over that sky.

**`KitScreenScroll`** stands still while a control on it is being dragged.

**The picture of a camera tile** (`KitCameraPicture`): a still, live on a tap, or live by itself. `typeof kit.KitCameraPicture === 'function'`.

```
KitCameraPicture(props: {
  deviceId: number
  live: 'never' | 'request' | 'auto'
  playing?: boolean                       // the person asked to see it live
  onPlayingChange?: (playing: boolean) => void
  fit?: 'cover' | 'contain'               // 'cover'
  accessibilityLabel: string
  onStatusChange?: (status: { state: 'still' | 'starting' | 'live' | 'asleep' | 'offline' | 'unavailable'; stillAt: number | null }) => void
})
KIT_MAX_LIVE_PICTURES: number             // 4
```

- It fills the box it is put in, is always muted, draws no control and takes no touch: the tile around it owns tap, long press and drag.
- **The still** is the camera's snapshot, refreshed as the camera cards do and never forced, so a camera that sleeps is answered from what the hub has. `stillAt` is when it was taken (epoch ms, `null` when the hub did not say): the age is `Date.now() - stillAt`.
- **`request`** is live while `playing`. **`auto`** is live by itself, **except a camera on battery**, which stays a still until `playing`: only a person's tap may wake a camera. `never` ignores `playing`.
- **The stream is closed** when the picture is off screen, the app is in the background, another app is in front or the page was left. `auto` opens it again on return. An ask ends: `onPlayingChange(false)`, and the return shows the still. The same happens on a failure, for a camera that is offline, disabled or not the person's to see, and when a later tap elsewhere takes its place. `playing` counts again after it has been `false`.
- **A tile that is removed ends its ask**: while `playing`, it reports `onPlayingChange(false)` once, so that showing it again wakes nothing. This includes a tile the app moves to another place in its tree. A tile first drawn with `playing` already `true` plays.
- **Another `deviceId`**: an ask that was there before the change ends (`onPlayingChange(false)`). `playing` turned on in the same update as `deviceId` is the new camera's and plays.
- **What covers the app and stops the stream**: a page of the viewer or of the shell over it (General settings, Account, the answered doorbell call, a camera or device page), and the camera of a photo the app asked for. **What does not**: the floating on-demand player, the assistant's consent sheet, and the app's own sheets and dialogs. These cover part of the app, or are not the shell's to know; an app that covers a tile with its own sheet takes the tile out, or sets `live: 'never'`.
- The picture does not keep the screen awake and is not the camera's talk target; a camera page opened elsewhere is.
- **At most `KIT_MAX_LIVE_PICTURES` streams** at once. A tap takes a place at once; the other `auto` pictures are stills and take a free place in the order they came.
- **A start** keeps the still in sight until the stream draws. A failure, or no picture within 35 seconds, returns to the still with `unavailable`; nothing tries again before the next visit or tap.
- `unavailable` is also a device that is not a camera, was removed, is disabled or may not be seen: there is no picture then, except for a disabled camera and a failed start.
- The stream is the camera's low one while the box is small, as on the camera wall.

**The TV remote of a device** (`KitRemotePad`): the pad of the viewer's remote sheet. `typeof kit.KitRemotePad === 'function'`.

```
KitRemotePad(props: {
  deviceId: number
  maxWidth?: number                       // unsaid: 420 for the default pad, 320 for a saved layout
  height?: number                         // the room for the default pad
  hidePower?: boolean                     // the app draws the power key itself
  onStatusChange?: (status: 'loading' | 'ready' | 'no-remote' | 'no-layout' | 'unavailable' | 'failed') => void
})
```

- With no layout template linked it draws the default pad: a ring (four arrows and OK), then large keys four across (back, home, menu, play/pause; volume down and up, channel down and up, each pair captioned), then the device's other keys and the number keys. A key the device lacks is not drawn.
- `height`: when the ring and the two rows do not fit it, the pad is the compact one (ring, back, home, volume down and up, no power key); when they do, rows of other keys are drawn only as far as they fit. No target goes under 44 pt, so a box under about 200 pt is overrun. A saved layout ignores `height`.
- `hidePower` leaves the power key out of either look.
- A saved layout keeps its own arrangement; a key the device lacks is left out of it too.
- A viewer older than these two props ignores them (no `HOST_API` bump: additive).
- It brings no sheet, title or scroll: the app places it. It draws the device's remote layout, repeats a held arrow, volume, channel or seek key, opens the source picker and says why a press did not land.
- `onStatusChange` is told at the start and on each change. `no-remote` and `no-layout` are said only after the hub answered; before that the state is `loading`, and a read that failed is `failed`, with a retry. `unavailable` is a device the hub refuses to this person, a person who may see it but not act, or a person without the remote feature. The pad names no device and shows no error text of a read.
- **A held key stops** when the hub is lost, the app goes to the background, another app or page covers it, the pad is unmounted or `deviceId` changes; the source picker closes then too. A refused command also stops it and shows the reason. A command nobody answered is said as that, not as refused.

**Whether the hub is there** (`useKitHubConnection`): the link to the hub, where `useKitNetwork` is the link of the phone. `typeof kit.useKitHubConnection === 'function'`.

```
useKitHubConnection(): { status: 'connected' | 'connecting' | 'offline'; since: number }
```

- `connecting` is the first dial, a return from the background and the first seconds after a loss; `offline` is a loss that lasted about 3 seconds.
- `since` is in epoch ms. Connected: since when. Otherwise: when the app noticed the hub was gone, which may be later than when it was lost (a link can die without saying), or when the app began to dial it; it does not move from `connecting` to `offline`. How old a value on the screen is, is the time of its last answer (`dataUpdatedAt`), which the app has.
- Back from the background, a link that died without saying may read `connected` until the viewer's check of it, a few seconds at most, finds it out.

**A command, now or not at all** (`useCapClient().mutate`): a tile that switches, unlocks or arms.

```
mutate(cap, method, input?, opts?: { signal?: AbortSignal; deadlineMs?: number }): Promise<unknown>
// rejects with an Error that also has: failure: 'not-sent' | 'refused' | 'unknown'; code?: string (meaningful only for 'refused')
```

| `error.failure` | What happened | What the app may say |
| --- | --- | --- |
| `not-sent` | No connection, no such method here, or cancelled or timed out before it left. It will never run. | Not sent; ask again. |
| `refused` | The hub answered with an error; `error.code` is its code, and means something in this case only (`FORBIDDEN`, `BAD_REQUEST`, …), or `MESSAGE_TOO_LARGE`. A code such as `TIMEOUT` or `INTERNAL_SERVER_ERROR` does not prove the device did nothing. | Not done, with the reason; read the state. |
| `unknown` | It left and no answer came: the deadline, the abort or a link lost. It may have run. | Read the state before asking again. |

- A command is never sent again, by the viewer or the SDK. One that finds no open socket waits at most 5 seconds for it, then is `not-sent`; a shorter `deadlineMs` takes it back sooner.
- An answer that arrives after the deadline or the abort changes nothing.
- A hub that took the command and did not carry it out answers without an error (`accepted: false`): read the answer as before.
- `useCapMutation` is as it was. The options and `failure` are host API 37 and have no export of their own: an older host ignores `opts` and sets no `failure`, so read one that is absent as `unknown`, and decide once with `typeof kit.useKitDeviceChanges === 'function'`, which came with them.

**A device that changed** (`useKitDeviceChanges`): an app reads it again at once instead of at its next interval. `typeof kit.useKitDeviceChanges === 'function'`.

```
useKitDeviceChanges(ids: readonly number[], changed: (ids: readonly number[]) => void): void

useKitDeviceChanges(tileIds, (changedIds) => changedIds.forEach((id) => void queries.invalidateQueries({ queryKey: stateKey(id) })))
```

- **What is heard**: the state of a device, its name, place and other fields, and its being enabled, disabled, added or removed. A state that changed only in when the hub read it is not told, so reading again cannot echo for ever. Nor is the audio meter (`audio-metrics`), which moves many times a second.
- **Grouped**: the events of 300 ms come in one call, each id once. A device that never stops is still told, about three times a second at most.
- **Events missed** (the app went to the background and back, the link fell and returned, or the page was mounted before the hub answered): one call with all of them, meaning any may have changed.
- The `ids` may be a new array on every render, and `changed` a new function: nothing is subscribed again, and the newest function is called. All hooks share the viewer's subscriptions.
- Events may be dropped: keep the interval, longer, as a backstop.

## Host API 38

The settings form, for an app that splits its settings into small pages (planning#1785). An app built for 37 keeps working: nothing is removed.

- **`ReorderList`** (kit export): `ReorderList({ rows: { id: string; label: string; value?: string; onPress?: () => void }[]; onReorder: (ids: string[]) => void })`, rows of one line a person puts in order, drawn inside a `Section`. The handle is dragged; a screen reader has "Move up" / "Move down" on it and a keyboard the two arrows. It is controlled: `onReorder` gets every id in the new order, once per change, and the list draws the `rows` it is given, so the app keeps the order in its own draft or saves it. One row has no handle, no row draws nothing. An older viewer has no such export: `typeof kit.ReorderList === 'function'`, and keep the arrows otherwise.
- **`SheetModal` height** (iOS / Android): a sheet whose `sheetStyle` sets no `height` / `maxHeight` takes at most 85 % of the window, and never past a gap under the status bar (before, it reached the status bar). A list inside must be able to scroll (`flexShrink: 1`). A height the app sets is kept.
- **`fieldKeys`** on `SettingsSchemaForm` and on `settings.schema` of `AppSections`, beside `sectionIds`: a field is drawn when its section AND its key pass, and a section with nothing to draw is left out. Only a drawn field can be changed and sent (a Save is a patch of the changed keys, so the rest of the stored settings is untouched); a `showWhen` that names a field that is not drawn follows the stored value. A key the schema does not have draws nothing and is logged once. The form's unsaved values belong to one addon, capability, scope, node, person and hub: changing any of them starts from what the hub serves. An older app ignores the prop and draws every field of the picked sections, so an app that depends on it declares `hostApi: 38`.
- **A time of day** is a `text` field whose `pattern` admits HH:MM and nothing else (as `^([01]\d|2[0-3]):[0-5]\d$`; `placeholder` alone does not make one). It is a row with the value and the rules' clock; a field that is not `required` can be emptied, which writes `''`.
- **A choice** says its `description` under the label.
- **`addon-action-button`** is a row that runs the addon's action through `addons.custom` with `paramsStatic`, `paramsFromForm` (the values on the form, unsaved ones included) and what `prompt` asks for. It asks first when the field has a `confirmMessage` or `variant: 'danger'`, says `successMessage` or the error as text, and `assignResult` fills drawn fields of the draft. The schema has no preview step: a preview is a button of its own. A button inside a list row, `device-action-button` and a rule's form stay "Edit in the admin UI".

## Host API 39

The settings screen is drawn by the kit (planning#1801). Nothing is removed, and an app built for 38 gets the first two points without a change.

- **`KitScreenScroll`** (host API 13) makes room for the software keyboard: the content ends above the LARGER of the bottom bar and the keyboard, never their sum, and the focused field is brought into view. A scroller that already ends above the keyboard (an app that pads its own page, a sheet) gains nothing, and with `automaticallyAdjustKeyboardInsets` iOS's own inset is not added to. A `horizontal` one is unchanged. The scroll view now sits in a box that takes the `style` keys that place it (`flex`, sizes, margins, `position`); every other key, `ref`, `onScroll`, `contentContainerStyle`, `stickyHeaderIndices` and `refreshControl` stay on the scroll view. `onLayout` reports that box, so `x` / `y` are its place among its neighbours, as before. A form under `display: 'none'` offers no bar, and Save and Discard do not act on it.
- **`SaveDiscardBar`**, and so `SettingsSchemaForm`, drawn anywhere inside a `KitScreenScroll` is shown in a fixed place at its bottom instead of at the end of the content. Several on one page share one bar, whose Save and Discard act on every one with something pending. In a sheet, or with no screen scroller around, it stays where it is. A `FlatList` is not a screen scroller: a form in a list keeps its bar where it draws it.
- **`SettingsFrame`** (kit export): the frame of a settings screen, under the app's `ScreenToolbar`. `tabs: { id; label; render }[]` (two or more draw the fixed header; `selected` / `onSelect` control it) or `children`. It owns the scrolling: never put a scroller around it or around a tab's content. A tab is mounted when first opened and stays mounted; one with something unsaved has a dot, said to a screen reader. Detect it by presence: `typeof kit.SettingsFrame === 'function'`.
- **`useSettingsDraft`** (kit export): `useSettingsDraft({ pending, invalid?, saving?, onSave, onDiscard })` hands a hand-written form's unsaved state to the scroller around it. `true`: the scroller draws the bar. `false`: nothing does, draw a `SaveDiscardBar`. `SettingsSchemaForm` needs no call.
- **`settings.tabs`** on `AppSections`: the Settings page as tabs, in a `SettingsFrame`. It replaces `render` and `schema`, which stay for an older viewer. Without it the page is the same frame around `render` and `schema`.
- **`TabOption.dot`** (`SegmentedTabs`): a dot after the label, for a tab holding something unsaved.

## Host API 40

No module id. One kit export, detected by presence (`typeof kit.KitEditGrid === 'function'`); a bundle that cannot work without it declares `hostApi: 40`.

- **`KitEditGrid`**: `KitEditGrid({ height: number; items: KitEditGridItem[]; selectedId: string | null; onSelect: (id: string) => void; onHover?: (id, kind: 'move' | 'resize', offset: KitEditGridOffset | null) => void; onDrop: (id, offset) => void; onResize: (id, offset) => void; onStep: (id, step: KitEditGridStep) => void; ghost?: KitEditGridBox | null; renderItem: (id: string) => ReactNode })`, tiles a person arranges. An item is `{ id, label, left, top, width, height, resizable? }` in points from the grid's top left corner. The grid holds the gesture only: a tile is carried after a press held for `KIT_EDIT_GRID_HOLD_MS` (so the page under it still scrolls, and stands still during the carry) and the chosen tile is stretched from its corner. It reports how far the finger went, in points (`onHover` at each move and `null` at the end, `onDrop` / `onResize` at the release; a gesture the system takes away ends with the `null` alone, and nothing is let go); the app turns that into cells with its own layout rules and hands back new boxes, and a `ghost` for where a release would land. While it is drawn no tile acts: a tap calls `onSelect`, and what `renderItem` draws takes no touch and is hidden from a screen reader, which reads `label` instead. Without a drag: eight accessibility actions (move left / right / up / down, wider / narrower / taller / shorter) and the arrow keys on the web (with Shift they stretch) call `onStep` with one whole step, `{ kind, dx, dy }` of -1, 0 or 1. It is controlled: it draws the `items` it is given.
- **`look` of `SelectionBar`**: `look="soft"` draws each action as an icon over its word, with no box inside the panel and no full-width button for a single action: the bar of the one chosen thing (a tile being arranged). The presses, `disabled`, `busy`, `destructive`, the room it reserves and its place above the section bar are those of the default `boxed` look. An older host ignores the prop and draws the boxed bar; an app that offers arranging only where `KitEditGrid` exists always gets the soft one.
