# Widget engine 1399: `WidgetDesign` v2, a tree of primitives (supersedes the template-based proposal)

For dominevo/planning#1399 and the Dashboards app (#765). v2 is the ONLY format: no template words, no compatibility
layer. The format is platform-neutral (no SwiftUI/React concept, abstract sizes, one tree per size class); the iPhone
host and the dashboard's React interpreter read the same document.

## 1. v2 is the only format, no migration

- No widgets exist yet, so there is nothing to convert: there is NO v1 to v2 conversion and NO hub migration.
- The hub refuses a non-v2 design when a preference is saved and when a design is published to the library.
- The native side decodes only `version: 2`. A stored element of another version (or a malformed one) is shown as a
  notice design that keeps its id; the rest of the list is unaffected.
- The preset trees are the files in `modules/push-kit/ios/Tests/Fixtures/presets/` (`<presetId>.json`); the hub copies
  them verbatim. A native spec decodes and interprets every file, so a tree that stops drawing fails the suite.
- Per-source `range` ends are `{kind:'fixed', value}`, `{kind:'source', key}` (the key of another source of the design) or `{kind:'today', of:'min'|'max'}` (the day's extreme of the value itself: the item is then asked with `today: true`, and an answer without `today` leaves the end out);
  `format` (`{unit, precision}`) belongs to the SOURCE, so every node bound to it draws the same number.

Preset trees per preset id (size classes `small`, `medium`, `accessoryCircular`, `accessoryRectangular`, `accessoryInline`):

- `device-state`: `small`: lit emphasis; `column[ row[icon accent, spacer, text title muted], spacer, text title, text state muted ]`.
  `medium`: `row[icon xl, column[text title, text state]]`. `accessoryCircular`: `icon`. `accessoryRectangular`:
  `column[row[icon, text title], text state]`. `accessoryInline`: `text "title · state"`.
- `value`: `small`: `column[ row[icon accent, spacer, text title muted], spacer, value number+unit display ]`. `medium`:
  `row[icon xl, column[text title, value]]`. `accessoryCircular`: `column[value number, text unit]`.
  `accessoryRectangular`: `column[row[icon, text title], value text]`. `accessoryInline`: `text "title · value"`.
- `gauge`: `small`: `column[ gauge ring(center: value number, text unit), text title muted ]`. `medium`:
  `row[gauge ring, column[text title, text value]]`. `accessoryCircular`: `gauge ring(center: value number)`.
  `accessoryRectangular`: `column[row[icon, text title], value text, gauge bar]`. `accessoryInline`: as `value`.
- `camera-snapshot`: root `background: picture`; `small` / `medium`: `column[ icon (only without picture), spacer, text title onPicture ]`
  over an `image`; accessories: `icon`; inline: `text title`.
- `multi`: one `row[text caption muted, spacer, text value]` per source (at most 4) inside a `column`; `medium`: a 2-column
  `grid` of `column[value, text caption]`; `accessoryInline`: the values joined by ` · `.

## 2. The document

```
WidgetDesign {
  version: 2, id, name,
  families: SizeClass[],            // the classes offered; each has a tree in `sizes`
  sources: Source[],                // data, addressed by `key`
  style?: { role?: Ink role, icon?: catalog key, category?: tile kind },   // what the ink `accent` means
  sizes: { [SizeClass]: Node },     // one tree per size class
  tap: 'open-device' | 'open-camera-live' | 'open-app' | 'primary-action'
}
SizeClass = 's' | 'm' | 'l'                                  // generic: the dashboard S / M / L
          | 'small' | 'medium' | 'large'                      // iPhone home screen
          | 'accessoryCircular' | 'accessoryRectangular' | 'accessoryInline'   // lock screen / watch
```

Size-class mapping: `s` = `small`, `m` = `medium`, `l` = `large` (an iPhone host looks up `small` then `s`; the dashboard
looks up `s` then `small`). The `accessory*` classes have no generic twin: a dashboard ignores them. A class with no tree
draws the notice.

### Tokens (no free numbers or colours anywhere)

- `space`: `none | xs | s | m | l | xl`.
- `size` (text and icon): `xs | s | m | l | xl | xxl | display`.
- `weight`: `regular | medium | semibold`.
- `ink`: palette roles `foreground | muted | subtle | primary | success | warning | danger | info | live | favourite |
  onPicture`, plus four bound inks: `accent` (the design's `style.role`, else the category or tone of the state),
  `sky` (an icon of a forecast keeps the colours of its parts: sun, cloud, rain; one ink on a tinted background),
  `tone` (the tone of the bound tile) and `data` (a colour carried by the bound item, e.g. a calendar's own colour).
- `icon`: a catalog key (the generated icon catalog); an unknown key is the neutral circle.
- Native mapping (informative): space 0/2/4/8/12/16, text 10/12/14/18/22/28/34, icon 14/18/22/26/40.

### Nodes

Every node: `{ kind, ... }`; containers share `pad`, `fill` (ink), `outline` (ink), `grow` (takes the remaining space).
The ROOT of a size tree may also carry `background: 'surface' | 'accent' | 'picture' | 'none'`.

| kind | props |
| --- | --- |
| `row` / `column` | `children`, `space`, `align` (`start | center | end | baseline`) |
| `grid` | `cols`, `children` (cells fill row by row), `space` |
| `list` | `of` (a collection), `axis` (`row | column`), `space`, `limit` (required, <= 16), `cols?` (1..7; > 1 lays the items out in that many columns, row by row), `even?` (the rows, or the cell rows, share the height the list is given evenly), `item` (a node), `overflow?` (a node, bound to `{count}`), `empty?` |
| `spacer` | none |
| `text` | `text` (literal, punctuation only) or `bind`, `format?`, `size`, `weight`, `ink`, `lines`, `shrink` |
| `icon` | `key` or `bind`, `size`, `ink` |
| `value` | `bind` (a number), `unit?` bind, `size`, `ink` (number and unit on one baseline) |
| `gauge` | `bind` (a 0..1 fraction), `style` (`ring | bar`), `size`, `ink`, `center?` (a node) |
| `sparkline` | `bind` (a series), `ink`, `size` |
| `image` | `bind` (a picture), `fit` (`fill`) |
| `device-tile` | `bind` (an item of device tiles): the common hero tile (icon, name, state, tone, running detail) |
| `timeline` | `of` (a collection of items `{start, end, title, color}`), `from`, `to` (the axis, required numbers), `ticks?` (a collection `{at, label}`), `now?` (a number), `size` |
| `schedule` | `of` (a collection of appointments `{time, title, now, later}`), `side?` (a collection `{title}`), `empty?` (a node). Widgets only: a notification content refuses it |
| `spans` | `cells` (a collection, at most 7), `of` (a collection of bars `{title, color, from, to, opens, closes}`), `item` (the head of a cell, a node bound to the cell). Widgets only: a notification content refuses it |
| `button` | `action` (`calendar.previous | calendar.next | calendar.today | device.run | device.open`), `bind?`, `child`. A `device.*` action REQUIRES `bind` (an item path to a command field, e.g. `$.primary`; without it the node is a notice); a `calendar.*` action takes none (ignored). |
| `controls` | `bind` (an item path to a controls field), `size?` (`s` default): the item's control strip (buttons, stepper, chips) |

An unknown `kind` is a notice node, never a failure. Bounds, enforced DURING decode (a counter runs while the tree is
read, so an oversized tree is cut before its nodes exist; the node past a bound becomes a notice and its children are
never read): depth <= 8, nodes per tree <= 64, `list.limit` <= 16, `grid.cols` <= 7, `timeline` items <= 24. Bind paths: `<sourceKey>.<field>` from the root,
`$.<field>` inside a `list` item, `design.name` and `design.icon` for the design itself.

### The `timeline` leaf

Platform-neutral: items with a start and an end on a numeric axis, laid on lanes, with an optional now-marker. The
numbers are opaque to the leaf (the source decides the unit, the calendar day view uses minutes of the day). `of`, `from`
and `to` are required; without them the node is a notice. Items that overlap share the axis on separate lanes (greedy:
each item takes the first lane whose last end is at or before its start); items outside `from..to` are clipped; at most 24
items are drawn. `ticks` are the gridline labels, `now` draws a marker line, `size` is the label size token.

### The `schedule` leaf

Up to four appointments with their times in one column, so every title starts at the same place, and beside them the titles
that have no time (`side`), in a column as wide as they need, at most 35% of the width. The sizes follow the rows of the
longer column (4 rows: time 11, title 8; 3: 12.5 and 9.5; 2 or fewer: 15 and 12, or 13.5 and 10 with a second column). A
title is at most 30 characters on two lines, cut with an ellipsis. `now` is semibold, `later` dimmed. When every appointment is
`later` and there are `side` titles, they become one column: the titles, then the next appointment. `empty` is drawn when
both are empty. `DrawSchedule` decides all of it; the host only places texts.

### The `spans` leaf

A row of equal cells, each with its head at the top, and under the heads bars that cover one cell or several without a
break. `from` and `to` are the first and last cell a bar covers (clipped to the row; a bar outside it is left out); `opens`
and `closes` say whether it begins and ends in this row, and an end that does not is cut square. The title is written once,
where the bar starts in the row. A bar is a light fill of its `color` with a stripe of the full colour at its opening end.

The leaf knows nothing about dates. Each bar takes the first lane that is free over all its cells, in the order of the
collection, so a source puts first what must stay on top. The number of lanes comes from the height the host gives. A cell
with more bars than lanes shows `+N` in its last lane, and a bar that would cross that lane is counted in every cell it
covers, never drawn in part. A cell may carry `link` (where a tap on its column lands) and `spoken` (what is read aloud).
At most 48 bars are read. `DrawSpans.pack` decides all of it.

## 3. Sources

`Source { key, kind, ... }`; an unknown `kind` yields no data (its binds draw "—").

| kind | params | fields | admin only |
| --- | --- | --- | --- |
| `device` | `deviceId`, `cap?`, `path?`, `range?`, `label?` | `number`, `unit`, `text` (value with unit, or the state word), `state`, `fraction`, `ink` | no |
| `node-metric` | `nodeId?`, `metric` (`cpu | memory | load | disk | temperature | nodes-online`) | as `device` + `series` | yes |
| `pipeline` | `metric` (`fps | queue | latency | active-cameras | dropped | status`) | as `device` + `series` | yes |
| `camera` | `deviceId` | `picture`, `name` | no |
| `device-tiles` | `deviceIds` | collection `tiles` | no |
| `running` | `deviceIds?` (absent = every running device), `limit?` | collection `tiles` (ordered by end time); each item also has `detail` (a countdown / elapsed / text), `progress` | no |
| `calendar` | `view` (`agenda | day | week | month`), `firstWeekday` (`auto | monday | sunday | saturday`), `weekNumbers`, `hub?` ids, `phone?` ids, `palette` (`calendar | mono`) | root `title`, `offCurrent`, `banner`; collections `weekdays` (`label`), `days`, `upcoming` | no |

Calendar fields the presets bind: record `title`, `offCurrent`, `banner`, `todayLabel`, `emptyText`, `dayNumber`,
`weekdayName` (3 letters); collections `rows`, `weekdays`, `days` (`label`, `weekday`, `weekNumber`, `today`, `todayInk`,
`inPeriod`, `events`, `count`, `spoken`, `sky` (the icon of the day's forecast), `hasSky`), `weeks` (`days`, `weekNumber`, `bars`: the
bars of a `spans` node), `hasBanner`, `upcoming`. Only the month has `bars` and `sky`: the forecast of the home, from today on, for the
days of the month shown. Without a forecast, or without the right to read it, `hasSky` is false and nothing is said; a forecast of six
hours or more keeps its icons and `banner` says when it was read. The lock screen's `schedule` reads `agenda` (`time`, `title`, `now`, `later`), `todayAllDay`
(`title`) and the record `scheduleEmpty` (why nothing could be read, else "nothing scheduled"). The day view (`view: day`) adds `timeline` (`title`, `start`, `end`,
`color`; minutes of the day), `allDay`, `ticks` (`at`, `label`) and the axis records `axisFrom`, `axisTo`, `axisNow` (the last
only while the day shown is today). The day axis starts at the earlier of 08:00 and the first event hour, ends one hour past
the last event (at least four hours long), and the empty day is 08:00 to 18:00.

Tile item fields: `title`, `state`, `value`, `icon`, `tone`, `lit`, `detail`, `progress`.
Calendar `days` item fields: `label`, `number`, `weekNumber` (empty unless `weekNumbers`), `today`, `inPeriod`, `more`
(`+N`, empty when nothing is cut), `events` (collection of `title`, `time`, `allDay`, ink `data`). Domain logic (date math,
week numbers, the `‹ Today ›` offset with its 5-minute / midnight expiry, count-down and elapsed formatting) lives in the
source, never in the tree. With `palette: mono` the `data` ink is `accent`. A view the size cannot hold is the source's
business: the preset trees use the `view` they were made for.

## 4. Wire

Reads use the device credential, tRPC GET `?input={"json":...}`.
- `device`, `node-metric`, `pipeline`: `deviceTiles.readValues` items `{ source?, deviceId?, cap?, path?, nodeId?, metric? }`;
  answers are the existing `WidgetValue` plus `series?: number[]` (oldest first, base unit, <= 48 points). A non-admin
  credential gets `{ value: null, reason: 'not-visible' }` for `node-metric` / `pipeline`.
- `device-tiles`: the existing `deviceTiles.getTiles` (`deviceIds`, `locale`).
- `running`: no new method; the engine reads `deviceTiles.getTiles` and the `activity` block of each tile
  (`{ tiles, revision? }`) limited to tiles with `activity.running === true`, ordered by `activity.endsAt`.
- `camera`: the existing cached snapshot route.
- `calendar`: `calendarsRead.listCalendars` / `listEvents` (the read grant, <= 62 days, <= 500 events per call); the phone's
  calendars are read on the device.

## 5. Presets

Calendar, running, device status, node / pipeline metrics and the rest are presets: ordinary v2 designs the hub serves
with a `presetId`, duplicable and editable. `node-metric` / `pipeline` presets are offered to administrators only.
Until metric history exists (planning#1400) they draw title and value with NO sparkline (fixture `metric.json`); the
`sparkline` node type stays in the schema and the interpreter.

The calendar presets exist natively (`WidgetCalendarPresets`) and the hub copies their trees: per size class the view
is `agenda | day` at `small`, `week | agenda | day` at `medium`, `month | week` at `large`, and the lock-screen classes
draw the next event (`accessoryRectangular`), the date and count (`accessoryCircular`) and one line (`accessoryInline`).
Month does NOT fit at `medium` and is not offered there; a view a size does not allow falls back to its first one.

The installed iPhone calendar widget (WidgetKit kind `DominevoCalendar`) stays: it is a second widget entry hosted by the
SAME interpreter. Its configuration intent picks the calendar preset and the source options, and it keeps reading its
legacy offset keys. No second renderer exists.

"Today and tomorrow" (WidgetKit kind `DominevoTwoDays`, planning#1732) is not a design: it has a layout of its own and nothing
to compose, so it is drawn by `TwoDaysView` from a `TwoDaysFace` that Core decides. Small is today alone, medium two boxes side
by side, large two boxes one over the other with the hours; never more than two days. It reads what the calendar widget reads,
through the same cache (the calendars picked in its settings, the forecast of the home), three days ahead, so midnight turns
the days without a read. Today leaves out the appointments that have ended. An event that began on another day has no hour
to write and is drawn like an all-day one. What does not fit is counted.

The weather widget (WidgetKit kind `DominevoWeather`, planning#1733) has a layout of its own too: `WeatherWidgetView` paints a
`WeatherFace`. Its one setting is the place, from `weatherForecast.listPlaces`, the home until another is picked; it never
asks where the phone is. The background is the sky at the place now: clear, clouds, or night. One read draws the next hours
too. Without a forecast it says why (no access, no position for the home, a removed place, no answer); a forecast of six
hours or more says its age beside the name. A tap opens the Calendar app with the target `weather:<place id>`.

The designer of the app writes v2 (sources plus the preset trees of its templates: device state, value, gauge,
several values, camera), never a template word.

### Devices presets (iOS)

Three widgets, each a preset of the engine over the `device-tiles` source (source key `d`, collection `d.items`, record
`hint.empty`; `design.name` is the optional title). Written natively by `WidgetDevicesPresets`; the fixtures are
`Tests/Fixtures/presets/devices-{single,grid,list}-{compact,extended}.json`.

| Kind (WidgetKit) | Size classes | What a size draws |
| --- | --- | --- |
| Device (`single`) | `small`, `medium` | one device, always |
| Devices grid (`grid`) | `medium`, `large` | `medium`: 8 cells Compact (4 columns), 2 Extended. `large`: 16 Compact (4 columns); Extended 6 (2 columns), or 8 when more than 6 devices are picked ("tight") |
| Devices list (`list`) | `medium`, `large` | rows: 2 at `medium`, 4 at `large`, no density option |

- **Density** is `compact | extended`. Compact is icon, name and state per cell and never draws the controls strip.
  Extended adds the `controls` leaf (buttons, stepper or chips) to a device that has one.
- **Options** a person picks, and nothing else: `deviceIds`, `density` (the grid only; the list's rows always carry their actions) and `background` (the role whose fill tints the widget; none is the system
  background). The source `limit` is the most any of the kind's sizes shows; the list cap is `WIDGET_MAX_LIST_LIMIT` (16).
- **Layout.** An Extended grid cell is `head, spacer, controls`: the head at the top, the controls pinned to the bottom
  edge (the `spacer` leaf is the only word needed). Up to 6 devices the large grid is roomy (large head: `xl` icon, `m`
  name, `s` state); more draws the packed 8 with the small head. The `controls` leaf fills the width it is given: buttons
  and a stepper's ends are equal-width rounded segments filled with a soft tint of the tone, the selected chip with the
  tone itself, the others sharing the width. A stretched, centred row or column centres its content in the room (a list
  row's content is vertically centred).
- **Background.** `style.colorRole` (the accent) inks the title and never tints the container: a design that reads no
  state value (`WidgetInterpreter.tintsContainer`) stays on the system background unless `background` is set.
- **Actions.** A cell is a `device.run` button bound to `$.primary`; a control button's own `command` runs through the
  `controls` leaf. A `device.*` action requires `bind`; a `calendar.*` action refuses it. Guarded commands run only from the
  authenticated intent (the phone unlocked), never from a plain button.
- **Hub-slot stamping.** The hub a command was read from is a credential slot. The viewer stamps it on every command of
  the data it reads (`WidgetData.stamped(slot:)`: values, item primaries and every control button) and a slot arriving in
  hub data is never believed (decoding a `WidgetValue` or a control button drops it). A command runs only under the slot
  it carries, so a widget picked on one hub never runs a device of another. **Unstamped commands are refused**: a command
  without a slot is dropped at run time (logged `unstamped`), the button stays inert.
- **Render harness.** `WidgetRenderTests` (macOS, `swift test`) draws every preset above with `WidgetDrawView` into PNGs,
  light and dark, at 170x170, 364x170 and 364x382 points. It runs only when `WIDGET_RENDER_OUT` names a directory.

## 6. Native status

The viewer decodes only v2 and interprets the tree in one host (branch `feat/widget-engine-1399`). The design list is
decoded one element at a time: an element that does not decode (a non-v2 document, a malformed tree) becomes a notice design
that keeps its id, is logged, and never empties the rest of the list. Every source of section 3 is read natively and
every calendar preset above exists.
Waiting on the hub: the v2 schema in `@dominevo/types` (including the `timeline` leaf and the calendar fields above), the
non-v2 refusal on preference save and library publish, `readValues` source routing and `series`, the admin gate, the presets served with `presetId`.

## Notes from the Swift implementation

- Extra primitive: `swatch` (a colour bar of an event). Extra box props: `shape` (rect, circle, capsule), `soft` (the fill
  at a quarter strength), `fillBind`, `dimUnless`, `stretch` (takes the remaining HEIGHT of the parent as `grow` takes
  the width, so a list of weeks fills the widget), `fillIf` (a flag field: the fill is drawn only while it is true, which
  is today's circle). A box lays out its room first (`grow` / `stretch`), then pads, fills and outlines that room.
  Extra text props: `inkBind` (the ink a bound field carries), `grow` (takes the rest of its row), `align` (`start |
  center | end`, inside that room) and `width` (a reserved width in characters of the text's own size, so a header cell
  and a column of figures share one width). Extra size: `xxs` (8 pt), the lines inside a dense grid cell.
- Calendar taps. Extra box props: `linkBind` (a text field of the bound item holding `day:YYYY-MM-DD` or `event:<id>`; the host
  wraps the box in a link to the Calendar app, on medium and large only, and a link never nests in another) and `dimWhileBusy`
  (the box is invalidatable content: it dims while an arrow's intent runs, only in a design with no device button). Both are
  absent from a design saved before them, which then behaves as it did. Presets are built natively; the hub keeps no copy.
- Devices widgets words (planning#1399, phase 1). `showIf` on a container (`row | column | grid | list`) or on a size
  tree's root: a flag field; false or absent leaves the node out of the draw (a hidden root draws nothing). A hidden node
  is not drawn but is still counted in the bound (the bound runs on the static tree). Inks `toneOn` (the ink the palette
  pairs with the bound item's tone fill, else the accent's) and `accentOn` (the accent's); a role without a pair of its own
  reads as its neighbour's (`live` as `info`, `favourite` as `danger`). A cut tree is logged once per design id and size
  class per process (design id, size class, counts of nodes dropped for depth / budget / refused while decoding).
  Notices about a design (an unreadable controls field, a control with neither icon nor label, an inert device button) are
  likewise written once per design, never once per render.
- A COMMAND comes only from data, never from the design document. `ref` is the ONLY target (the hub derives the authority
  from it). Shape (also the value of a `device.run` / `device.open` bind, and the optional `command` of a `readValues`
  answer): `{ ref: { kind: 'device', deviceId } | { kind: 'action', actionId }, action,
  operand?: { kind: 'none' } | { kind: 'number', value } | { kind: 'text', value } | { kind: 'step', value },
  guarded?: boolean }`. `step` is relative and resolved against the tile read at tap time. A command this build cannot read
  (an unknown `ref.kind`) is dropped and the reading kept; its button draws inert. `device.open` with an action ref is
  refused (logged once, button inert). Device buttons (`device.run`, `device.open`) stay inert in the widget until Phase 2
  lands the intents.
- Controls (`controls` leaf, a data field, not a document word), wire `[Control]` with `Control` =
  `{ kind: 'buttons', buttons: [Button] }` | `{ kind: 'stepper', minus: Button, value: string, plus: Button }` |
  `{ kind: 'chips', chips: [Button], selected?: string }` and `Button` = `{ id, icon?, label?, command? }`. An unknown kind
  or an unreadable item drops that control only, never the whole field; a button's unreadable `command` drops the command.
- The calendar's `weekNumbers` option is on by default: a leading column of ISO 8601 week numbers in the month grid (the
  week of the row's Thursday), reserved as an empty cell in the weekday header so the letters stay over the day columns.
- The preset fixtures in `Tests/Fixtures/presets/` are one file per template with every size class inside, not one file
  per template and size.
- What a face derives (planning#1617, planning#1628). A tree is stored as the designer wrote it; what depends on the room of a
  face is decided when it is drawn (`Core/WidgetFaces.swift`, `Core/WidgetCorner.swift`; the designer's preview does the same in
  `preview-faces.tsx` and `preview-corner.tsx`). So a design saved earlier takes these by itself, and an app without them draws the
  same tree as before:
  - round: a ring fills the face and writes its ends; ends too long to read lose their decimals first, then are left out; a zones
    design draws its bands on the arc; a full ring shows `style.icon` over the number, and "%" beside it; a plain value has under it
    the trend or a small line when another tree of the design draws one, else its unit;
  - corner: the value, and a curved gauge with its ends or a curved label;
  - rectangular: an arc beside its value writes its own ends; a trend's arrow has the change after it; a chart with marked extremes
    is taller, and writes their two numbers; the three rows take the name at the right, a grid its values' short names, each only
    where it fits.
- What a screen reader says is decided in `Core/WidgetSpoken.swift` from the source, not from what fitted: a gauge with its value
  inside says its name, the value with its unit and the range (also when the ends are not written), one beside its value only the
  range; a trend's arrow says the signed change, an end or an extreme which of the two it is.
- A gauge bound to `<key>.range` is coloured all along, with the value as a dot set apart on it. An app that does not know it
  reads only the key of a gauge's bind, and fills the arc up to the value.
- `<key>.lacksToday` (a flag) is true when a `today` end has no answer; `<key>.todayMissing` is the sentence said then. An app that
  does not know the flag leaves the box out. A plain value with a box behind `main.lacksToday` is what the designer reads back as
  "today's minimum and maximum under the value"; without it, `main.min` in a tree with no gauge is the three rows.
