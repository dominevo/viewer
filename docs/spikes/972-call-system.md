# Spike: a doorbell press rings the phone like a call (planning#972)

Status: **prototype, not shipped.** Branch `spike/972-call` in the viewer and in the server.
Nothing here has run on a device: no call push can be sent yet (see "What is missing"). What
was verified is stated per item.

## The idea

A doorbell press is delivered as a *call*, not as a notification: the phone rings with the
system call UI, even locked and silent-switch aside; Answer opens the camera's live view with
the microphone open (the existing WebRTC live session plus the `intercom` capability);
Decline or a timeout ends it.

## What was built

| Piece | Where | Verified |
| --- | --- | --- |
| Ring wire shape, call id derived from the event id, answered-call record | `modules/push-kit/ios/Core/RingPayload.swift` | `swift test` (6 tests) |
| iOS: call-push registry + system call provider | `modules/push-kit/ios/Module/RingCallCenter.swift`, `RingAppDelegateSubscriber.swift`, `RingModule.swift` | compiles in the full app build for the simulator (see "Build check"); never run |
| Build switch (`ring` plugin prop → `PushKitRingEnabled`, `voip` background mode) | `modules/push-kit/plugin/` | unit spec; `expo prebuild` writes both keys into the app's Info.plist and into neither extension |
| Android: call-style notification, full-screen ring activity, Decline / Hang up, microphone foreground service | `modules/push-kit/android/` | Kotlin compiles in the generated project; never run |
| JS: native wrapper, answered ring → route, prototype call screen | `modules/push-kit/src/index.ts`, `src/call/`, `src/screens/CallScreen.tsx`, `app/(app)/call/[id].tsx` | `ts-check` green, unit spec (5 tests), `ui:check` 0 findings |
| Server: the call push for one phone (sealed ring + APNs headers) | server worktree, `packages/addon-provider-personal-devices/src/push/ring-push.ts` | unit spec (4 tests), package typecheck; **not wired** |

### The wire

One shape for both platforms and both directions (ring and cancel), sealed for the phone's
push key exactly like an alert push, under the key `ring`:

```json
{ "ring": { "v": 1, "op": "ring", "cid": "<event id>", "dev": 7, "nam": "Front door", "hub": "<hub id>", "exp": 1700000030500 } }
```

`cid` is the hub's id of the press: every phone that rings for it carries the same one, the
system call id is derived from it (a redelivered push is one call), and a cancel
(`op: "cancel"`, `rsn: "answered-elsewhere" | "timeout"`) names it. `exp` bounds the ring: the
phone rings until `exp` (30 s when absent, never more than 60 s) and a ring that arrives after
it is not shown.

### iOS

- `RingCallCenter` starts at launch from an app-delegate subscriber, never from JS: a call
  push that launches a terminated app is delivered before any JS exists.
- **Every call push is reported as a call before its handler returns.** This is the platform
  rule (iOS 13 SDK and later): an app that receives a call push and does not report a call is
  terminated, and after a few times the system stops delivering call pushes to it. So a push
  that cannot be opened, is already expired or cancels a ring this process never saw is
  reported and then ended at once. Consequence for the server: **the call class is for a real
  ring only, never for motion or any other alert.**
- Answer writes the answered call to a store that JS reads once (`consumeAnsweredRing`) and
  emits `onRingAnswered`; `CallRouting` opens `/call/<camera>?callId=<event>`.
- The call does not appear in the Phone app's Recents.
- The registry is created only when the build carries `PushKitRingEnabled`. The app config
  sets it for non-production variants only, so a production build made from this branch would
  not register for call pushes.

### Android

- `RingNotifier.showIncoming` posts a `CallStyle.forIncomingCall` notification (category
  call, ringtone, insistent, removed by the system when the ring times out) with a
  full-screen intent to `RingActivity` (shown over the lock screen, turns the screen on).
- Answer is an *activity* intent (a notification action may not start an activity through a
  broadcast trampoline): `RingActivity` records the answer, asks the keyguard to unlock, and
  brings the app up. Live video and the microphone stay behind the lock.
- `RingTalkService` is a `microphone` foreground service with a `CallStyle.forOngoingCall`
  notification. It is started by the call screen, because Android 14 lets a microphone
  service start only while the app is visible and already holds `RECORD_AUDIO`.
- **There is no push transport on Android.** Notifications in this app are iOS-only today
  (`native-support.ts`), and the app carries no messaging SDK. The ring can only be shown
  with `simulateRing`.

### The answered call

`CallScreen` is the smallest screen that proves the chain: the camera name, the existing
`LiveView` (unmuted), the existing `useIntercom` started once without a second tap, a
microphone button and Hang up, built from the kit `Button` and theme tokens. **It is not a
design**; the layout is co-designed with the operator. The app is already signed in to the
hub, so the in-app path needs no grant; the one-shot exchange grant of #971 is only for a
surface that is not the app.

The route is `/call/<cameraId>?callId=<eventId>`, registered like every other route of the
signed-in group (shared header, deep-link destination, screen smoke test). Because a route
is a URL, a link can open it; the microphone opens by itself **only** for a call the user
answered in this run of the app (`isAnsweredCall`), never for a link.

To try the Android ring or the iOS call UI on a development build, from the debugger console:
`__simulateRing(<cameraId>, "Front door")`.

### Build check

Both native sides compile inside the real generated projects (`expo prebuild`, development
variant, ring on):

- Android: `gradlew :dominevo-push-kit:compileDebugKotlin` green.
- iOS: `pod install`, then `xcodebuild` of the whole app for the simulator (Debug, no
  signing) green; the generated modules provider lists `RingModule` and
  `RingAppDelegateSubscriber`.

Neither was launched: the system call UI and call pushes need a real device, and every
screen behind the sign-in needs a hub.

## What is missing before a real ring

1. **A sender.** The hub does not talk to APNs: it posts a sealed payload to the push relay,
   which holds the phone's token and owns every APNs header. A call push needs, on the relay:
   a second token per phone (the call token), a `voip` push type with topic `<app id>.voip`,
   an expiry, and a payload without `aps`. The APNs auth key the relay already uses is
   team-wide, so no separate certificate is needed, only the topic.
2. **The phone's call token on the hub/relay.** `voipToken()` returns it; nothing registers
   it yet.
3. **A ring decision on the hub.** A doorbell press (`doorbell.onPressed`) becomes a ring
   through a notification rule; today nothing in production even routes a rule's output to
   the phone push (`PersonalPushService.send` has only the test caller).
4. **Android transport**, from zero.
5. **Audio on iOS.** During a system call the OS owns the audio session and activates it
   after the answer. The talk session captures through the WebRTC native module, the live
   audio plays in a web view, and the app installs its own WebRTC audio device. Whether the
   three coexist under a call-owned session can only be seen on a device. The call screen
   waits for the activation event (or 1.5 s) before opening the microphone; the WebRTC audio
   session is **not** yet told about the activation, which is the first thing to do on a
   device.

## What needs a NATIVE build (never an OTA)

- iOS `UIBackgroundModes` gains `voip`; Info.plist gains `PushKitRingEnabled`.
- The push-kit pod links the call-push and call-provider system frameworks and gains an
  app-delegate subscriber and a second module.
- No new entitlement: call pushes ride the existing push entitlement. No new App ID
  capability. The relay's APNs key must be allowed to send to the `.voip` topic.
- `NSMicrophoneUsageDescription` is already present.
- Android manifest (merged from the module): `USE_FULL_SCREEN_INTENT`,
  `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `POST_NOTIFICATIONS`, `VIBRATE`
  (`RECORD_AUDIO` is already there), one activity, one receiver, one service.
- Android transport, when chosen, adds its SDK and its configuration file.
- `runtimeVersion` moves with that release. The JS in this branch is safe on an older
  binary: every native call is optional and a missing module does nothing.

## Store policy risks

- **Apple, call pushes.** Using the call class for anything that is not an incoming call is
  the documented way to lose it. One class of event (a doorbell press, opted in per rule)
  keeps this honest.
- **Apple, review.** The `voip` background mode is reviewed; an intercom with two-way audio
  is the accepted use. A reviewer cannot ring a doorbell: the review notes need a demo path.
- **Apple, mainland China storefront.** Apps using the system call UI are not accepted
  there. If the app is distributed there, the ring must be switched off for that region.
- **Google, full-screen intent.** From Android 14 the permission is granted by default only
  to apps whose core function is calling or alarms; Play asks for a declaration and revokes
  the default for others. A viewer app whose core function is watching cameras is unlikely
  to qualify, so plan for the degraded case: the same call-style notification as a heads-up
  banner with the ringtone, plus a settings row that sends the user to the system page
  (`openFullScreenIntentSettings`).
- **Google, foreground service type.** A `microphone` foreground service must be declared
  in the Play Console with a description and a video of the feature.
- **Both.** A phone that rings for a stranger at the door while the owner is in a meeting
  is a support topic: the ring is opt-in per rule and per phone, never a default.

## Open questions for the operator

1. **Who rings?** Every phone of every user of the hub, the phones of the users the rule
   names, or only phones that opted in on the device? What does the first answer do to the
   others (stop ringing as "answered elsewhere" needs an "I answered" call from the phone to
   the hub, and a cancel push to the rest)?
2. **Ring timeout.** 30 s proposed, 60 s hard cap on the phone. Does the doorbell's own chime
   length matter? What does a missed ring leave behind: the ordinary notification with the
   snapshot?
3. **A call already in progress**, a phone call or another ring. The prototype allows one
   call: a second press of the same doorbell is the same call; a press of another doorbell
   while talking is refused by the system and should fall back to a notification.
4. **Watch.** A system call rings on a paired watch for free on iOS, but answering there has
   no video and, today, no audio path. Decline-only on the watch, or leave the system
   default?
5. **Several hubs (#1118).** The ring names its hub (`hub`), but the prototype opens the
   camera on the active hub. Switch silently, ask, or refuse when the ring is for another
   saved hub? And is the call token registered per hub?
6. **Locked phone.** On iOS the answered call shows the system call screen; live video needs
   the user to unlock and open the app from it. On Android the answer asks for the unlock
   first. Is audio-only talk from the lock screen wanted (it means opening the microphone
   without an unlock)?
7. **Android transport.** A messaging SDK through the relay (needs a project, a
   configuration file and Google services on the phone), or a path without it?
8. **Do Not Disturb / Focus.** A call follows the phone's call rules, so a Focus can still
   silence it (how app calls are treated by each Focus setting is to be checked on a device).
   Enough, or is a stronger alert still wanted for the same press?

## Server pieces (for the Server session)

Designed, not coded, except the first line:

- `push/ring-push.ts` (coded, unit-tested, unwired): the sealed ring and the call-push
  headers for one phone.
- Registration: a `voipToken` on `personalDeviceApp.registerPush` / `updatePush` and in the
  `push-registrations` record, next to the alert token; `PERSONAL_DEVICE_PUSH_PLATFORMS`
  gains `android` when its transport exists. Codegen.
- Relay contract (out of this repository): `pushType: 'voip'`, the call token, topic, expiry,
  a payload validator that accepts `{ e, n }` with no `aps`, and its own rate class.
- Delivery class: a rule action "ring as a call" available on a `doorbell.onPressed` rule,
  carried to the personal-device output as `delivery: 'ring'` with the camera device id and
  the event id. A phone with no call token, or with push lost, gets the ordinary
  time-sensitive notification instead, and the log says which.
- Ring state: an in-memory registry `callId → { phones rung, answered by, expires at }`
  owned by the personal-devices addon (a one-shot event must not gate on a fallible read);
  it sends the cancels on answer and on timeout.
- Two cap methods the phone calls: "I answered `callId`" and "I declined `callId`", owner
  checked like the rest of the cap.
- Routing the rule output to the phone push at all, which nothing does in production yet.

## Phased plan

| Phase | Content | Size |
| --- | --- | --- |
| 0 | Device spike on the operator's iPhone: Debug build from this branch, `__simulateRing`, answer locked and unlocked, the audio hand-over to WebRTC, the watch | 1–2 days |
| 1 | Relay: call token, `voip` push type, payload shape. Hub: `voipToken` registration, `ring-push` wired behind a test method ("ring this phone") | 3–4 days |
| 2 | Hub: rule action, ring registry, answer / decline / cancel, fallback to the alert, logs | 4–5 days |
| 3 | Call screen and ring settings co-designed with the operator; per-phone opt-in; hub switch for #1118 | 3–4 days |
| 4 | iOS native release (TestFlight), review notes, region switch | 1–2 days plus review |
| 5 | Android: transport decision and build, full-screen-intent degraded mode, Play declarations | 5–8 days |

Phases 0–4 give a working iOS ring. Phase 5 is independent and is the larger unknown.
