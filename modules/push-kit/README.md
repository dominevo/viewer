# push-kit

Config-driven iOS notification stack (planning#957). No app id, team id or
product name lives in Swift: the plugin writes `PushKit*` Info.plist keys from
its props and `PushKitConfig` reads them (and refuses to run without them).

- `ios/Core` pure Swift, `swift test` in `ios/`. Compiled into the app pod and the extension.
- `ios/ServiceExtension` the notification service extension (decrypt, media, buttons, communication style).
- `ios/Module` + `src/` the Expo module: `writeRegistration`, `clearRegistration`, `readDecryptionFailure`.
- `plugin/` the config plugin (extension target, App Group, keychain group, entitlements). Props are set per variant in `app.config.ts`.
- `scripts/simulator-push.mjs` debug-only end-to-end check on a simulator.

Rules worth knowing:

- `keychain-access-groups` replaces the implicit default group. The plugin keeps the app's own group first; reordering it makes every secure-store item unreadable.
- The extension only reads the keychain; tokens are written by the app.
- Changing the extension needs a native build, never an OTA (bump `runtimeVersion` with the release).
- The fixture key (`ios/Tests/Fixtures/TEST-ONLY-*`) is read by the extension only in a simulator Debug build.
