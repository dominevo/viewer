# AGENTS.md

Guidance for coding agents working in this repository. `CLAUDE.md` is a one-line `@AGENTS.md` import for Claude Code; edit only this file.

## UI work

<!-- dominevo-ui-pointer:begin — written by `node scripts/ui/cli.mjs pointers`; edit the generator, not this block -->
**UI work here** (a screen, sheet, row, the embed player): follow the `dominevo-ui` then `dominevo-ui-viewer` skills. They live in the server repository — `../.claude/skills/dominevo-ui/SKILL.md` and `../.claude/skills/dominevo-ui-viewer/SKILL.md` when this repo is its `dominevo/` submodule, else https://github.com/dominevo/server/blob/main/.claude/skills/dominevo-ui-viewer/SKILL.md — with the rules in `docs/ui/viewer.md` there.

- **Layout changes are co-designed with the operator: ask before restructuring a screen.**
- Search before building: `npm run ui:find -- "<need>"`, `npm run ui:show -- <Name>`, `npm run ui:tokens`.
- Colours only from `src/theme/tokens.ts` via `useTheme().colors`; no hex or named colours, no raw `Modal` (→ `SheetModal`), no `Alert.alert` (→ `useConfirm`).
- Every user-facing string is `t(…)` with a key in `locales/en.json` AND `locales/it.json`.
- Done = `npm run ui:check -- <files>` with 0 new findings, **`npm run verify:push` GREEN** (same gates as TypeScript Check: ts-check + test:v2 + embed when touched), and the screen seen on a simulator and the web build (≈390 px and desktop), dark and light.
- **Before every commit (and before push) — `npm run verify:push` GREEN.** It grades the changed set against `origin/main` (working tree included). A single green vitest file is NOT the CI gate.
<!-- dominevo-ui-pointer:end -->

## Shipping a release

**Shipping a release** (OTA `release:ota:*`, `release:native:*`, a version bump, the hub bundle, the submodule pin): load `.claude/skills/dominevo-viewer-release/SKILL.md` first.

- **Write the `src/app/whats-new.ts` entry FIRST** — one short line per change, en + it, under 90 characters. The ship scripts run `scripts/lib/check-whats-new.js` and refuse to bump without it.
- Check viewer CI (`gh run list --repo dominevo/viewer`) before shipping; a red CI does not stop an OTA.
- `runtimeVersion` stays fixed on an OTA and moves only on a native release.

## Project Overview

Dominevo Viewer is the universal client (iOS, Android, Web/PWA) for the Dominevo hub, built with Expo ~54 / React Native 0.81.5 / React 19 / TypeScript 5.9. It talks to the hub exclusively over the `@dominevo/sdk` tRPC client and owns the WebRTC embed player used by native, web, and external iframe integrations.

`src/` is the live app (renamed from `srcV2` on 2026-07-17; the legacy multi-backend app that previously lived in `src/` — adapters for an external hub and a separate NVR, sharedRtcConnection, SQLite/IndexedDB layer — was deleted the same day; recover it from git history if ever needed).

## Common Commands

### Development
```bash
npm run start:dev          # Start with expo-dev-client (required for WebRTC)
npm run web                # Start web platform
npm run run:ios            # Build and run on iOS simulator
npm run run:android        # Build and run on Android emulator/device
```

### Code Quality & Tests
```bash
npm run verify:push        # BEFORE every commit/push — TypeScript Check gates on the changed set + ui:check
npm run ts-check           # guards + tsc, resolving @dominevo/* like the APP does (CI runs this)
npx tsc -p tsconfig.workspace.json --noEmit   # same, but against the server SOURCE next door
npm run lint               # ESLint via expo lint
npm run test:v2            # Vitest unit suite (src/**/__tests__/*.spec.ts, scripts/**/__tests__/*.spec.ts)
npm run test:embed         # Browser embed suite (embed/src/**/*.spec.ts)
npm run ui:find -- "<need>"   # kit components for a need (built live from src/components/ui)
npm run ui:show -- <Name>     # one kit export: props, call sites
npm run ui:tokens             # tokens.ts colours, dark / light
npm run ui:check -- <files>   # off-system UI (raw hex, raw Modal, …) — also run by verify:push on changed files
npm run ui:pointers           # regenerate the UI block above + .cursor/rules (ts-check verifies it)
```

**Before every commit (and before push):** `npm run verify:push` must be GREEN.
It mirrors dominevo-server's `verify:push` for this repo: changed files vs
`origin/main` (working tree included) → `ts-check` + full `test:v2` + embed
build when `embed/` moved + `ui:check` on touched UI sources. One green vitest
file is not the CI gate.

### Building & Releases
```bash
npm run build:web          # Export PWA to dist/
npm run sync:embed         # Build web + self-contained OTA embed artifacts
npm run build:orchestrator # LOCAL dev/test only: web build with /viewer base path + copy into addon-pipeline-orchestrator assets (CI builds the shipped bundle)
npm run prebuild:clean     # Regenerate ios/ and android/ from scratch
npm run release:ota:patch   # Bump patch, push, tag ota-<version>; CI signs the hub tarballs + GitHub release, then dispatches viewer-released to dominevo-server (no EAS publish)
npm run release:native:patch  # iOS + Android: bump, push, tag beta-<version>; GitHub-hosted runners build both (no EAS Build) and publish the GitHub release
```

The ship chain for an app change is CI end to end: whats-new entry → `npm run release:ota:patch` → viewer CI signs the hub tarballs and dispatches `viewer-released` → dominevo-server's `viewer-pin.yml` moves the `viewer/` pin, builds the bundle, pushes main and dispatches Publish Packages for the orchestrator → the hub applies it. No `build:orchestrator`, `dominevo deploy` or hand-made pin commit is part of it. Details: `.claude/skills/dominevo-viewer-release/SKILL.md`.

## Architecture

### Path Aliases
- `@/*` maps to `./src/*` (tsconfig only; the codebase uses relative NodeNext-style `.js` import specifiers that point at TS sources — metro strips the `.js` for relative imports inside `src/`)
- `@dominevo/sdk` maps to `../dominevo-server/packages/sdk/src/index.ts`

### Routing (Expo Router)
File-based routing in `app/`. The model: the shell stack (`app/(app)/_layout.tsx`) is the root; each app is a child of it (the Viewer is `(active-app)/(viewer)`, a plugin or web app is a frame drawn by `AppFrames`); General settings and Account are routes of the shell itself, pushed over whichever app is active. Groups add no URL segment.
- `app/index.tsx` — login → redirect into the tab navigator
- `app/(app)/general-settings.tsx`, `app/(app)/account.tsx` — shell routes (also the server's settings page)
- `app/(app)/(active-app)/(viewer)/(tabs)/{cameras,events,grids,settings}.tsx` — main tabs
- `app/(app)/(active-app)/(viewer)/camera/[id].tsx` — single camera live view
- `app/(app)/(active-app)/(viewer)/grid/[id]/index.tsx` + `edit.tsx`, `.../grid/adhoc.tsx` — grids (adhoc via `?devices=`)
- `app/(app)/(active-app)/(viewer)/settings/cameras.tsx` — camera settings
- `app/(app)/(active-app)/(viewer)/rule/new.tsx`, `.../rule/[id]/index.tsx`, `.../rule/[id]/[section].tsx` — notification rule editor: kind picker / summary / one section (memory-only draft in `src/store/nc-rule-draft-store.ts`; hrefs only from `src/navigation/rule-routes.ts`)
- `app/(app)/(active-app)/(viewer)/timelapse-rule/[id].tsx`, `.../summary-rule/[id].tsx` — timelapse and digest editors (`id` = `new` to create). Why routes: D631 in dominevo-server `docs/decisions/`
- `app/embed/` — embedded player routes

### `src/` layout
- `connection/` — ConnectionProvider, SystemController (WS lifecycle), OfflineDebouncer, endpoint discovery/failover
- `data/` — TanStack React Query hooks over the hub tRPC API (cameras, tracks, detections, accessories, snapshots, scrub thumbnails, …)
- `live/` — live view + Viewer-owned embed integration
- `timeline/`, `recording/` — events timeline and recorded playback
- `grid/`, `grid-embed/` — multi-camera grids
- `auth/`, `navigation/`, `screens/`, `components/`, `hooks/`, `store/` (Zustand), `theme/`, `lib/`

### Embed application
- `embed/` owns the browser player, grid, Events, recording and scrub sources.
- `npm run sync:embed` produces `assets/embed/dominevo-embed.html` for native OTA and `public/embed/` for web/iframe use.
- Server-hosted iframe URLs use `/viewer/dominevo/embed/index.html?mode=...`; the Pipeline addon has no embed source or route.

### State & Data
- **Zustand** for client state, **TanStack React Query** for server state (all data comes from the hub tRPC API; no local database)
- **Settings live at TWO levels** (operator decision 2026-10-21), each setting in exactly one, no overrides: **device** (this install: servers, tokens, per-camera/per-grid quality, audio and layout, favourites, debug, caches, the Library pages' filter bars — `src/store/library-filters.ts`, never the picked day — and the screen-dependent half of `settings-store`) and **account** (per user, per hub: stored on the hub, cached here as `<key>@<serverId>`, synced by `src/account/account-settings-sync.ts` in the namespaces `viewer.app` / `viewer.cameras` / `viewer.grids`). A few fields are **ephemeral** (memory only). Every persisted key is declared in `src/store/storage-levels.ts` and every settings field in `src/store/settings-levels.ts` — `storage-levels.spec.ts` fails on an undeclared key. The hub contract is filled in at ONE adapter, `src/account/hub-account-port.ts`; until then the account layer is local-only.
- **Hub calls are typed from the generated caps** (planning#913): `capQuery` / `capMutate` / `capMutateOrThrow` (`src/data/cap-query.ts`) take the tRPC ROUTER KEY (`mediaLibrary`, not `media-library`), a method name, its `z.input`, and answer its `z.output` or `null` (types in `src/data/cap-types.ts`, type-only from `@dominevo/types`). A call that cannot be typed uses the greppable `…Untyped` twin; `scripts/check-cap-query-typed.mjs` (in `ts-check`) ratchets their count against `scripts/cap-query-typed-baseline.json` — it may only go down, and a lowered count must be committed with `--update`. The plugin kit's string-forwarding calls are `…Untyped` too.
- **Cameras and the Shell** (planning#909): Cameras will become a bundle of its own, so the Shell's imports of its files may only go away. `scripts/app-border/line.mjs` says which side a file is on; `scripts/check-app-border.mjs` (in `ts-check`) fails on a new one, `--report` prints the counts.
- **Typed ≠ validated:** hub-supplied data that drives behaviour is still parsed at the boundary (the viewer talks to hubs of other versions; the generated type is a compile-time promise, not a runtime guarantee). The typed output is the parser's INPUT type, the guards stay.
- Streaming: the Viewer-owned embed connects to the hub's WebRTC/API data planes.

## Key Conventions

- **New Architecture** is enabled (`newArchEnabled: true`); React Compiler enabled (experimental)
- **expo-dev-client** is required for development — Expo Go won't work (native modules: WebRTC, react-native-video)
- After changing `app.config.ts` or plugins, run `npm run prebuild:clean` and rebuild
- Open iOS project via **dominevo.xcworkspace**, not .xcodeproj
- i18n: English + Italian (`locales/en.json`, `locales/it.json`) via i18next + react-i18next
  - `npm run check:i18n` (in `ts-check`) refuses hard-coded user-visible text in `src/` and `app/`, a `t()` / `…Key:` key missing in either locale, and the two locales drifting apart (keys, empty values, `{{placeholders}}`). Text that reads the same in every language goes in its `PINNED_TEXT`; anything else that must stay carries `// i18n-ok: <reason>` (a transport/diagnostic module: `// i18n-ok-file: <reason>`). `--list` prints every finding.
- CI runs `npm run ts-check` on every push/PR to main
- **This checkout can see types it does not declare, because it usually lives
  INSIDE dominevo-server.** Two separate leaks, and only one is closed:
  - `@dominevo/*` — **CLOSED.** `tsconfig.json` now resolves them from
    `node_modules`, the PUBLISHED packages, exactly as metro, vitest and CI do.
    The old default mapped them to `../dominevo-server/packages/*/src`, so
    anything written in the workspace and not yet published type-checked green
    and threw on first evaluation. To develop a server type and its consumer
    here together, use **`tsconfig.workspace.json`** by name — and when the
    plain `ts-check` then goes red on that symbol, the answer is to publish the
    server package, never to re-point the alias.
  - `@types/*` — **STILL OPEN.** TypeScript finds them for an explicit import
    by walking `node_modules` upwards, and nothing in a tsconfig stops that
    (`typeRoots` governs ambient globals, not import resolution — measured
    2026-09-16). `@types/react-dom` was borrowed that way and CI went red on a
    commit that was clean locally. Every `@types/*` an import needs must be in
    THIS `package.json`; CI catches a miss because it checks the repo
    standalone, and that remains the only thing that does.
- **Values from `@dominevo/types` come from `@dominevo/types/client`** (or
  `/enums`); the bare entry is for `import type` only. The bare entry is the
  whole ~2.7 MB barrel and Metro does not tree-shake it. Enforced by
  `scripts/check-types-client-imports.mjs` (in `ts-check`), ESLint and
  `src/__tests__/types-client-entry.spec.ts`; specs are exempt. A value missing
  from `/client` is added to `packages/types/src/client.ts` in dominevo-server
  and published — never imported from the root.
- **Device icons and colours on every native surface (Watch, NCE, widgets,
  complications) come ONLY from generated files** — `CatalogIcons.generated.swift`
  through `CatalogGlyph`, `Palette.generated.swift` from `src/theme/tokens.ts`.
  Never a hand-written SF Symbol name or system colour; a gap is fixed in the
  generator (`npm run gen:catalog-icons`, `npm run gen:native-palette`), never
  patched in Swift/Kotlin, and never by editing a `.generated.*` file. (planning#1373)
- Custom native modules: `modules/dominevo-webrtc-audio/`, `plugins/withAudioSessionControl`, `plugins/withNativeLogCapture`
