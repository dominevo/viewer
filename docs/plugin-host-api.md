# Plugin host API (version 2)

The contract between the viewer shell and an addon that ships a React Native app (planning#908).
A change here that is not backwards compatible raises `HOST_API` (`src/plugins/host-registry.ts`).
Version 2 is additive over 1: the host accepts bundles declaring `hostApi` 1 or 2 and refuses 3 with the
"update the app" screen; a bundle declaring 2 on a host that only knows 1 is refused the same way.

## App entry

`apps.listApps` entry: `{ kind: 'rn-plugin', native, web, hostApi, version }`. `native` / `web` are asset
paths served at `/api/addon-assets/<addonId>/<path>`; `version` is the cache key (a new version is
fetched once, then read from disk / the Cache API). A `hostApi` above the app's own is refused with an
"update the app" screen, before any download.

## Bundle

Plain JS source, evaluated as `new Function('require', 'module', 'exports', source)`. It sets
`module.exports.default` (the root component) and `module.exports.hostApi` (a number, `<= 2` here).
Root props: `{ appId: string, initialPath: string }`. The root is mounted inside
`NavigationIndependentTree`: it brings its own navigator.

`require(id)` returns the host's module, or throws
`Error("module <id> is not provided by this app (host API 3)")`. Provided ids: `react`,
`react-native`, `react-native-video`, `expo-image`, `react-native-safe-area-context`,
`expo-linear-gradient`, `@tanstack/react-query` (the app's own client), `@react-navigation/native`,
`@react-navigation/native-stack`, `@dominevo/viewer-kit`, and (API 2, native code already in the binary)
`@react-native-async-storage/async-storage`, `expo-screen-orientation`, `react-native-volume-manager`
(on web the volume manager is a no-op stub with the same API). Pure-JS dependencies (zustand, …) are bundled
by the plugin; `expo-router` is not provided: a plugin navigates with `@react-navigation/native-stack` inside
its own independent navigation tree. The same ids are `RN_PLUGIN_HOST_MODULES` in `scripts/build-rn-plugin.ts`.

## `@dominevo/viewer-kit` v2

```ts
useKitTheme(): { mode: 'dark' | 'light'; colors: ColorTokens; spacing; radius; typography }
useCapQuery<T = unknown>(cap: string, method: string, input?: object, opts?: { enabled?: boolean; staleTimeMs?: number; refetchIntervalMs?: number; deadlineMs?: number; keepPrevious?: boolean }): UseQueryResult<T>
  // data is null when the hub has no such cap/method; a failed call is the query error;
  // deadlineMs: a call the hub never answers errors after that long; keepPrevious: keep the last answer while the input changes
useCapMutation<TIn extends object = Record<string, unknown>, TOut = unknown>(cap: string, method: string): UseMutationResult<TOut, Error, TIn>
  // TIn / TOut are the plugin's own declaration of the cap (PluginCaps in the plugin's types); the host only carries them
useCapClient(): { query(cap, method, input?, opts?: { deadlineMs?: number }): Promise<unknown>; mutate(cap, method, input?): Promise<unknown> }   // for useQueries / fan-out / writers
useHubUrl(): (path: string) => string                       // absolute URL on the connected hub
useAuthHeaders(): (url: string) => Record<string, string> | undefined   // for Image / Video `source.headers`
Icon(props: { name: string; size?: number; color?: string })   // icon-catalog key, e.g. 'film'
haptics: { tap(): void; action(): void; detent(): void; result(success: boolean): void }
EmptyState(props: { title: string; body?: string; icon?: string; action?: { label; onPress }; tone?: 'neutral' | 'danger' })
SkeletonBox(props: { style? })
SheetModal(props)  SheetHeader(props)  PickerSheet(props)   // the viewer's own props
MenuRow(props: { label: string; onPress: () => void; icon?: string; destructive?; selected?; disabled?; leading?: ReactNode; trailing?: ReactNode; testID?: string })
useConfirm(): (o: { title; message?; confirmLabel?; cancelLabel?; destructive? }) => Promise<boolean>
useNotice(): (o: { title; message?; dismissLabel? }) => void   // one OK button
ScreenToolbar(props: { title?; subtitle?; onBack?: () => void; actions?: readonly KitHeaderAction[] })   // the section toolbar at the top of the plugin's content
useT(): (key: string, fallback: string) => string
useHostBack(handler: () => boolean): void                    // optional: answers a Back forwarded to the host; true = went back inside the plugin, false = leave the app
GlassSurface(props)  Section(props)  ToggleRow(props)  SelectRow(props)   // the viewer's own props
DataList<Row>(props: DataListProps<Row>)                       // compact list over a headless table model (see below)
DataListRow(props: DataListRowProps)                          // the row to render inside it
DeviceControls(props: { deviceId: number })                    // the device's state and controls: the accessory panel's own row for that device id
DeviceEvents(props: { deviceId: number; limit?: number })      // the device's recent events (commands sent to it, changes it made), newest first; limit defaults to 20, at most 100
useKitIsAdmin(): boolean                                       // the hub's own answer (auth.me) that the signed-in user is an admin; false while unanswered or on a hub that cannot say
SettingsSchemaForm(props: { addonId: string; cap: string; scope?: 'cluster' | 'device-defaults' | 'node'; nodeId?: string; sectionIds?: string[] })   // an addon's settings drawn from the schema the hub serves for them
useKitLanguage(): { preference: string; resolved: 'en' | 'it' | string }   // the viewer's language setting; re-renders on change
useKitMediaOrigin(): { origin: string | null; ready: boolean; reportFailure(): void }   // hub address for media bytes: the viewer's raced origin (mixed-content rules on web), the connected hub until it answers
kitOrientation: { unlock(): Promise<void>; lockPortrait(): Promise<void> }   // guarded: no-ops on web
logger: { debug | info | warn | error }(scope: string, message: string, data?: unknown)
```

### Shell bar and section toolbar (API 3)

```ts
type KitHeaderAction = { id: string; icon: KitIconName | LucideIcon; label: string; onPress: () => void; badge?: boolean }
ScreenToolbar(props: { title?: string; subtitle?: string; onBack?: () => void; actions?: readonly KitHeaderAction[] })
useKitShellHeader(spec: { title?; subtitle?; actions? } | null): void   // deprecated: drawn as a ScreenToolbar under the bar
useKitShellImmersive(on: boolean): void                // no shell bars / rail while on
useKitShellTopInset(): number                          // the top inset the page must still spend
```

`useKitShellHeader` is deprecated: it stays so a plugin published before the constant bar keeps working (the frame draws what it declares as a toolbar under the bar, never into it); new code uses `ScreenToolbar`.

The shell's top bar is CONSTANT: over a plugin app it is the strip (avatar where no rail carries it, the
app's name from its `app-source` label, reload), and a plugin can neither retitle it, hide it nor draw
over it. A section's title, its Back inside the app and its actions are the plugin's own `ScreenToolbar`,
drawn at the top of its content: the SAME component the Viewer's native screens draw, left-aligned, above
the scrolling content (so it stays in view). `KitIconName` is a glyph name (`search`, `settings`, `filter`,
`refresh`, `heart`, `star`, `plus`, `pencil`, `share`, `download`, `trash`, `info`, `check`, `close`, `more`)
or an app glyph name (the set `EmptyState` / `MenuRow` take); an unknown one draws the neutral glyph. The
actions that do not fit the width go behind `⋯`. `useKitShellImmersive(true)` is for a USER's fullscreen
(a player) and hides the strip and the shell rail. The shell's bottom tab bar is never drawn while a plugin
app is open: a plugin draws its own.

### Deep links

`/media/...` links open the Media app when the hub's `media` app is an `rn-plugin`, with `initialPath` =
the sub-path: `/media` → `/`, `/media/series` → `/series`, `/media/movies` → `/movies`,
`/media/series/<id>?season=N` → `/series/<id>?season=N`, `/media/movie/<id>` → `/movie/<id>`,
`/media/play/<id>` → `/play/<id>`, `/media/search` → `/search`, `/media/settings` → `/settings`
(`src/plugins/media-deep-link.ts`). While the app is still a native route the link renders that route.

The shell draws the strip above every plugin (app name, reload) and removes the top safe-area
inset from what the plugin sees, so a plugin must not pad the top again. `useHostBack` is an
addition to host API 1: it answers a Back the plugin's own toolbar forwards to the host.

`icon` on `EmptyState` / `MenuRow` is an app glyph name (the set the app drawer knows); `Icon` takes
the full catalog. A plugin that needs a native module the binary does not contain cannot be loaded:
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
the viewer's own rows; one definition, two renderers. Field types drawn: `text`, `textarea`, `number`
(min / max, typed text validated), `boolean`, `select`, `multiselect` (`creatable` adds typed values),
`password`, `info` (HTML read as plain text), `editable-array` (rows of the scalar field types above,
`reorderable`, `fixedRows`, `rowTitleTemplate`, `minRows` / `maxRows`), `group` and `sub-tabs` flattened;
`showWhen` conditions hide a field by a sibling's value. Any other type (an action button, a colour, a
device picker) is a read-only "Edit in the admin UI" row, never a crash. Edits stay in a local draft;
the Save bar appears with the number of changes and sends ONE `updateScopedSettings` patch of the keys
that differ (Discard restores the served values; Save is blocked while a typed number is invalid). A
`password` field is write-only: the hub sends a view (`{ $secret, v, set }`) or `null`, the form shows
"Set" / "Not set", and offers set, replace and remove (`{ $secretClear: true }`); a stored secret is never
shown, and an emptied box means keep. The hub refuses the write to a non-admin whatever the app draws:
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
header with a search field and a sort button (a sheet of the sortable columns; the current column flips
direction), a scrolling row of multi-select filter chips with counts and a Clear chip (a filter with more
than six options is one chip that opens a sheet), then the rows and "N of M · sorted by X".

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

API 3 raises the floor for an app that draws its section title with the kit's `ScreenToolbar`: an older viewer has no such export, so such an app declares `hostApi: 3` and an older viewer refuses it with the "update the app" screen instead of crashing at render. The ids a plugin may require are unchanged.
