---
name: dominevo-viewer-release
description: Use when shipping the Dominevo viewer — an OTA (`npm run release:ota:patch`), a native iOS/Android store release (`release:native:*`), a version bump, the hub web bundle (built by CI), or advancing the `dominevo/` submodule pin in dominevo-server. Also for red viewer CI, native build failures (GitHub-hosted runners), rotted patch-package patches, and the what's-new release notes.
---

# Shipping the Dominevo viewer

The viewer is github.com/dominevo/viewer, consumed by dominevo-server as the
`dominevo/` git submodule. One bundle reaches the operator three ways: the phone
(a hub OTA or a store binary), the browser and desktop shell (the web bundle the
hub serves at `/viewer/dominevo/`), and dominevo-server's record of which viewer
is current (the submodule pin plus the committed web bundle). Ship all three.

## 0. `verify:push` GREEN, then check CI

**Before every commit that will ship (and before `release:ota:patch`)** — in the
viewer checkout:

```bash
npm run verify:push          # GREEN — same gates as TypeScript Check + ui:check
```

It takes the changed set (merge-base with `origin/main` + working tree) and
runs `ts-check`, full `test:v2`, native-deps when lock/config moved, embed
build when `embed/` moved, and `ui:check` on touched UI files. A single green
vitest file is not enough — that is how wiring-spec drift reached OTA.

A red typecheck CI does not block `release:ota:patch` — the OTA goes out regardless, and a
broken build rides along for days. Before shipping, still look at CI:

```bash
gh run list --repo dominevo/viewer --limit 5
gh run view <id> --repo dominevo/viewer --log-failed | tail -40
```

The job is called `TypeScript Check` (`.github/workflows/typecheck.yml`: Node 24,
`npm ci`, `npm run ts-check`, `npm run test:v2`, embed build) and it often dies
in **`npm ci`**, before `tsc` runs. Read the failing step, not the job name.
Nobody runs `npm ci` locally, so anything only a clean install exercises is
visible only in CI — the three known members of that class are below (patch
rot, `@types` upward resolution, lockfile desync). After pushing a fix, watch
the run to its end.

## 1. Write the what's-new entry FIRST

`src/app/whats-new.ts`, at the TOP of `WHATS_NEW`, for the version the ship
script is about to write (current `package.json` version + the bump):

- one line per change, naming WHAT is fixed or new — never why, how, the
  trade-off or the incident;
- **under 90 characters, never over 140**; English AND Italian, same brevity;
- `date` = ISO date of the ship.

```
✅ 'Live view no longer stops after two hours of watching.'
❌ 'Clips start faster. When a camera's list comes up, the hub now fetches its
    newest few clips in the background, so the first ones you open are …'
```

**Enforced:** `scripts/release-ota.js` and
`scripts/release-native.js` run `scripts/lib/check-whats-new.js` before any
bump, and abort with no file, git or EAS side effect when the entry is missing,
not first, lacks `en` or `it`, or has a line over 140 characters. Check it
yourself before shipping:

```bash
node scripts/lib/check-whats-new.js            # next patch (minor|major also accepted)
node scripts/lib/check-whats-new.js --version 1.2.3
```

`--skip-whats-new` on a ship script bypasses it (loudly) — for an emergency
only; the CI spec `src/app/__tests__/whats-new.spec.ts` will then go red on the
shipped version until the entry is added. Commit the entry before shipping:
`release-ota.js` commits only the version/lockfile/embed files.

## 2. The ship chain (OTA)

The whole chain is CI, end to end. There is no manual step in dominevo-server.

```bash
# in the viewer checkout (clean, on main, up to date) — the only command you run
npm run release:ota:patch       # gates → bump → lockfile sync → sync:embed → commit + push → tag ota-<version>
```

1. **Viewer CI (`.github/workflows/ota-release.yml`, in dominevo/viewer).** The
   `ota-<version>` tag checks the tag against `package.json`, runs `expo export`
   for iOS and Android (reading the production environment with
   `eas env:exec production`; nothing is published to EAS), builds and signs one
   hub tarball per platform, verifies each signature, and creates GitHub release
   `ota-<version>` (title "Dominevo update <version> (OTA)", NOT latest — latest
   stays the native APK release). Notes come from `scripts/lib/release-notes.js ota`.
   As its last step it sends `repository_dispatch` `viewer-released` (tag, version,
   sha) to dominevo-server.
2. **Server CI (`.github/workflows/viewer-pin.yml`, in dominevo-server).** Triggered
   by that dispatch, it moves the `viewer/` submodule pin to the tag, builds the web
   bundle into `packages/addon-pipeline-orchestrator/assets/viewer` (and the desktop
   bundle), stages the native OTA bundles from the release, writes the changelog
   line, pushes to main, and dispatches Publish Packages with `scope=forced` for
   `@dominevo/addon-pipeline-orchestrator`.
3. **The hub applies it.** The hub's auto-updater or `addons.updatePackage` installs
   the published orchestrator package. A manual `dominevo deploy` of that package is
   refused by the hub ("Payload Too Large", the package is about 60 MB) — do not try.

Watch the two runs: `gh run list --workflow ota-release.yml` in the viewer repo, then
`gh run list --workflow viewer-pin.yml` in dominevo-server. Re-run the OTA by hand with
`gh workflow run ota-release.yml -f tag=ota-<version>`; re-run the pin with
`gh workflow run viewer-pin.yml -f tag=ota-<version>` (idempotent: a pin already at the
tag exits green).

- `release-ota.js` refuses a checkout behind its upstream (an OTA bundles the working
  tree — a stale tree is a rollback for every device). `--allow-stale` is for a
  deliberate hotfix from an older tree.
- `build:orchestrator` is a LOCAL dev and test tool only: it builds the web bundle with
  the `/viewer` base path and copies it into the orchestrator assets, stamping
  `.viewer-version`. The shipped bundle is the one viewer-pin.yml builds. Do not commit
  its output by hand; a local copy is overwritten by the next pin.
- dominevo-server `node scripts/ship-viewer.mjs --check` is the read-only agreement
  check: OTA, bundle and pin must match what the hub serves. Run it after a
  `viewer-pin.yml` run to confirm; it changes nothing. Running it with no argument
  prints the release flow.

## 3. runtimeVersion: OTA vs native release

`app.config.ts` derives `version` from `package.json`; `runtimeVersion` is a
literal on purpose — it is the OTA compatibility pin.

- **OTA** (`release:ota:patch|minor|major`, JS/assets only): bumps `package.json`
  only; `runtimeVersion` stays FIXED. An OTA reaches only installs whose
  `runtimeVersion` matches.
- **Native release** — ONE command for both platforms, `npm run
  release:native:patch|minor|major` (native code, native deps, plugins or
  `app.config.ts`). Gate (what's-new, EAS project, App Store app id, tag free on
  origin) first, then it bumps `package.json` version, `runtimeVersion`, iOS
  `buildNumber` and Android `versionCode` together, writes
  `public/native-release.json` (served by the hub once viewer-pin.yml has built the
  bundle), syncs the lockfile, commits, pushes and pushes tag
  `beta-<version>`. Nothing is built locally; on failure `app.config.ts` is
  restored from `.backup`.
  - The tag starts `.github/workflows/native-beta-release.yml`, with NO EAS
    Build (planning#1203). Job `android` (ubuntu: `expo
    prebuild -p android`, JDK 17, `./gradlew :app:assembleRelease`, signed by
    `plugins/withAndroidReleaseSigning.js` from the keystore secrets, uploads
    `dominevo-beta.apk`). iOS is built on our own Mac with the iOS 27 SDK
    (planning#1286): job `ios-mac` starts `ios-build.yml` for the tag and waits.
    When no Mac takes it in 15 minutes, or it fails before the upload, job `ios`
    builds on a hosted machine (macos-26, Xcode 26). When the upload may have
    started, `ios-mac` is red and nothing else builds: look in App Store Connect
    first, a build number is accepted once. Both builds do the same: `expo prebuild -p ios`,
    `pod install`, `xcodebuild archive` + `-exportArchive` with automatic
    signing through the App Store Connect API key, `xcrun altool --upload-app`
    to TestFlight; the app and both push-kit extensions, service and content,
    are signed automatically). Then job `release` creates ONE GitHub release
    `beta-<version>` with `dominevo-beta.apk` and notes from
    `scripts/lib/release-notes.js`: install text, the `en` what's-new lines and
    the TestFlight build line. If iOS fails the release still publishes the APK
    and says iOS did not complete.
  - Secrets (repo, names only): Android `ANDROID_KEYSTORE_BASE64`,
    `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`;
    iOS `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8_BASE64`; release
    `SERVER_DISPATCH_TOKEN`. The Apple team id comes from `eas.json`
    `submit.production.ios.appleTeamId`.
  - Operator steps, once: (1) App Store Connect, Users and Access, Integrations,
    create an API key with the **Admin** role (only Admin can create the cloud-managed distribution certificate); store the key id, the issuer id
    and the `.p8` (base64, one line) as the three `ASC_*` secrets. (2) Download
    the existing Android upload keystore with `eas credentials` (Android,
    production, "Download existing keystore"), keep the alias and passwords it
    prints, and store them with the base64 keystore as the four `ANDROID_*`
    secrets. Never paste a value into a file, a log or a chat. (3) Run
    `eas env:list production` (names only) and confirm nothing beyond
    `APP_VARIANT` / `EXPO_PUBLIC_*` that the workflow sets is needed by the build.
  - Prove iOS signing before a real tag: `gh workflow run native-beta-release.yml
    -f tag=beta-<existing version>` is a DRY RUN by default (iOS archive + export
    only; no Android, TestFlight, release or server dispatch). A real re-run
    needs `-f dry_run=false`. Add `-f ios_builder=hosted` to leave the Mac out.
  - The workflow refuses a tag that differs from `package.json`. Re-run by hand:
    `gh workflow run native-beta-release.yml -f tag=beta-<version> -f dry_run=false` (the tag must
    exist); an existing release gets the APK replaced (`--clobber`).
- Never bump `runtimeVersion` in an OTA; always in a native release. Usual
  cadence: one store build, then OTA patches until the next native change.

## 4. Build gotchas

- **Node is pinned to 24.17.0** in `native-beta-release.yml` (`NODE_VERSION`), `.nvmrc` = 24,
  and the other CI uses Node 24. npm 10 and npm 11 place some transitive deps differently,
  so a lockfile written by one fails `npm ci` under the other ("Missing: ws@…
  from lock file"). Change the Node pin only together: `native-beta-release.yml`, `.nvmrc`,
  `typecheck.yml`, and a lockfile regenerated with the matching npm.
- **Lockfile sync on bump.** The lockfile's root `version` must follow
  `package.json` or CI `npm ci` fails. All three ship scripts run
  `npm install --package-lock-only` after the bump and commit `package-lock.json`.
- **`eas-cli` is not part of a release.** Only the OTA workflow still uses it,
  for `eas env:exec production` (the EAS-held production environment variables).
- **Diagnose a failed native build:** open the failed job of the
  `native-beta-release.yml` run (`gh run view <id> --log-failed`). iOS: the
  archive and export tails are in the job log; a signing error names the target
  (app, or one of the two push-kit extensions) and the profile it could not make.
  Re-run with `gh workflow run native-beta-release.yml -f tag=beta-<version> -f dry_run=false`.

## 5. patch-package rot

`postinstall` runs `patch-package` on `patches/` (currently
`react-native-webrtc+124.0.7.patch`). A patch is pinned to the version it was
cut from; when the dependency moves, `patch-package` refuses it and `npm ci`
fails. Before deleting a rotted patch, prove the fix is upstream — from the
REGISTRY, not `node_modules` (which may itself be patched):

```bash
cd "$(mktemp -d)" && npm pack <pkg>@<installed-version> && tar -xzf *.tgz
grep -c "<a symbol from the patch body>" package/<file>
```

Present: `git rm` the patch. Absent: the behaviour has been silently missing
since the bump — re-cut the patch against the installed version and say so.

## 6. The `@types` upward-resolution trap

This checkout usually lives inside dominevo-server, and TypeScript resolves an
explicit import's `@types/*` by walking `node_modules` upwards — no tsconfig
setting stops it (`typeRoots` governs ambient globals only). Local `ts-check`
can be green on a package the viewer does not declare; CI, which checks the
repo standalone, goes red. Every `@types/*` an import needs must be in THIS
`package.json`. (`@dominevo/*` is already closed: `tsconfig.json` resolves the
published packages; `tsconfig.workspace.json` is the deliberate opt-in to the
server source.)

## 7. Web base path

`npm run build:web` exports a static SPA to `dist/`.
`EXPO_PUBLIC_WEB_BASE_PATH=/viewer` makes `app.config.ts` set
`experiments.baseUrl` to `/viewer/dominevo`, so every asset URL matches the
hub mount; a build without it renders blank under the hub. The shipped hub bundle
is built by viewer-pin.yml, which sets it; `npm run build:orchestrator` sets it too
for a local run. (`build:ha-addon`
and `build:web:embedded` are legacy targets from the pre-hub app; they are not
part of the ship chain.)

## Before you call it shipped

- Viewer CI green on the commit you shipped (watched, not assumed).
- `node scripts/lib/check-whats-new.js --version <shipped>` passes.
- The `ota-<version>` GitHub release carries both platform tarballs.
- The `viewer-pin.yml` run in dominevo-server for that tag is green, and its
  Publish Packages run for `@dominevo/addon-pipeline-orchestrator` is green.
- The hub serves the new `.viewer-version` and the pin in dominevo-server matches the
  tag (`node scripts/ship-viewer.mjs --check` in dominevo-server, read-only).
  Nothing is committed by hand to finish the chain.
