import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The running-appliance complication's pure half (planning#1369): the tile's `activity` block, what the "Running"
/// complication draws from it, and the entries its timeline carries. No network, no UI, no clock (the caller passes `now`).
///
/// The hub's `activity` is optional and decoded tolerantly: absent (or not an object) means the device has no activity,
/// and every field inside may be null. Times travel as epoch milliseconds and are held here as seconds since 1970.

// MARK: Wire

/// Where the end of a cycle comes from: the device's own report, or the hub's estimate from earlier cycles.
public enum WatchActivityEndSource: String, Codable, Equatable {
  case device
  case estimate
}

public struct WatchTileActivity: Codable, Equatable {
  /// 0...1 of the current cycle.
  /// The hub's verdict: true running, false stopped, nil unknown. Never inferred from the times or the progress.
  public let running: Bool?
  public let progress: Double?
  public let startedAt: Double?
  public let endsAt: Double?
  public let endsAtSource: WatchActivityEndSource?
  public let estimateSamples: Int?
  /// Energy of the CURRENT cycle only, in kWh.
  public let energyKwh: Double?
  public let lastEndedAt: Double?
  /// The hub's own words for the state of the cycle (the hero text of the activity).
  public let label: String?

  public init(
    running: Bool? = nil, progress: Double? = nil, startedAt: Double? = nil, endsAt: Double? = nil, endsAtSource: WatchActivityEndSource? = nil,
    estimateSamples: Int? = nil, energyKwh: Double? = nil, lastEndedAt: Double? = nil, label: String? = nil
  ) {
    self.running = running
    self.progress = progress.map { min(max($0, 0), 1) }
    self.startedAt = startedAt
    self.endsAt = endsAt
    self.endsAtSource = endsAtSource
    self.estimateSamples = estimateSamples
    self.energyKwh = energyKwh
    self.lastEndedAt = lastEndedAt
    self.label = label
  }

  /// nil for anything that is not an object; every field of an object is read on its own, a malformed one is nil.
  public static func decode(_ value: Any?) -> WatchTileActivity? {
    guard let raw = value as? [String: Any] else { return nil }
    func seconds(_ key: String) -> Double? { WatchTilesWire.double(raw[key]).map { $0 / 1000 } }
    let label = WatchTilesWire.text(raw["label"]).flatMap { $0.isEmpty ? nil : $0 }
    return WatchTileActivity(
      running: raw["running"] as? Bool, progress: WatchTilesWire.double(raw["progress"]), startedAt: seconds("startedAt"), endsAt: seconds("endsAt"),
      endsAtSource: (raw["endsAtSource"] as? String).flatMap(WatchActivityEndSource.init(rawValue:)),
      estimateSamples: WatchTilesWire.int(raw["estimateSamples"]), energyKwh: WatchTilesWire.double(raw["energyKwh"]),
      lastEndedAt: seconds("lastEndedAt"), label: label)
  }
}

// MARK: Metric

/// What the operator picked the complication to show.
public enum WatchRunningMetric: String, Codable, Equatable, CaseIterable {
  case remaining
  case since
  case endTime
  case progress
  case energy
}

// MARK: Look

public struct WatchRunningLook: Equatable {
  public enum Phase: Equatable {
    case prompt
    case unknown
    case notRunning
    case running
    case finished
  }

  /// The one thing the complication leads with. A countdown and an elapsed time are drawn by the system from their date
  /// (so they tick without a reload); everything else is a finished line.
  public enum Primary: Equatable {
    /// `end` in seconds since 1970; `estimate` draws the "~" prefix.
    case countdown(end: Double, estimate: Bool)
    /// `start` in seconds since 1970.
    case elapsed(start: Double)
    case text(String)
  }

  public let icon: String
  public let title: String
  public let tone: WatchTileTone
  public let phase: Phase
  public let primary: Primary
  /// The end time line ("Ends ~20:15"), only while running and only when the hub gave an end.
  public let endText: String?
  /// 0...1, only while running and only when the operator picked progress: circular and corner draw it as a gauge.
  public let progress: Double?
  /// The current cycle's energy, nil (hidden) when the hub has none or no cycle is running.
  public let energyText: String?

  public static func prompt(preferredLanguages: [String] = Locale.preferredLanguages) -> WatchRunningLook {
    WatchRunningLook(
      icon: WatchComplicationLook.promptIcon, title: WatchComplicationText.text(.appName, preferredLanguages: preferredLanguages),
      tone: .muted, phase: .prompt,
      primary: .text(WatchComplicationText.text(.chooseDevice, preferredLanguages: preferredLanguages)), endText: nil,
      progress: nil, energyText: nil)
  }

  /// `entry` is the device's last good read. A read too old, or no read, is Unknown and muted; a device without an
  /// `activity` or a null `running` is Unknown too: unknown must not read as stopped.
  public static func make(
    entry: WatchDeviceSnapshot?, metric: WatchRunningMetric, now: Double, lastReadFailed: Bool,
    timeZone: TimeZone = .current, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WatchRunningLook {
    func t(_ label: WatchComplicationText.Label) -> String {
      WatchComplicationText.text(label, preferredLanguages: preferredLanguages)
    }
    guard let entry else {
      return WatchRunningLook(
        icon: WatchTileIcon.key(nil), title: t(.deviceFallbackName), tone: .muted, phase: .unknown,
        primary: .text(t(.unknown)), endText: nil, progress: nil, energyText: nil)
    }
    let icon = WatchTileIcon.key(entry.icon)
    if WatchComplicationFreshness.isStale(readAt: entry.readAt, now: now, lastReadFailed: lastReadFailed) {
      return WatchRunningLook(
        icon: icon, title: entry.name, tone: .muted, phase: .unknown, primary: .text(t(.unknown)), endText: nil, progress: nil,
        energyText: nil)
    }
    let tone = WatchTileTone(rawValue: entry.tone) ?? .muted
    func time(_ at: Double, estimate: Bool = false) -> String {
      (estimate ? "~" : "") + WatchRunningText.clock(at, timeZone: timeZone, preferredLanguages: preferredLanguages)
    }
    func line(_ label: WatchComplicationText.Label, _ at: Double, estimate: Bool = false) -> String {
      WatchComplicationText.text(label, ["time": time(at, estimate: estimate)], preferredLanguages: preferredLanguages)
    }

    // Only the hub's own verdict decides: no block, or a null `running`, is Unknown (never "Not running").
    guard let activity = entry.activity, let isRunning = activity.running else {
      return WatchRunningLook(
        icon: icon, title: entry.name, tone: .muted, phase: .unknown, primary: .text(t(.unknown)), endText: nil, progress: nil,
        energyText: nil)
    }
    guard isRunning else {
      // Stopped: when the last cycle ended, never a bare "Stopped".
      if let ended = activity.lastEndedAt {
        return WatchRunningLook(
          icon: icon, title: entry.name, tone: tone, phase: .finished, primary: .text(line(.runningFinished, ended)),
          endText: nil, progress: nil, energyText: nil)
      }
      return WatchRunningLook(
        icon: icon, title: entry.name, tone: tone, phase: .notRunning, primary: .text(t(.runningNotRunning)), endText: nil,
        progress: nil, energyText: nil)
    }

    let estimate = activity.endsAtSource == .estimate
    let end = activity.endsAt.flatMap { $0 > now ? $0 : nil }
    // The end line outlives the end: from `endsAt` until the hub refreshes it still says when the cycle was due.
    let endText = activity.endsAt.map { line(.runningEnds, $0, estimate: estimate) }
    let energy = activity.energyKwh.map { WatchRunningText.energy($0, preferredLanguages: preferredLanguages) }
    // What the hub says about the state, when the picked metric has no value: never an invented one.
    let fallback = WatchRunningLook.Primary.text(activity.label ?? WatchComplicationLook.line(of: entry))

    var primary = fallback
    var gauge: Double?
    switch metric {
    case .remaining:
      if let end { primary = .countdown(end: end, estimate: estimate) }
      else if let endText { primary = .text(endText) }
      else if let start = activity.startedAt { primary = .elapsed(start: start) }
    case .since:
      if let start = activity.startedAt { primary = .elapsed(start: start) }
    case .endTime:
      if let endText { primary = .text(endText) }
    case .progress:
      if let value = activity.progress {
        gauge = value
        primary = .text(WatchRunningText.percent(value, preferredLanguages: preferredLanguages))
      }
    case .energy:
      if let energy { primary = .text(energy) }
    }
    return WatchRunningLook(
      icon: icon, title: entry.name, tone: tone, phase: .running, primary: primary, endText: endText, progress: gauge,
      energyText: energy)
  }
}

// MARK: Text

public enum WatchRunningText {
  static func locale(_ preferredLanguages: [String]) -> Locale {
    Locale(identifier: preferredLanguages.first ?? "en")
  }

  /// A wall-clock time ("20:15"), in the reader's language and time zone.
  public static func clock(_ seconds: Double, timeZone: TimeZone, preferredLanguages: [String]) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale(preferredLanguages)
    formatter.timeZone = timeZone
    formatter.dateStyle = .none
    formatter.timeStyle = .short
    return formatter.string(from: Date(timeIntervalSince1970: seconds))
  }

  public static func energy(_ kwh: Double, preferredLanguages: [String]) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale(preferredLanguages)
    formatter.numberStyle = .decimal
    formatter.maximumFractionDigits = kwh < 10 ? 2 : 1
    formatter.minimumFractionDigits = 0
    let value = formatter.string(from: NSNumber(value: kwh)) ?? String(kwh)
    return WatchComplicationText.text(.runningEnergy, ["value": value], preferredLanguages: preferredLanguages)
  }

  public static func percent(_ fraction: Double, preferredLanguages: [String]) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale(preferredLanguages)
    formatter.numberStyle = .percent
    formatter.maximumFractionDigits = 0
    return formatter.string(from: NSNumber(value: fraction)) ?? "\(Int(fraction * 100))%"
  }
}

// MARK: Timeline

public enum WatchRunningTimeline {
  /// The moments the widget draws an entry for: the ones of a device complication, and the moment the end passes, when
  /// the countdown is over and the line must change without a reload.
  public static func entryDates(entry: WatchDeviceSnapshot?, now: Double, lastReadFailed: Bool) -> [Double] {
    var dates = WatchComplicationTimeline.entryDates(readAt: entry?.readAt, now: now, lastReadFailed: lastReadFailed)
    if let readAt = entry?.readAt, let end = entry?.activity?.endsAt, end > now {
      let limit = lastReadFailed ? WatchComplicationFreshness.maxAgeAfterFailure : WatchComplicationFreshness.maxAge
      if end < readAt + limit { dates.append(end) }
    }
    return dates.sorted()
  }
}

// MARK: Picker

public enum WatchRunningPicker {
  /// The ids the picker's hub read asks for, in order: the devices first, then the favourites, rooms and containers'
  /// children. A camera carries no activity and never competes for the bounded read, however many there are.
  public static func wanted(favourites: [Int], sections: WatchSections) -> [Int] {
    let cameras = Set(sections.cameras)
    let others = WatchSections(cameras: [], devices: sections.devices, rooms: sections.rooms, containers: sections.containers)
    return (sections.devices + WatchHomeRows.wanted(favourites: favourites, sections: others)).reduce(into: [Int]()) {
      if !cameras.contains($1), !$0.contains($1) { $0.append($1) }
    }
  }

  /// The devices whose tile carries an `activity`, in the device picker's order.
  public static func order(_ snapshot: WatchComplicationSnapshot) -> [WatchDeviceSnapshot] {
    WatchComplicationPicker.order(snapshot).filter { $0.activity != nil }
  }
}
