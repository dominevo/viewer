# live-call

The native sound of an answered doorbell call over the Dominevo live protocol, for iPhone and Android. No screen uses it
and no app links it yet: it has no podspec, no `build.gradle` and no `expo-module.config.json`.

| Part | iPhone | Android |
| --- | --- | --- |
| Rules: messages, voice framing, jitter buffer, order of talk, `CallLine` | `ios/Core` | `android/src/main` |
| Carriers: `wss`, and a data channel for an http address | `ios/Carriers` | `Carrier.kt`, `SocketCarrier.kt`, `ChannelCarrier.kt` |
| The data channel of libwebrtc | `ios/WebRTC` | `WebrtcChannelPeer.kt` |
| The owner of an answered call: `LiveCall` | `ios/Call` | |
| The audio of an answered call: engine, decoder, microphone | `ios/Audio`, behind `CallAudio` of `ios/Core` | |
| Trial apps, no part of the app | `ios/Trial` | `android/src/trial` |

Everything is called on one serial queue that is not the main one. The rules hold no clock and no timer: they are given
`now`, answer with effects, and say with `nextMs` when they want a `tick`.

For whoever uses `CallLine`:

- A talk session is asked for with a `TalkAsk` (`askTalkSession`, `renewTalkSession`). Give it back with the reply to
  `sessionGranted` or `sessionRefused`; a reply to a retired ask does nothing, also one of an earlier line.
- `carrierEnded` ends the line and its talk (`connection-lost`), with nothing to send. To get the call back, open another
  carrier with a new `CallLine`, which begins muted. Nothing here retries.

For whoever uses `LiveCall`, the one owner of an answered call:

- Make it with a `SystemCallClock`, an `EngineCallAudio` and `CarrierMakers.system`, all on the same queue, and keep it.
- `prepare` while it rings, `answer`, `systemActivated` and `systemDeactivated` as the system says, `setMuted`,
  `setRoute`, `end`. It says `status` when something of it changes, and `talkRefused` once for each refusal.
- Nothing is played or recorded before both the answer and the activation.
- It ends the call by itself: no activation 2 s after the answer, no sound 3 s after it, a link that does not come back
  in 10 s, 10 minutes, or a word of the hub. A call that came back after a lost link is muted.
- `route` is the person's choice (`automatic`: a headset, else the speaker), not what the system plays on.

For whoever uses `EngineCallAudio`:

- It never activates an audio session and never sets a category. `CallAudioSession.prepare()` sets the category when the
  call is answered; `start` is called once the system says the session is active.
- The microphone tap exists from the first `openMicrophone` to `closeMicrophone` or `stop`.
- Its tests run the real engine in manual rendering mode: no speaker and no microphone is opened. That mode has no voice
  processing, so echo cancelling, routes and the system's microphone indicator are seen only on a phone.
- Sound is decoded as AAC-LC.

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
HUB_DIR=… node modules/live-call/scripts/check-swift.mjs                # with HUB_DIR also a whole call to the bench
node modules/live-call/scripts/check-kotlin.mjs --webrtc <libwebrtc.jar>
HUB_DIR=… node modules/live-call/scripts/bench.mjs --out <dir>          # the fake hub: no login, only for a trial
node modules/live-call/scripts/build-trial-app.mjs --webrtc <WebRTC.framework> --out <dir>
node modules/live-call/scripts/build-trial-apk.mjs --webrtc <unpacked AAR> --out <dir>
```

The trial apps print one line. `audioTouched` (iPhone) and `libraryStartedAudio`, `playing`, `recording` (Android) must be
empty; the same apps started as `control` make a libwebrtc call with sound, and there they must not be.
