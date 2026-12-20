import Foundation

/// The widget's read of the hub (planning#1353): `GET /trpc/deviceTiles.readValues` with the device credential the
/// extensions already hold (the `device-tiles` grant). One batch carries every binding a design needs, the gauge's
/// device-bound min and max included. Pure: no clock, no keychain; the transport is injected.
public enum WidgetValueWire {
  public static let procedure = "/trpc/deviceTiles.readValues"
  /// The hub takes at most this many items in one call (`WIDGET_VALUE_BATCH_MAX`; a spec in the app fails when this number drifts from the published one).
  public static let batchMax = 32
  public static let timeout: TimeInterval = 10

  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  /// nil for no source, more than `batchMax`, or an endpoint that is not https (the bearer never travels in the clear).
  public static func request(sources: [WidgetSource], credentials: ApiCredentials) -> URLRequest? {
    guard !sources.isEmpty, sources.count <= batchMax, credentials.endpoint.scheme?.lowercased() == "https" else {
      return nil
    }
    let items: [[String: Any]] = sources.map(\.readItem)
    guard let data = try? JSONSerialization.data(withJSONObject: ["json": ["items": items]], options: [.sortedKeys]),
      let encoded = String(data: data, encoding: .utf8)?.addingPercentEncoding(withAllowedCharacters: queryAllowed)
    else { return nil }
    let text = credentials.endpoint.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let url = URL(string: base + procedure + "?input=" + encoded) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "GET"
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  /// One entry that cannot be read is a failed read for that item only.
  private struct Lenient: Decodable {
    let value: WidgetValue?
    init(from decoder: Decoder) throws { value = try? WidgetValue(from: decoder) }
  }

  private struct Envelope: Decodable {
    struct Result: Decodable {
      struct Data: Decodable {
        struct Json: Decodable { let items: [Lenient] }
        let json: Json
      }
      let data: Data
    }
    let result: Result
  }

  /// One answer per asked item. A non-200 or an unreadable body, or an answer of another length, fails every item: it is
  /// never matched by guess. A null with no reason is "no value". Never a zero.
  public static func decode(status: Int, body: Data, expected: Int) -> [WidgetValue] {
    let failed = [WidgetValue](repeating: .missing(.readFailed), count: expected)
    guard status == 200, let envelope = try? JSONDecoder().decode(Envelope.self, from: body),
      envelope.result.data.json.items.count == expected
    else { return failed }
    return envelope.result.data.json.items.map { entry in
      guard let value = entry.value else { return .missing(.readFailed) }
      if value.value == nil, value.reason == nil { return .missing(.noValue) }
      return value
    }
  }
}

/// The hub client behind `WidgetValueSource`. No credential, a refused call or no answer is every value missing with a
/// reason, so a widget draws its empty state and never a made-up number.
public struct HubWidgetValueSource: WidgetValueSource, @unchecked Sendable {
  private let credentials: ApiCredentials?
  private let http: HTTPSending
  private let onCredentialRefused: CredentialRefusedHandler?

  public init(
    credentials: ApiCredentials?, http: HTTPSending = URLSessionHTTP(), onCredentialRefused: CredentialRefusedHandler? = nil
  ) {
    self.credentials = credentials
    self.http = http
    self.onCredentialRefused = onCredentialRefused
  }

  public func values(for sources: [WidgetSource]) async -> [WidgetValue] {
    var answers: [WidgetValue] = []
    var rest = sources[...]
    while !rest.isEmpty {
      let batch = Array(rest.prefix(WidgetValueWire.batchMax))
      rest = rest.dropFirst(batch.count)
      answers += await read(batch)
    }
    return answers
  }

  private func read(_ batch: [WidgetSource]) async -> [WidgetValue] {
    let failed = [WidgetValue](repeating: .missing(.readFailed), count: batch.count)
    guard let credentials, !credentials.isExpired(at: Date()),
      let request = WidgetValueWire.request(sources: batch, credentials: credentials),
      let response = try? await http.exchange(request)
    else { return failed }
    HubRefusal.of(status: response.status, body: response.body).reportRefusal(
      token: credentials.token, to: onCredentialRefused)
    return WidgetValueWire.decode(status: response.status, body: response.body, expected: batch.count)
  }
}

/// Which stored credential a widget reads with. A list stamped with a slot belongs to ONE hub: only that slot's
/// credential is ever used, and without a usable one the answer is nil (never another hub's credential, which would
/// show or run another site's devices under this design). The one exception is the legacy slot: a hub registered by an
/// earlier build keeps its credential there, so an empty hub slot falls back to it (and to no other hub's slot).
/// Only an unstamped list takes the first slot holding a credential that has not expired (hub slots before the legacy one).
public enum WidgetCredentialPick {
  public static func pick(
    preferred: PushSlot?, slots: [PushSlot], read: (PushSlot) -> ApiCredentials?, now: Date
  ) -> (slot: PushSlot, credentials: ApiCredentials)? {
    let order: [PushSlot]
    if let preferred {
      order = preferred.isLegacy ? [preferred] : [preferred, .legacy]
    } else {
      order = slots.filter { !$0.isLegacy } + slots.filter(\.isLegacy)
    }
    for slot in order {
      if let credentials = read(slot), !credentials.isExpired(at: now) { return (slot, credentials) }
    }
    return nil
  }

  /// Why `pick` found nothing, for the log: `no-credential` (every candidate slot is empty) or `expired`.
  public static func missReason(
    preferred: PushSlot?, slots: [PushSlot], read: (PushSlot) -> ApiCredentials?, now: Date
  ) -> String {
    let order = preferred.map { $0.isLegacy ? [$0] : [$0, .legacy] } ?? slots
    let held = order.compactMap(read)
    return held.isEmpty ? "no-credential" : "expired"
  }
}

/// Where a credential's endpoint points, as a class and never a host: `https-public`, `https-lan`, `http-public`, `http-lan`.
public enum EndpointClass {
  public static func of(_ url: URL) -> String {
    let scheme = url.scheme?.lowercased() == "https" ? "https" : "http"
    return "\(scheme)-\(isLAN(url.host?.lowercased() ?? "") ? "lan" : "public")"
  }

  private static func isLAN(_ host: String) -> Bool {
    if host.hasSuffix(".local") || host.hasSuffix(".lan") || (!host.contains(".") && !host.contains(":")) { return true }
    let parts = host.split(separator: ".").compactMap { Int($0) }
    guard parts.count == 4 else { return host.hasPrefix("fd") || host.hasPrefix("fe80") }
    return parts[0] == 10 || parts[0] == 127 || (parts[0] == 192 && parts[1] == 168) || (parts[0] == 169 && parts[1] == 254)
      || (parts[0] == 172 && (16...31).contains(parts[1]))
  }
}

extension WidgetSource {
  /// The item the hub's `readValues` takes for this source: a device read by id, cap and path; a node metric or a pipeline
  /// figure by its metric (admin only, the hub answers `not-visible` to anyone else).
  var readItem: [String: Any] {
    var item: [String: Any] = [:]
    switch kind {
    case .nodeMetric, .pipeline:
      item["source"] = kind == .pipeline ? "pipeline" : "node-metric"
      if let nodeId { item["nodeId"] = nodeId }
      if let metric { item["metric"] = metric }
    default:
      item["deviceId"] = deviceId
      if let cap { item["cap"] = cap }
      if let path { item["path"] = path }
    }
    return item
  }
}
