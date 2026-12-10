# push-kit

Config-driven iOS notification stack (planning#957). No app id, team id or
product name lives in Swift: the plugin writes `PushKit*` Info.plist keys from
its props and `PushKitConfig` reads them (and refuses to run without them).

- `ios/Core` pure Swift, `swift test` in `ios/`. Compiled into the app pod and the extension.
- `ios/ServiceExtension` the notification service extension (decrypt, media, buttons, communication style).
- `ios/ContentExtension` the notification content extension (`MediaView`, `ActionBar`, the view controller): media the service extension saved, and the buttons of the notification being shown.
- `ios/Module` + `src/` the Expo module: `writeRegistration`, `clearRegistration`, `readDecryptionFailure`, `consumePendingIntent`; plus the app-side `NotificationDelegate`.
- `plugin/` the config plugin (both extension targets, App Group, keychain group, entitlements). Props are set per variant in `app.config.ts`.
- `scripts/simulator-push.mjs` debug-only: seals a payload with the fixture key and `simctl push`es it. Observed 2026-12-10 (Xcode 26.6, iOS 18.5 and 26.5 simulators): `simctl push` does not launch the service extension, so the alert stays the neutral one; the extensions are tested on a device with a TestFlight build.

Rules worth knowing:

- `keychain-access-groups` replaces the implicit default group. The plugin keeps the app's own group first; reordering it makes every secure-store item unreadable.
- The extension only reads the keychain; tokens are written by the app.
- Changing the extension needs a native build, never an OTA (bump `runtimeVersion` with the release).
- The fixture key (`ios/Tests/Fixtures/TEST-ONLY-*`) is read by the extension only in a simulator Debug build.

## Actions and taps

- `ActionExecutor` (Core) runs a button in whichever process got the tap. The completion handed back to the system runs only AFTER the work finished: the content extension is torn down the moment it is called. A `BACKGROUND_CALL` is the signed URL and nothing else (no token, no JSON content type on an empty body).
- Navigation (`NAVIGATE`, `OPEN_NOTIFICATION`, a plain tap) stores a pending intent (URL, notification id, time; 120 s life) in the shared store and forwards the response to the app. JS reads it once with `consumePendingIntent()` (`src/notifications/response-routing.ts`) and routes it through `applyIncomingLink` only for the app's own host or scheme; any other URL is opened externally.
- `authenticationRequired` is the category option the OS enforces (device unlocked); nothing re-checks it.
- Buttons are resolved from the tapped notification's own `userInfo` (`pushKitButtons`), never from the shared category, which only holds the last notification's buttons. `SNOOZE` and `POSTPONE` are not run here.
- The app-side delegate rides `NotificationCenterManager.addDelegate` (expo-notifications 58.1.11). Verified in its source: delegates are called in registration order, synchronously on the main thread; a response that arrived before any delegate is replayed to a delegate when it is added; the manager calls the system completion handler itself right after the loop (so the delegate holds a background task for the request) and DROPS the stored response if any delegate returns `true` (so ours always returns `false`, or the JS emitter registering later would never see a cold-start tap). Ordering against the emitter is not relied on: JS reads the intent on demand.

An intent with no response to match is dropped on purpose: every writer (the extension, the app delegate) acts on a response, and expo-notifications replays that response on launch, so a real launch always has one; an intent without it is stale. The extension writes the intent under the request identifier iOS delivers to the app and marks the action handled, so the app's own copy of the forwarded response does not overwrite it. A `hub=` on a tap link survives only when it names a hub already saved in the app; otherwise it is dropped, so a payload can never reach the add-hub login.

## Live attachment

A `LIVE:<https url>` attachment is a hub web page (live camera view over WebRTC), not bytes: the service extension never downloads it and applies no byte cap. Keeping the page watch-only is the hub page's job; the extension does not enforce it (it only denies capture prompts and new windows). The service extension validates the URL (`AttachmentPolicy.liveURL`, https only) and hands it to the content extension in `userInfo[pushKitLiveURL]` (`LiveHandOver`). The still image under the page is the first `IMAGE`/`GIF` attachment, never a video; with no still, a failed load collapses the stage. The content extension hosts the page in a 16:9 `WKWebView` (inline playback, non-persistent data store, navigation limited to the page's own origin), shows the still until the page has loaded, falls back to it if the load fails, and tears the web view down once the notification has closed. A native build is needed (no OTA).

**Security:** after the hand-over the LIVE URL is NOT sealed. It sits in clear text in the notification's `userInfo`, so it must carry only a short-lived, single-purpose grant, never a long-lived token.

The `--live` flag adds a LIVE attachment to the sealed payload. A `simctl push` does not run the service extension (see above), so on a simulator this only checks delivery; the view itself is checked on a device (long press the notification to open the content extension):

```bash
node modules/push-kit/scripts/simulator-push.mjs --live "https://hub.example.com/embed/live?camera=1"
```

## Ring (SPIKE, planning#972)

A doorbell press shown as an incoming call. Off unless the plugin prop `ring: true` is set (the app config sets it for non-production variants only). Design, limits and plan: `docs/spikes/972-call-system.md`.

- `ios/Core/RingPayload.swift` the wire shape (`ring: { v, op, cid, dev, nam?, hub?, exp?, rsn? }`, sealed or clear), the call id derived from the event id, and the answered-call record. Pure, `swift test`.
- `ios/Module/RingCallCenter.swift` the call-push registry and the system call provider. It starts from `RingAppDelegateSubscriber` at launch, never from JS. EVERY call push is reported as a call before its handler returns, including one that cannot be read, is expired or cancels an unknown ring (reported, then ended).
- `android/` the call-style notification with a full-screen intent (`RingNotifier`, `RingActivity`), Decline / Hang up (`RingActionReceiver`) and the microphone foreground service (`RingTalkService`). There is no push transport on Android yet: a ring is shown by `simulateRing` only.
- `src/index.ts` `voipToken`, `consumeAnsweredRing`, `onRingEvent`, `endRingCall`, `simulateRing`, and the Android-only talk-service and full-screen-intent calls. All no-ops without the native module.
