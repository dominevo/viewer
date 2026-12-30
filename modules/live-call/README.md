# live-call

The native sound of an answered doorbell call over the Dominevo live protocol, for iPhone and Android. On iPhone the
app links it: the pod `dominevo-live-call` (module `DominevoLiveCall`, without the trial apps and the tests), which the
push-kit's pod depends on and drives from CallKit. On Android it is
an autolinked library (`android/build.gradle`, no JavaScript module), which the push-kit depends on and drives. The app keeps the
choice of protocol in native storage (`src/call/live-protocol-mirror.ts`) and, in a call with this sound, its screen only
shows the picture and works the microphone (`src/screens/NativeSoundCall.tsx`).

| Part | iPhone | Android |
| --- | --- | --- |
| Rules: messages, voice framing, jitter buffer, order of talk, `CallLine` | `ios/Core` | `android/src/main` |
| Carriers: `wss`, and a data channel for an http address | `ios/Carriers` | `Carrier.kt`, `SocketCarrier.kt`, `ChannelCarrier.kt` |
| The data channel of libwebrtc | `ios/WebRTC` | `WebrtcChannelPeer.kt` |
| The owner of an answered call: `LiveCall`, and of the doorbell calls: `DoorbellCalls` | `ios/Call` | `LiveCall.kt`, `DoorbellCalls.kt`, `HubHttp.kt`, `HandedAddress.kt`, `RingHost.kt` |
| The audio of an answered call: engine, decoder, microphone | `ios/Audio`, behind `CallAudio` of `ios/Core` | `EngineCallAudio.kt`, `VoiceResampler.kt`, `AndroidAudioDevices.kt`, behind `CallAudio.kt` |
| Trial apps, no part of the app | `ios/Trial` | `android/src/trial` |

Everything is called on one serial queue that is not the main one. The rules hold no clock and no timer: they are given
`now`, answer with effects, and say with `nextMs` when they want a `tick`.

For whoever uses `CallLine`:

- A talk session is asked for with a `TalkAsk` (`askTalkSession`, `renewTalkSession`). Give it back with the reply to
  `sessionGranted` or `sessionRefused`; a reply to a retired ask does nothing, also one of an earlier line.
- A talk session goes on in the header `x-dominevo-talk-session`, never in an address.
- A camera that goes away under the call (`ended` `source-lost` with `fallback:false`) does not end the line: it says
  `reopening`, forgets its talk and asks for the sound again 1 s later, under a new stream number, at most 5 times
  until sound comes.
- `carrierEnded` ends the line and its talk (`connection-lost`), with nothing to send. To get the call back, open another
  carrier with a new `CallLine`, which begins muted. Nothing here retries.

For whoever uses `LiveCall`, the one owner of an answered call:

- Make it with a `SystemCallClock`, an `EngineCallAudio` and `CarrierMakers.system`, all on the same queue, and keep it.
- `prepare` while it rings, `answer`, `systemActivated` and `systemDeactivated` as the system says, `setMuted`,
  `setRoute`, `end`. It says `status` when something of it changes, and `talkRefused` once for each refusal.
- Nothing is played or recorded before both the answer and the activation.
- While the sound is asked for again the call is `reconnecting`, the microphone shut and the person muted, within the
  same 10 s as for a lost link.
- It ends the call by itself: no activation 2 s after the answer, no sound 3 s after it, a link that does not come back
  in 10 s, 10 minutes, or a word of the hub. A call that came back after a lost link is muted.
- The microphone and the mute button:
  - Nothing spoken before an unmute is sent (counted by the capture time of each piece, and 20 ms more); after a mute
    only silence goes.
  - An unmute while the engine is being built again is kept and applied to the new one. While the link is lost it is not
    taken.
  - Whenever an unmute is not taken, or the microphone does not open, a `status` that says muted follows, also when
    nothing changed.
- An engine that does not come back after a change is tried every 300 ms for 3 s; the first start is not tried again.
  A deactivation with no activation for 60 s ends the call (`interrupted`).
- A call dropped without `end` stops its audio and closes its carrier.
- `route` is the person's choice (`automatic`: a headset, else the speaker), not what the system plays on.

For whoever uses `EngineCallAudio`:

- It never activates an audio session, and sets a category only after a reset of the media services. `CallAudioSession.prepare()` sets the category when the
  call is answered; `start` is called once the system says the session is active.
- `start` enables voice processing (not when the person has said no); it installs no tap and asks for nothing.
- A piece of the microphone is 100 ms or longer (`installTap` takes 100 to 400 ms), so a voice is at least that late.
- The microphone tap exists from the first `openMicrophone` to `closeMicrophone` or `stop`.
- Its tests run the real engine in manual rendering mode: no speaker and no microphone is opened. That mode has no voice
  processing, so echo cancelling, routes and the system's microphone indicator are seen only on a phone.
- Sound is decoded as AAC-LC.

### What the CallKit layer does with each status

`news(.status)` carries the state, `isMuted`, `route`, `isMicrophoneDenied` and `sound`. A call is `live` once the line
to the camera is open, whatever there is to hear: `sound` says which it is (`pending`, `waking`, `silent`, `on`), and
with `silent` the person listens to nothing and may still talk. The line has 3 s to open after the answer holds, a
camera that says it is waking up has 20 s. The layer that owns CallKit:

| What it gets | What it does |
| --- | --- |
| `preparing`, `ringing` | nothing: the call is reported as incoming and rings |
| `connecting` | the answer action is fulfilled once the line is greeted, or failed after 3 s |
| `live` | nothing to tell CallKit; the screen may say that the call is on |
| `reconnecting` | nothing to tell CallKit, the call stays; the screen says it |
| `isMuted` differs from the system's mute button | request `CXSetMutedCallAction` with `isMuted`; `setMuted` of the same value is harmless |
| `isMicrophoneDenied` | keep the call; the app says how to allow the microphone |
| `route` | nothing: it is the person's own choice |
| `ended(hungUp)` | the person's own end: request `CXEndCallAction` if the system did not ask for it |
| `ended(cancelled)` | `reportCall(with:endedAt:reason: .remoteEnded)` (`.answeredElsewhere` if it knows that) |
| `ended(audioUnavailable)`, `ended(failed)`, `ended(connectionLost)`, `ended(interrupted)` | report `.failed` |
| `ended(tooLong)` | report `.remoteEnded` |
| `ended(hub(goodbye))`, `ended(hub(ended))` | report `.remoteEnded` |
| `ended(hub(hubTooOld))`, `ended(hub(refused))` | report `.failed`; the app says why |
| `talkRefused` | nothing to tell CallKit (a muted `status` comes too); the app says why |

`hub(hungUp)`, `hub(noAnswer)` and `hub(connectionLost)` never end a call: the owner turns them into `hungUp` or dials
again.

### To check on a phone

- When the microphone indicator appears and when the permission is asked, between the answer and the first unmute.
- That the first words after an unmute arrive, and none of what was said while muted, with the speaker and with a
  Bluetooth headset.
- How long the pieces of the tap are: over 300 ms the hub would play nothing of them.
- A change of headset while talking, a phone call in between, and a reset of the media services (Settings, Developer).
- That the engine starts again after that reset with the category set once more.

## The doorbell calls of an iPhone

The pod: `pod install` finds it through `expo-module.config.json` (no JavaScript module of its own), and it brings
`JitsiWebRTC`, the library react-native-webrtc also uses. In the app, `RingLive` of the push-kit gives
`DoorbellCalls` the phone's clock, audio, network and credential. The choice of protocol is stored natively when
JavaScript calls `setLiveProtocol('hub' | 'webrtc')` of `PushKitRing`; nothing stored is `webrtc`. Also there, all
optional: `ringCallState`, `setRingRoute`, `handRingPass`, `setMuted`, `endCall`, and the events `onRingCall` and
`onRingTalkRefused`.

`DoorbellCalls` is the one owner of the calls whose phone is on the hub's live protocol. The push-kit tells it what
CallKit says, on the main thread; it works on the calls' queue and answers there.

- `ring(_:report:)` runs `report` first. The protocol of the ring's moment is the call's own to its end.
- While it rings it asks the hub for the pass of the call (`call-live/<callId>`, over https with the device credential)
  and opens the line, at the address that has just answered first and then at the one the hub names. It asks again
  every 4 minutes of a long call. When the phone cannot ask, `handPass` takes the pass the app's JavaScript got.
  JavaScript must have checked the hub's proof at that address before handing it in: this module does not. An `http`
  address is taken only for a `.local` name or an address of a private network or mesh; else the refusal is returned
  (`scheme`, `user-info`, `host`, `port`, `not-an-address`).
- On answer: the category of the audio session (never activated), "answered" told to the hub once, and the answer
  action fulfilled when the hub knows the phone, or failed after 3 s. The 2 s for the activation count from there.
- The system's activation goes to the call answered last that is not over, a walkie call too.
- The mute button and the call follow each other. A call starts muted. A mute request of the app's own that comes back
  is not somebody's press.
- `DoorbellDispatch` routes what CallKit says between these calls and everything else (the walkie, a ring whose sound
  is JavaScript's): the answer action, the activation, the mute action, and who gives the audio session back. The
  push-kit's `RingCallCenter` only hands CallKit's words to it.
- The hang-up is told to the hub for what this phone ended or the hub cancelled, not for a ring that ran out here or
  was answered on another phone.
- A call that ends while it rings keeps ringing, and the answer fails it (`hub-too-old` among them). There is no other
  way to the sound.
- The hub's own end of a ring (`unknown`) and `no-access` end an answered call. Every other failure to get a pass waits
  for the hand-over, within the 3 s.

Limits of this module's own, over those of the protocol:

- A text of the hub nested deeper than 64 arrays and objects is refused (`not-json`): it is read on a queue with a small
  stack.
- No socket offers compression of messages (`permessage-deflate`), and an answer that has an extension is refused. On
  iPhone the offer is replaced by a header of a name no server knows.
- A message over 60 KB ends the carrier. On iPhone the system's WebSocket is given that limit. On Android OkHttp has no
  such setting: it holds a whole message before the carrier sees its size and ends.

`HUB_DIR` is a server checkout that has `packages/types/src/media-protocol`.

```bash
HUB_DIR=… node modules/live-call/scripts/generate-vectors.mjs --check   # the vectors are what the hub's code gives
HUB_DIR=… node modules/live-call/scripts/check-swift.mjs                # with HUB_DIR also a whole call to the bench; then the iPhone typecheck
node modules/live-call/scripts/check-kotlin.mjs --webrtc <libwebrtc.jar>
HUB_DIR=… node modules/live-call/scripts/bench.mjs --out <dir>          # the fake hub: no login, only for a trial
node modules/live-call/scripts/build-trial-app.mjs --webrtc <WebRTC.framework> --out <dir>
node modules/live-call/scripts/build-trial-apk.mjs --webrtc <unpacked AAR> --out <dir>
```

The trial apps print one line. `audioTouched` (iPhone) and `libraryStartedAudio`, `playing`, `recording` (Android) must be
empty; the same apps started as `control` make a libwebrtc call with sound, and there they must not be.

## The doorbell calls of an Android phone

The same rules as on the iPhone; `android/src/test` has the Swift scenarios under the same names, and both run
`vectors/`. `RingHost` joins the ring, the system's call layer, the foreground service and `DoorbellCalls`; it runs on a
plain JVM. The adapters are in the push-kit (`RingLive`, `RingTelecom`, `RingCallService`). What they
would decide is in `RingRules.kt`, so that the checks here run it. The JavaScript names,
payloads and words of `PushKitRing` are the iPhone's.

- The system's call layer is Core-Telecom (`androidx.core:core-telecom` 1.1.0): routes, mute, focus and other calls. It
  needs Android 8; before that, and with `webrtc` or nothing stored, the ring is shown and answered as before.
- An answered call is owned by a foreground service of types `phoneCall` and `microphone`, so it lives under the lock and
  after the app is swiped away; its notification hangs it up. Refused with the microphone, or without `RECORD_AUDIO`, the
  call only listens (`microphoneDenied` from the start); refused altogether, it ends with `no-audio`.
- Answer starts the sound at once. On a locked phone the unlock is asked for the app and its picture only; a cancelled
  unlock leaves the call on.
- Another call that takes the phone ends this one (`interrupted`); there is no hold.
- A ring that is over (declined, hung up, missed, taken back) is neither rung nor answered again before its expiry, and
  the ring screen closes with it. That is so for `webrtc` rings too. The memory is the process's own.
- The system's mute always mutes. Its release opens the microphone only when that mute had closed one the person had
  opened in this call, and neither a mute in the app nor a lost link came in between. The first unmute is made in the app.
- A headset or Bluetooth takes the sound, else the speaker; `speaker` is the person's choice over it.
- `onRingCall` has `microphoneSilenced: true` while the system gives silence in place of the microphone (Android 10+).
- This phone has no credential of its own on a hub yet, so it never asks for a pass: `handRingPass` is the only way.
