# push-kit

Config-driven iOS notification stack (planning#957). No app id, team id or
product name lives in Swift: the plugin writes `PushKit*` Info.plist keys from
its props and `PushKitConfig` reads them (and refuses to run without them).

- `ios/Core` pure Swift, `swift test` in `ios/`. Compiled into the app pod and the extension.
- `ios/ServiceExtension` the notification service extension (decrypt, media, buttons, communication style).
- `ios/ContentExtension` the notification content extension (`MediaView`, `ActionBar`, the view controller): media the service extension saved, and the buttons of the notification being shown.
- `ios/Watch/WatchContentLoader.swift` and `WatchContentView.swift` draw the same `content/<dlv>` tree in the watch's long look and notification page, with the engine view of `ios/WidgetViews`. The call names the `.controls` plane: on the default one a refused `scope` would unpair the watch. When the read starts, is retried and is dropped is `ios/WatchCore/WatchContentRead.swift`. A content that asks a question is not drawn there.
- `ios/Module` + `src/` the Expo module (every key and registration call names the server it is for, `hubKey`): `writeRegistration`, `clearRegistration`, `readDecryptionFailure`, `consumePendingIntent`; plus the app-side `NotificationDelegate`.
- `plugin/` the config plugin (both extension targets, App Group, keychain group, entitlements). Props are set per variant in `app.config.ts`.
- `scripts/simulator-push.mjs` debug-only: seals a payload with the fixture key and `simctl push`es it. Observed 2026-12-10 (Xcode 26.6, iOS 18.5 and 26.5 simulators): `simctl push` does not launch the service extension, so the alert stays the neutral one; the extensions are tested on a device with a TestFlight build.

Rules worth knowing:

- `keychain-access-groups` replaces the implicit default group. The plugin keeps the app's own group first; reordering it makes every secure-store item unreadable.
- The extension only reads the keychain; tokens are written by the app.
- Changing the extension needs a native build, never an OTA (bump `runtimeVersion` with the release).
- The fixture key (`ios/Tests/Fixtures/TEST-ONLY-*`) is read by the extension only in a simulator Debug build.

## Actions and taps

- Hub calls from an extension (planning#1285): a push carries RELATIVE hub paths (`more` = `push/delivery/<dlv>`, media `IMAGE|GIF|VIDEO|AUDIO:artifact:<id>`, `LIVE_GRANT:live/<dlv>`, `CONTROLS_GRANT:controls/<dlv>`, rule button `{t:'RULE', c}` posted to `action/<dlv>/<c>`; `<dlv>` is the hub's opaque `dlv_` reference, also the push's `n`, and any other name is never sent). `HubRoute` builds every request: https only, the registered hub endpoint as base, the device credential in `Authorization: Bearer` and never in a URL. `HubRefusal` maps the answer (404/410 gone, 401 credential reason, other); a 4xx is never retried, and a gone media or live shows "No longer available". Every hub 401 acts on the credential slot through ONE mapping (`HubRefusal.slotAction`: `revoked` marks the slot revoked, `expired` drops the copy, `rotated` marks it expired, `scope` and unknown leave it alone), applied to the token that was refused: the full-payload fetch, rule buttons, the live grant, media downloads (both extensions) and the bucket image all report through the slot's `RegistrationStore.credentialRefused()` handler.
- `ActionExecutor` (Core) runs a button in whichever process got the tap. The completion handed back to the system runs only AFTER the work finished: the content extension is torn down the moment it is called. A `BACKGROUND_CALL` is the signed URL and nothing else (no token, no JSON content type on an empty body).
- Navigation (`NAVIGATE`, `OPEN_NOTIFICATION`, a plain tap) stores a pending intent (URL, notification id, time; 120 s life) in the shared store and forwards the response to the app. JS reads it once with `consumePendingIntent()` (`src/notifications/response-routing.ts`) and routes it through `applyIncomingLink` only for the app's own host or scheme; any other URL is opened externally.
- `authenticationRequired` is the category option the OS enforces (device unlocked); nothing re-checks it.
- Buttons are resolved from the tapped notification's own `userInfo` (`pushKitButtons`), never from the shared category, which only holds the last notification's buttons. `SNOOZE` and `POSTPONE` are not run here.
- The app-side delegate rides `NotificationCenterManager.addDelegate` (expo-notifications 58.1.11). Verified in its source: delegates are called in registration order, synchronously on the main thread; a response that arrived before any delegate is replayed to a delegate when it is added; the manager calls the system completion handler itself right after the loop (so the delegate holds a background task for the request) and DROPS the stored response if any delegate returns `true` (so ours always returns `false`, or the JS emitter registering later would never see a cold-start tap). Ordering against the emitter is not relied on: JS reads the intent on demand.

An intent with no response to match is dropped on purpose: every writer (the extension, the app delegate) acts on a response, and expo-notifications replays that response on launch, so a real launch always has one; an intent without it is stale. The extension writes the intent under the request identifier iOS delivers to the app and marks the action handled, so the app's own copy of the forwarded response does not overwrite it. A `hub=` on a tap link survives only when it names a hub already saved in the app; otherwise it is dropped, so a payload can never reach the add-hub login.

## Group images (planning#1233)

- **Group image.** A push names a group's own image as `bi = artifact:<id>` (or `glyph:<name>`; anything else, the retired `asset:<hash>` included, is no image). The service extension fetches a missing one itself, like a media artifact (`GET /addon/artifacts/a/<id>?w=256` through `HubRoute.artifactRequest`, the device bearer, `BucketImageFetch`) and caches it in the app group (`BucketImageStore`, `group-images/<id>.img`; an id that is not letters, digits, `-` or `_` is refused, the bytes must be PNG, JPEG or WebP under 512 KiB). `BucketAvatar` (communication-style avatar) and the content-extension header read that cache. A cache miss or a failed fetch falls back to the glyph and logs one redacted line. The app writes nothing: the look (`bn`/`bi`/`bc`) comes from the push, or from the full payload (`more`) when the hub dropped it at the `no-bucket-look` shrink step; with neither the notification stays plain. Android: not done (no messaging-service reader yet).

## Content area (planning#1502)

- A push may name an area its app describes as `content = content/<dlv>`. The answer (`GET content/<dlv>` with the device credential, at most 64 KiB) is frozen with the delivery; the content extension draws it below the media. Every failure leaves the notification as title and text.
- **Prefetch.** The service extension reads it as soon as the push is opened (`NotificationContentPrefetch`, the time bound of the device controls) and keeps the hub's own bytes in the app group (`NotificationContentCache`, `push-kit/media-cache/content-<hash of slot>-<hash of delivery>.json`): only an answer this build would draw, written atomically. iOS may suspend the extension once the notification is delivered, so after the first media the delivery waits for the reads still running, content and device controls together, at most 1 s in all (`DeliveryGrace`; no wait when no read is running, or once the extension has run for more than 21 s). Past it the content read is dropped and there is no file.
- **Opening.** A kept file is drawn at once, with no request, also without a credential or with the hub unreachable. With no file, or one the decoder refuses (it is removed), the content is read from the hub and kept. A kept file is valid for 24 h from when it was written, as long as the hub keeps a delivery; opening it renews nothing, and an older one is removed and the hub is asked. At most 64 are kept, the oldest written go first.
- **Access.** Within those 24 h a kept file is shown without asking the hub's access check again, exactly as cached media is: the read passed that check when the push arrived.
- **Sign-out.** Clearing a hub's slot, or its revoked pairing, deletes that slot's contents and every kept controls list (a list does not tell its slot) through `SlotCaches.purge`. The purge is stamped beside the folder (`media-cache.purged`): a read begun before it writes nothing afterwards.
- The answers of the `ask` block (`content/<dlv>/answers`) are always read from the hub and never kept here. When the hub says there that the delivery is over (404 `unknown` or `expired`) the block is closed; after any other failure it opens and its answers are queued.
- **Measure.** `content prefetch` (service extension) carries `outcome`, `bytes` and `ms`; `content shown` (content extension) carries `source` (`file` or `hub`) and the `ms` from the opening. Both name the delivery, so the two lines of one notification can be matched. An `outcome` of `not-awaited` is a read the delivery did not wait for any longer.

## Live attachment

A `LIVE:<https url>` attachment is a hub web page (live camera view over WebRTC), not bytes: the service extension never downloads it and applies no byte cap. Keeping the page watch-only is the hub page's job; the extension does not enforce it (it only denies capture prompts and new windows). The service extension validates the URL (`AttachmentPolicy.liveURL`, https only) and hands it to the content extension in `userInfo[pushKitLiveURL]` (`LiveHandOver`). The still image under the page is the first `IMAGE`/`GIF` attachment, never a video; with no still, a failed load collapses the stage. The content extension hosts the page in a 16:9 `WKWebView` (inline playback, non-persistent data store, navigation limited to the page's own origin), shows the still until the page has loaded, falls back to it if the load fails, and tears the web view down once the notification has closed. A native build is needed (no OTA).

**Security:** after the hand-over the LIVE URL is NOT sealed. It sits in clear text in the notification's `userInfo`, so it must carry only a short-lived, single-purpose grant, never a long-lived token.

The `--live` flag adds a LIVE attachment to the sealed payload. A `simctl push` does not run the service extension (see above), so on a simulator this only checks delivery; the view itself is checked on a device (long press the notification to open the content extension):

```bash
node modules/push-kit/scripts/simulator-push.mjs --live "https://hub.example.com/embed/live?camera=1"
```

**One key and one registration per server (planning#1118).** `PushSlot` names a server's slot (a hash of the app's server key); keychain items are suffixed per slot and rotate current/next/prev per slot. The unsuffixed items of an earlier build are the `legacy` slot, never deleted: the app keeps it for the server whose confirmed registration carries that key. `PushKeyIndex` (shared group) maps the fingerprint of every current and previous key to its slot and is rebuilt on every commit, write and clear. The relay payload carries `f`, the fingerprint of the key the envelope was sealed for; the extension tries that slot first, then legacy, then the others (an old hub sends no `f`), and the slot whose key opens the push also supplies the endpoint and token for its buttons (`PushKitUserInfo.slot`). Android has no push-kit module: `native` is null there and nothing decrypts.

## The ring: a doorbell press as an incoming call (planning#972)

A press is delivered as a CALL push (PushKit), not as an alert. Plugin prop `ring: true` (set in `app.config.ts`) writes `PushKitRingEnabled` and the `voip` background mode; without it nothing here starts. Needs a native build, never an OTA.

- `ios/Core/RingPayload.swift` the wire: the push is `{ e, n, f }`, sealed per (phone, hub) key exactly like an alert; the plaintext is `{ ring: { v, op: "ring"|"cancel", cid, dev, nam?, hub, exp, rsn? } }` (`cid` = the hub's press id, `hub` = the hub's id at the relay, `exp` epoch ms). It opens with the same `PushKeyResolver` the notification extension uses (`f` names the slot).
- `ios/Core/RingDecision.swift` what a push asks for. **Every call push is reported to the system as a call before its handler returns, or the OS terminates the app and stops delivering them**: an unreadable push, an expired ring and a cancel are `reportThenEnd`, there is no "ignore". Pinned by `RingDecisionTests`.
- `ios/Module/RingCallCenter.swift` executes the decision: PushKit registry and CallKit provider, started from `RingAppDelegateSubscriber` at launch (a push can wake a terminated app before any JS). The same `cid` sent again restarts the timer on one call. The call token (`voipToken`) is registered in JS with BOTH the relay (PATCH `/relay/devices/:id {voipToken}`, App Attest) and the hub (`updatePush {voipToken}`): `src/notifications/registration` (`setCallToken`).
- Answer: `onRingAnswered` / `consumeAnsweredRing` -> `src/call/ring-flow.ts` makes the server the ring names active (found by the hub id stored in that server's registration), then opens `/call/<camera>`; `CallScreen` tells the hub (`answerCall`) so the other phones stop. Decline on the system screen -> `declineCall`.
- `android/` the call-style notification with a full-screen intent (`RingNotifier`, `RingActivity`), Decline / Hang up and the microphone foreground service. There is NO push transport on Android (FCM is a seam on the hub): a ring is shown by `simulateRing` only. `RingActivity` is a minimal native-widget screen, not a design.
