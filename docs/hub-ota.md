# Updates from the hub (planning#821)

The app always takes JS updates from its active hub instead of EAS; there is no
setting. With debug mode on, Settings → Advanced → Diagnostics shows a read-only
line with the update source, the launch kind, the update id and the runtime.

## How it works

- With a usable hub: `Updates.setUpdateURLAndRequestHeadersOverride({ updateUrl:
  <hub>/viewer/dominevo/_updates/manifest, requestHeaders })`, then a check.
  Rules in `src/app/hub-updates.ts`, native call in `hub-updates-native.ts`,
  applied by `HubUpdatesBridge`. The override is stored natively and survives
  relaunches and store upgrades.
- Without a usable hub (none selected, or an address that cannot serve a
  manifest): `setUpdateURLAndRequestHeadersOverride(null)`, and EAS answers.
- Every update is signed (RSA-SHA256, keyid `main`). The binary embeds the public
  certificate `certs/certificate.pem` and refuses an unsigned or wrongly signed
  update, from EAS or from a hub alike. The private key exists only in the GitHub
  environment `ota-signing` (secret `OTA_SIGNING_PRIVATE_KEY`) plus an offline backup.
- One scope key (`plugins/withFixedUpdatesScopeKey.js`) for EAS and every hub:
  the newest `createdAt` wins across sources.

## Brick risk, and the way back

`Updates.setUpdateURLAndRequestHeadersOverride` throws unless the build sets
`disableAntiBrickingMeasures`. Stock expo-updates then also sets
`hasEmbeddedUpdate = false` while an override is saved: the embedded bundle stops
being a fallback and `rollBackToEmbedded` is refused. `patches/expo-updates+*.patch`
removes that: the embedded bundle stays the floor, with or without an override.

What remains:

- A hub update that crashes at launch: expo-updates error recovery falls back to
  the previous update or the embedded bundle; the app opens.
- A hub that is down or answers 204: the app keeps what it has.
- A bad update everywhere: publish a signed `rollBackToEmbedded` directive.
- An update signed with the wrong key: refused, the app keeps running.
- A key rotation needs a native release (the certificate is baked in).
- Without an active hub the app is back on EAS; no reinstall is needed.

## Release

The native release carries this (new binary). Installs on the old runtime cannot
use the override (their binary has no `disableAntiBrickingMeasures`): they keep
getting EAS updates until they take the store update. From the first native
release on, EVERY update for its runtime must be signed:
`.github/workflows/ota-release.yml` signs the EAS update and builds the hub
tarballs with `scripts/build-hub-update.mjs`.

Tarball `ota-<version>-<platform>.tar.gz` (attached to the `ota-<version>` release):

```
manifest.json   signed bytes, served verbatim by the hub
manifest.sig    base64 RSA-SHA256 of manifest.json
assets/<key>    every file the manifest names, key = md5 hex
```

The hub answers `multipart/mixed` with the manifest part and
`expo-signature: sig="<manifest.sig>", keyid="main", alg="rsa-v1_5-sha256"`.
Asset urls are relative (`assets/<key>`), resolved against the manifest URL.

## Tracks: beta and stable (planning#1209)

Each install sends its track to the hub (only on the hub path: with no usable hub EAS answers, and the Update row and the switch are hidden) as the `expo-channel-name` header, `beta` or `stable` (anything else a hub reads as stable). The track is the user's "Beta updates" switch in Settings → About & updates (off by default), else the build's `extra.updatesTrack`, else stable (`src/app/update-track.ts`). An OTA release lands on beta; `npm run release:ota:promote` dispatches `viewer-pin.yml` with `promote=true` to copy beta to stable byte for byte. It takes no tag, and runs only on the operator's OK.

The same switch chooses the build of every app the hub serves (planning#909, `src/apps/build-choice.ts`). On: the newer of an app's stable build and its `beta`, and a build this binary cannot run (`hostApi`, `nativeModules`) or that does not work on this phone steps aside for the other track. Off: a beta is not shown, fetched or mentioned, and a stable build that cannot run leaves the copy on the phone in place. A change of build applies when the app next starts, never to an open app.

Since the version after 0.1.239 a phone keeps the copies of an app under the app's name instead of its file's, and moves the ones it finds at the first start. An OLDER version of this app (0.1.238, 0.1.239) does not find them there, so after going back to one it downloads its apps again and needs the hub for that. Coming forward again, the newer copy of the two opens.
