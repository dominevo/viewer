import Foundation

public enum BrightnessAnswer: Equatable {
  case apply(Double)
  /// The app is not active: nothing happens.
  case ignore
  /// Not a number.
  case refuse
}

/// The level to give back: the one the screen had before the FIRST set, whoever sets after it.
public struct BrightnessHold {
  private var original: Double?

  public init() {}

  public mutating func set(_ value: Double, current: Double, active: Bool) -> BrightnessAnswer {
    if value.isNaN { return .refuse }
    if !active { return .ignore }
    if original == nil { original = current }
    return .apply(min(max(value, 0), 1))
  }

  /// The level to apply, once; `nil` when nothing was set since the last restore.
  public mutating func restore() -> Double? {
    defer { original = nil }
    return original
  }
}

public enum OutputKind: String {
  case wired, bluetooth, other
}

/// The ports the system names, as far as the rules tell them apart.
public enum OutputPort {
  case builtInSpeaker, builtInReceiver, headphones, lineOut, usbAudio, bluetoothA2DP, bluetoothHFP, bluetoothLE, other

  /// `nil` for the phone's own speakers: they neither appear nor leave.
  public var kind: OutputKind? {
    switch self {
    case .builtInSpeaker, .builtInReceiver: return nil
    case .headphones, .lineOut, .usbAudio: return .wired
    case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE: return .bluetooth
    case .other: return .other
    }
  }
}

public struct AudioOutput {
  public let port: OutputPort
  public let uid: String

  public init(port: OutputPort, uid: String) {
    self.port = port
    self.uid = uid
  }

  /// One headset has one address and a suffix per profile (music, call): without it, it is one output.
  var key: String {
    guard port.kind == .bluetooth, let dash = uid.lastIndex(of: "-") else { return uid }
    let suffix = uid[uid.index(after: dash)...]
    return suffix == "tacl" || suffix == "tsco" ? String(uid[..<dash]) : uid
  }
}

public struct OutputChange: Equatable {
  public let connected: Bool
  public let kind: OutputKind

  public init(connected: Bool, kind: OutputKind) {
    self.connected = connected
    self.kind = kind
  }
}

public enum RouteReason {
  case newDevice, oldDeviceGone
  /// A category, an override, a wake: the route moved and nothing was plugged or unplugged.
  case other
}

/// What a route change says: the outputs of one side that the other does not have, each once.
public func outputChanges(reason: RouteReason, previous: [AudioOutput], current: [AudioOutput]) -> [OutputChange] {
  let connected: Bool
  switch reason {
  case .newDevice: connected = true
  case .oldDeviceGone: connected = false
  case .other: return []
  }
  var seen = Set((connected ? previous : current).map(\.key))
  return (connected ? current : previous).compactMap { output in
    guard let kind = output.port.kind, seen.insert(output.key).inserted else { return nil }
    return OutputChange(connected: connected, kind: kind)
  }
}
