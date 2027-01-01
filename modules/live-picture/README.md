# live-picture

The native live picture of a camera over the Dominevo live protocol, for iPhone: the pod `dominevo-live-picture`
(Swift module `dominevo_live_picture`, the pod's own name, which the app's generated list of Expo modules imports), which depends on `dominevo-live-call` for the protocol, the carriers and the check of the
hub's certificate. Design, bounds and measured numbers: `docs/native-live-picture.md`.

| Part | Where |
| --- | --- |
| Rules: `PieceAssembly`, `PictureGate`, `PictureClock`, `PictureLine` | `ios/Core` |
| `PictureBuffers`, `PictureSurface`, `LivePicture` (the owner of one view) | `ios/Render` |
| `PicturePip` | `ios/Pip` |
| `LivePictureView`, `LivePictureModule` | `ios/Module`, typed in `src/index.ts` |
| Generated camera, hub in the process, measurement, simulator app | `ios/Trial` |

For whoever uses the view:

- `source` in (`address`, `camera`), `muted`, `quality`; events out. It draws the picture only and takes no touch.
- `source.intent`: `play` for a person's tap, else `glance` (the default), which wakes no sleeping camera.
- Each dial to an https address asks for a ticket with `onTicketNeeded`; answer with `handTicket(id, ticket)` within
  5 s. Each dial to an http address gives an offer with `onChannelOfferNeeded`; answer with
  `handChannelAnswer(id, answer)`. None of the three is ever logged, here or there.
- After `ended`, `reopen(intent)` asks for the same camera again.
- Every event of a picture carries `camera`: one of the source before may still be on its way.
- The system's picture in picture window opens on `startPictureInPicture()`; it opens by itself when the app is left
  only with `startsPictureInPictureByItself`, which is `false` unless said.
- In the background the app ends the view (`source: null`) unless picture in picture started; the player never does.
- `LivePictureComparison` compares it with the page player on one device (`docs/native-live-picture.md`).
- It sets no audio session category and activates none.
- `source: null` or `stop()` ends the view and its connection.

`HUB_DIR` is a server checkout that has `packages/types/src/media-protocol`.

```bash
node modules/live-picture/scripts/check-swift.mjs                    # swift test, then the iPhone typecheck
HUB_DIR=… node modules/live-picture/scripts/check-swift.mjs          # also: the vectors and a view's texts against the hub's schema
node modules/live-picture/scripts/generate-vectors.mjs --hub <dir>   # writes vectors/words.json from the hub's schema
node modules/live-picture/scripts/build-trial-app.mjs --out <dir>    # the trial app of the simulator
```

`ios/Module` needs ExpoModulesCore and is compiled by the app's build (`docs/native-live-picture.md`, "In the app's own project").
