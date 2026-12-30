# live-call

The native sound of an answered doorbell call over the Dominevo live protocol, for iPhone and Android. No screen uses it
and no app links it yet: it has no podspec, no `build.gradle` and no `expo-module.config.json`.

| Part | iPhone | Android |
| --- | --- | --- |
| Rules: messages, voice framing, jitter buffer, order of talk, `CallLine` | `ios/Core` | `android/src/main` |
| Carriers: `wss`, and a data channel for an http address | `ios/Carriers` | `Carrier.kt`, `SocketCarrier.kt`, `ChannelCarrier.kt` |
| The data channel of libwebrtc | `ios/WebRTC` | `WebrtcChannelPeer.kt` |
| Trial apps, no part of the app | `ios/Trial` | `android/src/trial` |

Everything is called on one serial queue that is not the main one. The rules hold no clock and no timer: they are given
`now`, answer with effects, and say with `nextMs` when they want a `tick`.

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
