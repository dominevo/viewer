# Plugin host API (version 1)

The contract between the viewer shell and an addon that ships a React Native app (planning#908).
A change here that is not backwards compatible raises `HOST_API` (`src/plugins/host-registry.ts`).

## App entry

`apps.listApps` entry: `{ kind: 'rn-plugin', native, web, hostApi, version }`. `native` / `web` are asset
paths served at `/api/addon-assets/<addonId>/<path>`; `version` is the cache key (a new version is
fetched once, then read from disk / the Cache API). A `hostApi` above the app's own is refused with an
"update the app" screen, before any download.

## Bundle

Plain JS source, evaluated as `new Function('require', 'module', 'exports', source)`. It sets
`module.exports.default` (the root component) and `module.exports.hostApi` (a number, `<= 1` here).
Root props: `{ appId: string, initialPath: string }`. The root is mounted inside
`NavigationIndependentTree`: it brings its own navigator.

`require(id)` returns the host's module, or throws
`Error("module <id> is not provided by this app (host API 1)")`. Provided ids: `react`,
`react-native`, `react-native-video`, `expo-image`, `react-native-safe-area-context`,
`expo-linear-gradient`, `@tanstack/react-query` (the app's own client), `@react-navigation/native`,
`@react-navigation/native-stack`, `@dominevo/viewer-kit`.

## `@dominevo/viewer-kit` v1

```ts
useKitTheme(): { mode: 'dark' | 'light'; colors: ColorTokens; spacing; radius; typography }
useCapQuery(cap: string, method: string, input?: object, opts?: { enabled?: boolean; staleTimeMs?: number; refetchIntervalMs?: number }): UseQueryResult<unknown>
  // data is null when the hub has no such cap/method; a failed call is the query error
useCapMutation(cap: string, method: string): UseMutationResult<unknown, Error, Record<string, unknown>>
useHubUrl(): (path: string) => string                       // absolute URL on the connected hub
useAuthHeaders(): (url: string) => Record<string, string> | undefined   // for Image / Video `source.headers`
Icon(props: { name: string; size?: number; color?: string })   // icon-catalog key, e.g. 'film'
haptics: { tap(): void; action(): void; detent(): void; result(success: boolean): void }
EmptyState(props: { title: string; body?: string; icon?: string; action?: { label; onPress }; tone?: 'neutral' | 'danger' })
SkeletonBox(props: { style? })
SheetModal(props)  SheetHeader(props)  PickerSheet(props)   // the viewer's own props
MenuRow(props: { label: string; onPress: () => void; icon?: string; destructive?; selected?; disabled? })
useConfirm(): (o: { title; message?; confirmLabel?; cancelLabel?; destructive? }) => Promise<boolean>
ScreenHeader(props)                                          // the viewer's own props
useT(): (key: string, fallback: string) => string
useHostBack(handler: () => boolean): void                    // optional: answers the shell strip's Back; true = went back inside the plugin, false = leave the app
logger: { debug | info | warn | error }(scope: string, message: string, data?: unknown)
```

The shell draws the strip above the plugin (app name, Back, reload) and removes the top safe-area
inset from what the plugin sees, so a plugin must not pad the top again. `useHostBack` is an
addition to host API 1: a bundle that never calls it keeps working and its Back leaves the app.

`icon` on `EmptyState` / `MenuRow` is an app glyph name (the set the app drawer knows); `Icon` takes
the full catalog. A plugin that needs a native module the binary does not contain cannot be loaded:
the registry is the whole surface.

## Trust

A plugin runs with the app's full privileges. Only first-party or signed addons may ship one, and the
hub admin installs it.
