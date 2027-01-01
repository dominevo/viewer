# The native live picture (iPhone)

planning#1794. The hub's own live protocol, drawn by the phone itself: a display layer in place of the video element of
the player page. It sits behind the same switch as the protocol: a phone on the hub's protocol uses this player, and
there is no way back to another transport when it fails. A failure is shown.

Live first. Recordings, drag and the notification extension come later and are named where the design leaves room for
them.

## Parts

| Part | Where | Imports | Tested by |
| --- | --- | --- | --- |
| Rules: pieces, config, keyframe gate, timeline, line | `modules/live-picture/ios/Core` | Foundation, the protocol of live-call | `swift test` |
| Sample buffers, the surface (layer, sound, one timeline), the owner of a view | `ios/Render` | AVFoundation, CoreMedia. No UIKit, no AVKit | `swift test`, the trial |
| Picture in picture | `ios/Pip` | AVKit | iPhone typecheck, a phone |
| The Expo view and its typed API | `ios/Module`, `src/index.ts` | ExpoModulesCore, UIKit | the app's build |
| A generated camera, a hub in the process, the measurement | `ios/Trial` | VideoToolbox | `swift test`, the simulator |

### What is shared with live-call, and how

Nothing is copied. The header and its reader (`MediaWire`), the sound config, the limits, the page messages, the guard
of a hub text (size, depth, JSON), `Secret`, the `Carrier` interface and the socket carrier with its check of the hub's
certificate are live-call's, and this module depends on them: the pod `dominevo-live-picture` depends on
`dominevo-live-call`; the Swift package depends on live-call's package.

Two small additions were made to live-call for that, and nothing else of it changed:

- `Core/PageMessage.swift`: the messages a picture sends (`watch`, `ack`, `setProfile`, `accept`, `setAudio`,
  `keyframe`). The list of what a client may say stays closed and in one place.
- `Package.swift`: `LiveCallCore` and `LiveCallCarriers` are library products, so that a package beside it can use them.

Not shared: the call's audio engine. It is an engine for a conversation (voice processing, a microphone, routes). A view
plays the camera's AAC through the system's sample-buffer sound renderer instead, because that renderer and the display
layer run on one timeline (below). The talk of a view is a later step and will use the call's talk rules.

## The words, against the hub's schema

`vectors/words.json` is written by `scripts/generate-vectors.mjs` from the hub's own schema: every kind of text, each
field at its smallest and largest, each word of a list and one no list has, with and without what may be absent. No
message is written down by hand. The Swift tests read every text of a hub in it and must find what the schema means, and
must write every message of a picture exactly as the schema has it. A kind the hub adds stops the generator until it is
placed as read or unread, said or unsaid. With `HUB_DIR`, `check-swift.mjs` also gives every text a whole view says in
the tests to the hub's reader.

What it found and changed: a position and a count up to the schema's own bounds are read (a `run` past a lower bound
of this side's own was dropped), and the qualities of a camera are the ones the hub's reader keeps, each once.

## Two ways to a hub

| Address | Carrier | What the app answers for each dial |
| --- | --- | --- |
| https | the call's socket, with its check of the hub's certificate | `onTicketNeeded` with `handTicket`, within 5 s |
| http | the call's carrier over one data channel (no media, no server that finds an address) | `onChannelOfferNeeded` with `handChannelAnswer`, within the 10 s the channel has to open |

The login stays in the app's JavaScript in both: the player holds no credential. For an http address the app gives the
offer to the hub over its signed-in connection, with a fresh ticket, and hands back the hub's answer. The line, its
states and its events are the same on both; a test runs one view over each and compares what they tell. An offer the
hub does not answer is a lost connection, dialled again like a lost socket. Any other address, a camera that is no
positive number, or a device without a data channel for an http address ends at once with `no-way` and is not dialled
again.

## Who asked: play, glance, and asking again

- `source.intent` is `play` or `glance`, and `glance` when left out: only a person's tap wakes a sleeping camera.
  Until this step the view said `play` for every first dial.
- A dial the player makes by itself is always a `glance`: after a lost connection, and after a camera went away
  under the view.
- Two sources of one address and camera are the same source: the intent is read when the source starts. After `ended`
  the same source restarts nothing, so `reopen(intent)` on the view asks for the same camera again, over the same way
  ("Try again" is `play`, coming back to the app is `glance`). After `stop()` or `source: null` it does nothing.

## Threads

- One serial queue per view, not the main queue: the carrier's events, the line, the surface and every timer.
- The rules hold no clock and no timer. They are given `now`, answer with effects and say with `nextMs` when they want a
  `tick`, like `CallLine`.
- The display layer takes sample buffers from that queue. Its frame, the picture in picture controller, props and events
  are on the main thread.
- A callback of an older dial or timer is recognised by its number and does nothing.

## One timeline: who is the master

The layer and the sound renderer are both on one render synchronizer. A picture is placed at
`stream time + offset`, and a frame of sound with the same offset, so the two agree by construction.

- Sound on: the synchronizer runs on the sound hardware's clock. The sound is the master and the pictures follow it.
- Muted: the sound renderer is taken off; the same timeline runs on the host clock and the picture is alone.
- A frame of sound whose moment has passed is left out.

The first picture that is not part of a burst sets the offset: it is shown 120 ms after it arrived (`targetMs`), which is
what evens out an uneven way.

## Late pictures

- A picture whose moment has passed is still given to the decoder, marked "do not display": the ones after it need it.
- Nothing but late pictures for 200 ms means the way became longer: the timeline moves so that the newest picture is
  120 ms ahead again. Each move is counted (`clockMoves`). A move to later leaves the sound that is placed, which stays
  true, and a pause follows it.
- The offset never moves earlier: the layer already holds pictures for the moments between, and one placed before
  them would be shown among them. Pictures more than 400 ms ahead (1500 ms with sound) make the timeline itself skip
  forward instead, with all that is on it: what is held stays in its order and the newest of what is over is shown.
  **1500 ms is the bound: no picture is ever placed further ahead than that.**
- A burst (the pictures from the last keyframe, sent at once on attach) is decoded and not shown, and does not set the
  timeline.

## Late sound

Sound reaches the phone later than the picture of its moment, and the system's renderer plays nothing of a frame it is
given in the last moment before it is due: it takes the frame and is silent. Measured in the simulator: under 100 ms
some is not played, under 50 ms nothing. So while there is sound the pictures wait for it (`Core/SoundLead.swift`):

- The pictures wait the worst lag of the sound in the last 10 s plus 200 ms (150 the renderer needs, 50 so that a way a
  little more uneven moves nothing again), 120 ms at least. Both move by the one offset, so they stay together.
- A live frame that comes less than 150 ms ahead moves the timeline later at once, by what it lacks: after a line
  that stood (a packet lost twice holds everything behind it for 400 to 850 ms) what waited is played, and the next
  such stand is covered by the wait.
- A frame that would need more than 1200 ms of wait is left out rather than the picture grown old: it is not
  remembered and moves nothing. Of a longer stand only what fits in 1200 ms is played.
- The hub begins, at the start and after each unmute, with sound it has kept: seconds of it, at once or spread over
  some hundred ms. Those frames say nothing of lag, and are told by what they are, not by a time: a kept frame is at
  least 100 ms less behind the newest picture (on the stream's own time) than the frame 8 before it was, because a
  row of them is sent while hardly a picture is. A live frame is as far behind as that one, however late both came.
  The first 8 frames of a row cannot be told and count for nothing.
- A wait that is no longer needed is worn off by the speed of the timeline, never by a jump: once the pictures wait
  120 ms longer than they need, the sound's lag is known, and no frame came so short in the last 10 s that it used
  that excess (a line that stands again and again keeps the wait that covers it), the timeline runs faster by the excess over 12 s, 1 % at least and 6 % at most, at one speed chosen once, and goes
  back once. The renderer keeps the pitch (`audioTimePitchAlgorithm` time domain). The cost: two changes of speed, each
  a hole of about 116 ms, and speech up to 6 % faster meanwhile. With the 10 s a lag is remembered, a wait of 850 ms too
  much is gone about 30 s after the line became steady, the worst (1380 ms) after about 38 s. Less than 120 ms too
  much stays: taking it back would cost more silence than it is.
- Muted, or the sound taken by the system, the pictures go back to their own 120 ms: by the speed where they wait up to
  400 ms (nobody sees it), by one skip of the timeline above that.

The trial, with 3.5 s of older sound at once and then a frame each 32 ms, silence in what really came out:

| Sound after its picture | Before | Now |
| --- | --- | --- |
| 100 ms | 69 of 484 frames taken, then silence | none after the first second, no move |
| 100 ms, way uneven by 0-60 ms | | none, no move |
| 100 ms, camera 0.2 % slow, 40 s | | none, no move |
| 80 ms, the line stands 400 ms every 4 s | a hole of 280-420 ms at each stand | a hole of 170 ms at the first stand, none after |
| 80 ms, the line stands 850 ms every 4 s | 402 of 734 frames taken, silence of whole seconds | a hole of 400 ms at the first stand, then 60 ms at most |

The same trial runs on a Mac without a window, with what really left the renderer read by the same tap:
`node modules/live-picture/scripts/run-trial-mac.mjs --out <dir>` (the environment names of the trial app, plus
`TRIAL_SOUND_BURST_OVER_MS`, `TRIAL_STALLS`, `TRIAL_MUTE_AT`, `TRIAL_UNMUTE_AT`, `TRIAL_TONE_LEVEL`).

## A camera whose clock drifts

A camera that counts a little more or less than a second in a second makes its pictures wait ever longer, or ever
shorter. That is followed by the speed of the timeline, not by a move:

- The waits of the shown pictures are evened out over 2 s and compared with the 120 ms target. The timeline runs faster
  by one part in 10 000 for each ms they are over it, plus a part that is learned while the difference lasts and that
  holds the speed once the waits are back at the target.
- The speed stays within half a percent of the clock's own (`PictureClock.trimMax`), is told in steps of 0.05 % and
  changed at most once in 2 s. Picture and sound are on the one timeline, so they stay together at any speed.
- Each change of speed is a hole of about 116 ms in the sound: the system throws away what its renderer holds. So with
  sound the speed is changed only when the pictures wait 120 ms longer than they need (see "Late sound"), and goes back
  once when they do not. A drift is learned there from what the wait grew by while neither the timeline nor the needed
  wait changed for 10 s or more.
- A step remains for what a speed cannot follow, at the limits above: pictures more than 400 ms ahead (a skip), or nothing but
  late pictures for 200 ms. A drift past half a percent is therefore still stepped, but seldomer (a clock 3 % fast:
  at most every 11 s, where it was every 9 s).
- A new run keeps what was learned of the camera's clock; a new dial starts at the clock's own speed.

Tested with a generated camera that drifts (`DriftTests`): 0.03 % to 0.4 % either way for five minutes gives no move,
no picture too late to show, waits between 60 and 200 ms, and a timeline at the camera's speed in the end. The trial
app takes `TRIAL_DRIFT` and prints the speed the system's synchronizer runs at. In the simulator, a camera 0.4 % fast
for 30 seconds per codec: 599 of 599 pictures presented, no move of the clock, the timeline measured at 1.0033 on
average while the trim was still rising, longest gap 53 ms.

## Config, H.264 and H.265

- The hub sends a config at the start of every run. Two configs are the same when every byte is; the same one builds no
  new decoder.
- A decoder is given another config only at a keyframe, and only one that differs. After a start, a new run, a jump, a
  broken picture or a lost decoder nothing passes before a keyframe, and one is asked for (at most once a second).
- A picture travels with a u32 length before each NAL. That is the layout a format description with a 4-byte NAL length
  names, so the bytes go to the decoder unchanged, for both codecs. The format comes from the parameter sets (H.264:
  SPS, PPS; H.265: VPS, SPS, PPS).
- The device answers for exact codec strings: H.264 yes; H.265 by what the hardware decodes. A string the hub names as
  never asked is answered and the stream opened again (or `accept` on an open "Automatic" stream).
- The coded size is told as `aspect` each time a decoder is built: the width and height the hub's config names. No
  rotation is read, because the protocol carries none; a camera mounted on its side is turned by whoever lays the view
  out, as for the page player.

## Size, rotation, zoom

The native view is only the layer, with aspect-fit gravity, and follows its box without animation. It handles no touch.
In `src/live/ready-view` the player sits in one animated parent that carries the pinch: the native view takes the place
of the web view inside that parent, and the page in overlays-only mode is its sibling above it in the SAME parent. One
transform then moves picture and page together, in the same frame, and the page needs no zoom of its own. The web view
takes every touch as today; controls stay native. The `zoom` the page needs for line widths is the app's own value,
sent over the existing bridge; the player neither knows nor changes it.

## What the page needs from outside

All are events of the view (`src/index.ts`); the app forwards them over its bridge to the page.

| Event | Payload | When |
| --- | --- | --- |
| `onPictureAspect` | `width`, `height` of the coded picture | each new decoder |
| `onPictureState` | `connecting`, `waking`, `loading`, `converting`, `playing`, `stalled`, `reconnecting`, `ended` + `reason` | each change |
| `onPictureQuality` | `served`, `codecPath`, `reduced`, `profiles`, `autoStep` | `opened` and each change |
| `onPicturePresented` | `momentMs` (when the camera took the picture on the screen, epoch ms), `streamMs`, `sentAtMs` | each new picture, and every 100 ms while the same one stays |
| `onPictureSound` | `on`, `reason` | each change |
| `onPictureHeard` | `word`, `afterMs`, `frames`, `late`, `lateByMs`, `code` | the first sound heard after an unmute; before it the reason, after a second without |

Every one of them also carries `camera`, the camera it is said of: the app drops one of a camera it no longer shows,
which was still on its way when the source changed.

Boxes follow `momentMs`. The player cannot be told by the layer which picture is on the glass, so it derives it: the
newest picture whose place on the timeline has passed. `sentAtMs` is the phone's clock when the event left the player;
the page computes `Date.now() - sentAtMs` on arrival, which is the delay of the bridge, and adds it to `momentMs` when it
extrapolates between two events. That delay is to be measured on a phone and logged by the page.

## The words between the host and the player page

With `picture: 'host'` in the page's configuration (only with `media`, only in the app's web view) the page draws no live
picture: it is transparent, and the host's view lies under it. Types and parsers: `src/live/host-picture.ts`.

- Host to page: `window.__dominevoEmbedPicture.say(word)` (`hostPictureScript`). The words are the view's events, each
  with `deviceId`: `picture.state`, `picture.aspect`, `picture.served`, `picture.sound`, `picture.presented`.
- Page to host: `picture.want` (`by`, `intent`, `quality`, `muted`, `seq`) and `picture.pageShows`. `seq` grows with
  each want of a page; every word of the host carries `of`, the `seq` of the last want the host had (0 before any). The
  page drops a word whose `of` is older than its last want, so a `playing` of a source already let go cannot end the way
  back to the host. The host says its latest words again after each want.
- Boxes that follow the picture are hidden when the host says `stalled` or anything but `playing`, or says nothing of
  the picture for 1 s. The same picture repeated does not hide them (a camera may send less than one a second), and
  while the state is `stalled` it does not show them again.
- A recording or a clip that is refused is the page's to show: the host's picture does not stay under it.
- The host draws as soon as the camera is opened, without waiting for the page. It keeps the latest word of each kind
  and says them again to a page that asks. With `by: 'page'` it mutes and keeps its picture until `pageShows`, then sets
  `source = null` and forgets its words.
- Recordings, clips and talk are the page's own player (`embed/src/live-media/picture-handoff.ts` says who is seen and
  heard at each step).
- The web view has to be non-opaque for the view under it to be seen.

## In the app

The app draws the picture on iPhone, with the hub's protocol, in a binary that has the module, in a camera's player
(not a tile, a wall or the ready page). `src/live/use-native-picture.ts` puts the view under the player page in the
same box, `native-picture-controller.ts` holds what it is to do.

- The view starts with the camera, without waiting for the page. The page's wants are followed once it is there; a
  page that ends is loaded again and asks for its words while the picture goes on.
- The app draws only under a page that speaks these words. With the hub's copy of the page it draws nothing and the
  configuration names no `picture`. A page that says it is ready and asks for nothing within 3 s is left to play alone:
  the view is let go, what the page said of itself is the state, and one `live:picture` warning says why. A want that
  comes after all, or the next page that loads, brings the app's picture back.
- A picture that ended for a reason that can pass (`connection-lost`, `restarting`, `late`, `source-lost`, `busy`, …)
  is asked for again by the one retry loop of the player (`use-host-auto-retry.ts`), with the view's `reopen('glance')`
  and the same pauses and hub-away rule as a page. While the view dials by itself the loop does nothing. A camera that
  may not be seen, one that sleeps, a switched-off or older hub, no way or no codec: a person asks (`retry: 'never'`).
- While the app's picture is the one on the screen, the player's state comes from the view's words and the page's
  state messages are not read. While the page draws (a recording, a clip, a talk), it comes from the page.
- Directly from the view: the state, the poster (it goes at `playing`), the refusal of a camera that may not be seen,
  the `live:open` line's drawn picture, picture in picture, "Try again". From the page, which follows the view's
  words: the notes, the overlays and everything of recordings and clips.
- What cannot be done with the app's picture: a snapshot and a recording of the live picture (the page has no picture
  to read, and says so), and the stats beyond the picture's size.
- The system's window opens only when a person asks, as with today's player: the view's
  `startsPictureInPictureByItself` is off, and the app leaves it off.
- One line per opening, scope `live:picture`: first picture and page ready (ms from the opening), the usual and worst
  delay of the bridge, the served quality, why it ended.

While the app draws, the page keeps the boot script it loaded with (`src/live/use-held-boot-script.ts`): a new one resets the web view's bridge, and what the page says meanwhile (its ticket question for a recording) is lost.

## Background and picture in picture

- The picture in picture controller is made on the display layer itself, so the system's window shows the picture and
  nothing drawn over it. It starts by itself when the app is left with a picture on only with
  `startsPictureInPictureByItself`, which is off unless said.
- A live view has no length and no pause: the system is told an endless range and "not paused".
- When the person asks for the app back, `onPictureInPicture` says `restore` with the camera; the app shows that
  camera's page and answers `pictureInPictureRestored`. A window that ends says `stopped`.
- The background has one owner, the app. The player watches neither the app's life nor its scenes and never closes a
  view by itself: it is told `source: null` (or `stop()`). The app does that when it goes to the background and no
  `started` came, and when `stopped` or `failed` comes while it is in the background. A view left on there is not
  kept alive by the player: the system suspends the app, the carrier is lost, and the view says `reconnecting` and
  then `ended connection-lost`. Coming back, the app sets the source again or calls `reopen('glance')`.

## The audio session

The player has none of its own. It never reads, sets, activates or releases the audio session; a test fails when one
of its sources names it.

- Binaries whose module has no `playsLateSound` cannot be heard. They place a frame of sound about 120 ms ahead and count on it arriving
  with its picture; it arrives later, and the system's renderer takes a frame it gets under 100 ms before its moment
  and plays silence (planning#1368). So the page plays the sound: when the person unmutes, the page's own player takes
  the picture over, as it does for talk, and the native picture comes back when the sound is off. A module that
  can be heard says so with that constant, and the app says it to the page with `pictureSound`. What follows
  is for a module that says so.
- Muted (`muted` is true, the default): no sound renderer exists, no frame of sound is placed, and nothing of the
  player reaches the audio hardware. The music of another app goes on.
- Sound on: the player makes the system's sample-buffer sound renderer and gives it the camera's AAC. That plays
  through the app's one session as it is at that moment. The app owns it, in `src/audio/live-sound-session.ts`: before
  it sets `muted` to false it asks for the playback category that mixes with other apps and for an active session, and
  after it set `muted` to true again it goes back to ambient. Without that a phone on silent plays nothing: the volume
  module (`react-native-volume-manager`) sets ambient when it is first asked for, which is when the app starts, and
  ambient obeys the silent switch. The claim of `src/audio/audio-owners.ts` changes nothing of the phone: it is a note
  of who is busy. While a call, the talk-back, the walkie or a video holds one, the session is left as it is, and it is
  asked for when they are done and each time the app comes back to the front.
- Another player of the app at the same time (a video component, an answered call of live-call): there is one session
  for the process and they share it. The player changes nothing of it, so a call's category, mode and route stay, and
  the camera's sound plays on the call's route. Who may release the session is decided by the app's claim, never here:
  releasing it for the view while a call is on would cut the call.
- Picture in picture with sound needs the playback category from that same place.
- The app unmutes the view only while the hub has the stream open (`onPictureQuality` came after the last
  `connecting` or `reconnecting`). The line itself also asks again for a wish
  that changed between its own ask and the hub's answer.
- The system takes the sound without asking: a phone call, an alarm or an assistant stops the timeline, and a renderer
  can fail (`Core/SoundCare.swift`). The player hears the system's interruption notification, and only hears it: it
  reaches for no session and changes none (`Render/SoundHold.swift`). At its beginning the renderer is taken off at
  once, so the picture does not stand; without that word a timeline that stands for 700 ms (2 s for the first renderer
  of an unmute) goes on without sound, and a failed renderer is taken off. After any of these the pictures go back to
  their short wait, and the next renderer is tried aside, on a timeline of its own that nothing waits for: after 1, 2, 4
  and then 8 s, and at once when the system says the interruption is over. A try that comes to nothing stops no
  picture. One that runs there for 300 ms is followed by a renderer on the pictures' timeline again, which is the one
  short stop of the sound's return; the first sound heard then is one more `heard` line. A renderer that is well for
  3 s makes the next trouble a first one. A change of route is the renderer's own matter.
- The log: one `live:sound` line per unmute, with how the session answered, when the hub said it sends the sound and
  the view's own word (`onPictureHeard`): `heard` with the ms from the unmute, or after a second the reason: `no-frames`,
  `late` (how many frames, and by how much), `renderer-failed` with the system's code, `timeline-stopped`. The view's
  word also carries `refused`: frames the renderer did not take because it was not ready for more. Without a word
  of the view: `hub-silent`, `hub-off`, `session-failed`, `view-silent`. The first sound after a reason is one more line.
  `heard` is when the frame is due on the sound hardware; that the silent switch lets it through is the session's word.

## End and recovery

- `ended source-lost` that may work again: asked anew under another stream number 1 s later, 5 times at most. The last
  picture stays.
- A lost carrier: `reconnecting`, then a new dial with a new ticket after 0.3, 1, 2, 4, 4 s; after that
  `ended connection-lost`. A dial that follows a lost one is a `glance`: it wakes no sleeping camera.
- No greeting in 3 s, no picture in 20 s (30 s for a camera that says it wakes): `ended late`.
- No picture for 3 s while playing: `stalled`, and a keyframe is asked for.
- A layer that cannot go on is flushed and waits for a keyframe.
- `bye`, a refusal, another end: `ended` with the hub's word. Words are checked to be words before they reach an event
  or a log; no address, ticket or pass is ever logged or put in an event.

## Memory

Stated bounds, so that the same rules and surface can later run in a notification extension:

| What | Bound |
| --- | --- |
| Pieces of an unfinished picture | one picture, 4 MB at most |
| Pictures the layer has no room for | 240 pictures and 8 MB; past either, all are dropped and a keyframe is asked |
| Placed pictures remembered for `presented` | 64 entries of three numbers |
| Runs remembered | 4 |
| Sound | what the renderer holds; nothing is queued before it |

Decoded pictures are the layer's own. Measured footprint is below.

## Trial and numbers

`ios/Trial` makes a camera (a moving bar, coded by the system's encoder before the measurement), puts a hub in the
process behind the carrier's interface and runs the real owner, line and surface. No network, no address, no sign-in.

```bash
node modules/live-picture/scripts/check-swift.mjs                       # tests, then the iPhone typecheck
node modules/live-picture/scripts/build-trial-app.mjs --out <dir>       # the simulator app; its header says how to run it
```

Simulator (iPhone 17, iOS 26.5, on an Apple-silicon Mac), 1280x720 at 20 pictures a second, 10 s a view, a burst of 20:

| | H.264 | H.265 |
| --- | --- | --- |
| Layer has a picture, from `start` | 63-69 ms | 67-80 ms |
| First live picture due on the screen | 180-182 ms | 177-192 ms |
| Pictures presented, of 200 live ones sent | 197 | 197 |
| Longest time between two pictures, way even / uneven by 0-60 ms | 53 / 53 ms | 52 / 52 ms |
| Timeline moves, keyframes asked, layer lost | 0, 0, no | 0, 0, no |
| Footprint of the whole trial app, before / peak | 14.5 / 16.7 MB | 15.3 / 15.5 MB |

These exclude the network, the ticket and the camera: they are the player's own share. The first live picture includes
the 50 ms to the camera's next picture and the 120 ms target. To compare with today's player, measure both on the same
phone and camera: from the tap to the first picture, and the footprint of the app process plus, for the page, of its
web content process.

## In the app's own project

The pod is found by `pod install` through `expo-module.config.json` and built with the app: the whole app was built for
the simulator (Release, no signing) and the view mounted on a screen made for the trial, fed by the generated camera
through the seam `LivePictureView.carriers` (the app never sets it). Seen there: the moving picture, `playing`, the
aspect, the served quality, one ticket asked and handed back over the bridge, and the `presented` events.

The pod has no Swift module name of its own: the list of Expo modules the app generates imports a pod under its name
(`dominevo_live_picture`), and with another name the app does not build.

Not proven by that build: signing, the device architecture's own slice, and everything under "Needs a phone".

## Comparing with the page player

`LivePictureComparison` (`modules/live-picture/src/LivePictureComparison.tsx`) is a trial screen part: one tap runs
the native view and then today's page player, each alone for `seconds` on the same camera, and writes one line:

```
live-picture compare | native first=182ms bridge=3/9ms(120) memory=41.2>44.0MB | page first=… bridge=… memory=…
```

`first`: from the mount to the first picture. `bridge`: the usual and the worst (95 of 100) delay from a message
leaving its player to JavaScript having it, with the count. `memory`: the footprint of the app's process before and at
its most (`livePictureFootprintMb()`). The line names no address, camera or ticket.

The app mounts it where it has a signed-in connection and gives it: the source, `ticket` (and `channelAnswer` for an
http address), and `page(probe)`, which renders today's player and calls `probe.firstPicture()` at its first picture
and `probe.bridge(sentAtMs)` with the page's own `Date.now()` of a message. `src/measure.ts` holds the arithmetic and
is tested.

What the line cannot say on a phone: the memory of the page's web content, which is another process the app cannot
read. Read it in Xcode's memory report, or on a simulator from the host; add it to the page's number.

## Needs a phone

- The comparison above, on the operator's phone and a real camera.
- A speed of the timeline other than 1 with sound on: that no change of it is heard.
- A view over a data channel to a hub with an http address.

- The hardware decoders, their limits and what a lost decoder looks like (background, another app's video).
- Sound: a call, an alarm and an assistant during a view (that the picture goes on at once, that a try aside does
  not run while the system has the sound and does once it is over, and how long the return stops the picture); that a
  timeline 1 to 6 % fast keeps its pitch and how its two changes of speed sound; that a skip of the timeline with sound
  on it is one short hole; that the silent switch lets it through; how long before its moment a real renderer and a headset need a frame
  (150 ms is from the simulator); lip sync; a change of route; a phone call and the sound after it; another app's music.
- Picture in picture: start on a person's press (the controller is made with the view), restore, the window's size,
  with and without sound.
- The transparent page over the layer: touches, zoom and rotation in step, battery.

## Later

- Recordings and drag: `run` already carries position and rate and `RunMoments` already computes with them; the line
  needs the timeline commands and a still.
- Talk, through the call's talk rules.
- The notification extension: `Core` and `Render` import neither UIKit nor AVKit.
