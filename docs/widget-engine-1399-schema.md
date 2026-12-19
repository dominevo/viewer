# Widget engine 1399: schema and wire proposal (additive to `WidgetDesign` v1)

For dominevo/planning#1399. The native side (`WidgetDesign.swift`, `WidgetValue*.swift`, `Calendar*.swift`,
`WatchActivity.swift`) already decodes these shapes; the server can adopt them verbatim in `WidgetDesignSchema` and the
snapshot producers. Everything is additive: `version` stays `1`, no existing field changes meaning, and a build that
does not know a word draws the "update the app" notice for that design (it never fails the list).

## 1. Design fields

### Templates (closed set grows by three)

| template | draws |
| --- | --- |
| `list` | up to `limit` common device tiles (icon, name, state text, tone), one row each. Families: small (3), medium (4), large (8). |
| `sparkline` | the latest value of ONE binding and a line over its `series`. Without a series it draws the value alone. |
| `calendar` | agenda / day / week / month with `‹ Today ›` navigation, week numbers, palette. Families: small, medium, large, accessoryRectangular, accessoryCircular. |

Existing templates (`device-state`, `value`, `gauge`, `camera-snapshot`, `multi`) are unchanged; `value`, `gauge`,
`multi` and `sparkline` accept the new binding sources below.

### Families

`large` is added to `WIDGET_FAMILIES` (the month view and an 8-row list need it).

### Binding (`WidgetBindingSchema`)

```
{
  key: string,
  source?: 'device' | 'running' | 'node-metric' | 'pipeline' | 'calendar',   // absent = 'device'
  deviceId?: int,        // required when source is 'device'; optional for 'running'; absent otherwise
  cap?: string, path?: string,           // device slice (unchanged)
  label?: string,                        // caption inside multi / list (unchanged)
  nodeId?: string,       // node-metric: one node; absent = the cluster aggregate
  metric?: string,       // node-metric and pipeline, see below
  ids?: string[]         // calendar: calendar ids of the source named by `key`; absent or empty = all
}
```

A binding with a `source` this build does not know decodes as unsupported; a design whose first binding is unsupported
draws the notice. `deviceId` is omitted (not sent as 0) when the source has no device.

| source | meaning | admin only |
| --- | --- | --- |
| `device` | the existing slice read | no |
| `running` | the appliance activity of a device (`WatchTileActivity`: running, progress, startedAt, endsAt, energyKwh, lastEndedAt, label). With `deviceId`: that device. Without: every running device, ordered by `endsAt` (the `list` template reads this) | no |
| `node-metric` | a node metric, `metric` in `cpu`, `memory`, `load`, `disk`, `temperature`, `nodes-online` | yes |
| `pipeline` | a pipeline metric, `metric` in `fps`, `queue`, `latency`, `active-cameras`, `dropped`, `status` | yes |
| `calendar` | calendars of one source: `key: 'hub'` reads `calendarsRead` (the existing `listCalendars` / `listEvents`), `key: 'phone'` is filled by the phone (EventKit), never by the hub | no |

A `calendar` design with no `calendar` bindings reads both sources, all calendars.

### `limit?: int` (1..8)

How many tiles a `list` draws at most; absent = what the family holds.

### `calendar?: object` (only for the `calendar` template)

```
{
  view: 'agenda' | 'day' | 'week' | 'month',            // default 'agenda'; a size that cannot hold it falls back to its default
  firstWeekday: 'auto' | 'monday' | 'sunday' | 'saturday',  // default 'auto' (the locale)
  weekNumbers: boolean,                                  // default false; ISO week number in the week and month views
  palette: 'calendar' | 'mono'                           // 'calendar' = each event in its calendar colour (default); 'mono' = `style.colorRole`
}
```

Navigation (`‹ Today ›`) is native state per design id (App Group); it is not part of the design.

## 2. Snapshot wire

All reads use the extension's device credential, tRPC GET with `?input={"json":...}`, the envelope the widget already
reads.

### 2.1 `device`, `node-metric`, `pipeline`: `deviceTiles.readValues` (existing procedure)

Item (additive; `deviceId` becomes optional):

```
{ source?: 'device'|'node-metric'|'pipeline', deviceId?: int, cap?: string, path?: string, nodeId?: string, metric?: string }
```

Answer per item is the existing `WidgetValue`, plus one optional field:

```
{ value: number|string|boolean|null, quantity?: string, display?: { unit?, precision? }, reason?: 'not-visible'|'no-binding'|'no-value'|'read-failed',
  series?: number[] }    // NEW: oldest first, base unit, at most 48 points, evenly spaced; used by `sparkline`
```

- A non-admin credential reading `node-metric` / `pipeline` gets `{ value: null, reason: 'not-visible' }` (the existing
  reason), never an error: the widget draws "—".
- `quantity` / `display` are resolved like a device slice (`percent`, `duration`, `rate`, `temperature`, `count`).
- `pipeline` `status` answers a text (`ok` | `degraded` | `down`), drawn through the state words.
- The answer has exactly one entry per item, in order (unchanged rule).

### 2.2 `running` (all running devices): `deviceTiles.getRunning` (new)

Input: `{ deviceIds?: int[], limit?: int (<= 8), locale: 'en'|'it' }`. Output: EXACTLY the `getTiles` answer shape
(`{ tiles: Tile[], revision?: string }`), where every `Tile` is the common tile the watch and the phone already draw
(`ref`, `authority`, `kind`, `icon`, `name`, `stateText`, `value?`, `tone`, `state`, `animation`, `activity?`...), limited
to tiles whose `activity.running === true`, ordered by `activity.endsAt` ascending (nulls last). With `deviceIds`: only
those devices, in that order, running or not. Empty list = nothing is running (an answer, not a failure).

### 2.3 `list` of devices: `deviceTiles.getTiles` (existing)

The `list` template reads its `source: 'device'` bindings with the existing batched `getTiles` (`deviceIds`, `locale`).
Entries the hub does not show come back `null` and are skipped.

### 2.4 `calendar`

No new wire. `calendarsRead.listCalendars` / `listEvents` as `CalendarWire` decodes them today (grant: the extension read
cap, <= 62 days and <= 500 events per call). The phone's calendars are read on the device.

## 3. Presets

A preset is a normal design the hub serves with a `presetId`; the viewer lets the operator duplicate and edit it. Presets
that read `node-metric` or `pipeline` are offered to administrators only.

## 4. Native status

Decode and rendering of everything above is in the viewer (branch `feat/widget-engine-1399`). Pending on the hub:
`WidgetDesignSchema` words, `readValues` source routing and `series`, `getRunning`, the admin gate, the presets.
