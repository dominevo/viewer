import Foundation

/// What a Live Activity shows (planning#1596): the document the hub seals for one phone. Names and titles come rendered in the
/// phone's language; no source is known here. Decoded tolerantly: a field this build does not know is ignored, a malformed one
/// is absent, a row without an id and a title is left out.
public struct LiveDocument: Equatable {
  /// The highest document version this build can draw.
  public static let version = 1
  public static let maxItems = 3

  public let group: String
  /// When the hub built it: "no update from home since".
  public let at: Date
  /// Rows the hub left out.
  public let more: Int
  public let items: [LiveItem]
  /// The person asked for no names on the Lock Screen.
  public let hideNames: Bool
  /// How the source would like its card drawn. No layout of this build uses it: the fixed ones are drawn whatever it says.
  public let design: LiveDesignRef?

  public init(
    group: String, at: Date, more: Int = 0, items: [LiveItem], hideNames: Bool = false, design: LiveDesignRef? = nil
  ) {
    self.group = group
    self.at = at
    self.more = more
    self.items = items
    self.hideNames = hideNames
    self.design = design
  }

  /// The row the Island and the Watch show: one that failed or waits for a person, then the soonest end, then the first.
  public var lead: LiveItem? {
    if let urgent = items.first(where: { $0.state == .failed || $0.state == .waiting }) { return urgent }
    let ending = items.filter { $0.state == .running && $0.endsAt != nil }
      .min { ($0.endsAt ?? .distantFuture) < ($1.endsAt ?? .distantFuture) }
    return ending ?? items.first { $0.state == .running } ?? items.first
  }

  public static func decode(_ data: Data) throws -> LiveDocument {
    guard let raw = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let version = LiveWire.number(raw["v"])
    else { throw LiveCardProblem.format }
    guard version < Double(Self.version + 1) else { throw LiveCardProblem.newer }
    let items = (raw["items"] as? [Any] ?? []).compactMap(LiveItem.decode)
    guard let group = LiveWire.text(raw["group"]), let at = LiveWire.date(raw["at"]), !items.isEmpty else {
      throw LiveCardProblem.format
    }
    let hidden = max(0, items.count - Self.maxItems)
    return LiveDocument(
      group: group, at: at, more: Int(min(max(LiveWire.number(raw["more"]) ?? 0, 0), 99)) + hidden,
      items: Array(items.prefix(Self.maxItems)), hideNames: raw["hideNames"] as? Bool ?? false,
      design: LiveDesignRef.decode(raw["design"]))
  }
}

/// The place of an addon's own card design in the document: `{v, key}`. The key names a design the phone keeps in its app group,
/// like a poster: a tree does not fit beside the content in the 4 KB of a push. `v` is the design's own version, apart from the
/// document's, so a design this build cannot draw never makes the card unreadable. Anything else in here is ignored.
public struct LiveDesignRef: Equatable {
  public let version: Int
  public let key: String

  public init(version: Int, key: String) {
    self.version = version
    self.key = key
  }

  static func decode(_ value: Any?) -> LiveDesignRef? {
    guard let raw = value as? [String: Any], let version = LiveWire.number(raw["v"]), let key = LiveWire.text(raw["key"]),
      let whole = Int(exactly: version)
    else { return nil }
    return LiveDesignRef(version: whole, key: key)
  }
}

public enum LiveState: String, Equatable {
  case queued, running, paused, waiting, done, failed
}

public struct LiveItem: Equatable {
  public let id: String
  public let title: String
  public let subtitle: String?
  /// A catalog key; the views draw the neutral icon for one they do not have.
  public let icon: String
  public let tone: GlyphTone
  public let state: LiveState
  public let startedAt: Date?
  public let endsAt: Date?
  /// The end is the hub's estimate from earlier runs, not the device's own word.
  public let endIsEstimate: Bool
  /// 0...1, only when the source measured it.
  public let fraction: Double?
  public let note: String?
  /// A hub artifact id: the app stores its picture in the app group, the views only read it.
  public let imageId: String?

  public init(
    id: String, title: String, subtitle: String? = nil, icon: String, tone: GlyphTone = .primary, state: LiveState = .running,
    startedAt: Date? = nil, endsAt: Date? = nil, endIsEstimate: Bool = false, fraction: Double? = nil, note: String? = nil,
    imageId: String? = nil
  ) {
    self.id = id
    self.title = title
    self.subtitle = subtitle
    self.icon = icon
    self.tone = tone
    self.state = state
    self.startedAt = startedAt
    self.endsAt = endsAt
    self.endIsEstimate = endIsEstimate
    self.fraction = fraction
    self.note = note
    self.imageId = imageId
  }

  static func decode(_ value: Any) -> LiveItem? {
    guard let raw = value as? [String: Any], let id = LiveWire.text(raw["id"]), let title = LiveWire.text(raw["title"]),
      let state = LiveWire.text(raw["state"]).flatMap(LiveState.init(rawValue:))
    else { return nil }
    return LiveItem(
      id: id, title: title, subtitle: LiveWire.text(raw["subtitle"]), icon: LiveWire.text(raw["icon"]) ?? ControlIcon.neutralKey,
      tone: GlyphTone.decode(raw["tone"], lit: true), state: state, startedAt: LiveWire.date(raw["startedAt"]),
      endsAt: LiveWire.date(raw["endsAt"]), endIsEstimate: LiveWire.text(raw["endsAtSource"]) == "estimate",
      fraction: LiveWire.number(raw["fraction"]).map { min(max($0, 0), 1) }, note: LiveWire.text(raw["note"]),
      imageId: LiveWire.text(raw["image"]).flatMap(HubRoute.artifactId(of:)).flatMap { BucketImageStore.isValidId($0) ? $0 : nil })
  }
}

/// Why a card cannot be drawn: every one shows "Open the app", and the reason goes to the log.
public enum LiveCardProblem: String, Error, Equatable {
  /// The keychain could not be read (a phone not unlocked since it started).
  case keychain
  /// No key of this phone is stored.
  case noKey = "no-key"
  /// Sealed for another key.
  case wrongKey = "wrong-key"
  /// Not an envelope, or changed on the way.
  case sealed
  /// Opened, but not a document.
  case format
  /// A document of a newer hub.
  case newer
}

public enum LiveCard: Equatable {
  case document(LiveDocument)
  case unreadable(LiveCardProblem)

  /// Opens a sealed content with the keys of this phone.
  public static func open(sealed: String, fingerprint: String?, resolver: PushKeyResolver) -> LiveCard {
    let candidates: [PushKeyCandidate]
    do { candidates = try resolver.candidates(fingerprint: fingerprint) } catch { return .unreadable(.keychain) }
    if candidates.isEmpty { return .unreadable(.noKey) }
    do {
      return .document(try LiveDocument.decode(try PushKeyResolver.decrypt(sealed, candidates: candidates).data))
    } catch let problem as LiveCardProblem {
      return .unreadable(problem)
    } catch EnvelopeError.keyUnwrapFailed {
      return .unreadable(.wrongKey)
    } catch {
      return .unreadable(.sealed)
    }
  }

  /// One word for the log: `ok`, or the problem.
  public var outcome: String {
    switch self {
    case .document: return "ok"
    case .unreadable(let problem): return problem.rawValue
    }
  }
}

enum LiveWire {
  static func text(_ value: Any?) -> String? { (value as? String).flatMap { $0.isEmpty ? nil : $0 } }

  static func number(_ value: Any?) -> Double? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(), number.doubleValue.isFinite else { return nil }
    return number.doubleValue
  }

  /// Epoch milliseconds.
  static func date(_ value: Any?) -> Date? {
    number(value).flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0 / 1000) : nil }
  }
}
