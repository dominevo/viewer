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

  /// At most this many batches are in flight at once: more than one batch only happens past `batchMax` items.
  static let concurrentBatches = 4

  /// The answers in the order of `sources`: batches of `batchMax`, a few at a time, joined back in order.
  public func values(for sources: [WidgetSource]) async -> [WidgetValue] {
    var batches: [[WidgetSource]] = []
    var rest = sources[...]
    while !rest.isEmpty {
      batches.append(Array(rest.prefix(WidgetValueWire.batchMax)))
      rest = rest.dropFirst(batches.last?.count ?? 0)
    }
    var answers: [WidgetValue] = []
    var refusal: HubRefusal?
    var next = 0
    while next < batches.count {
      let wave = Array(batches[next..<min(next + Self.concurrentBatches, batches.count)])
      next += wave.count
      let answered = await withTaskGroup(of: (Int, Read).self) { group in
        for (index, batch) in wave.enumerated() { group.addTask { (index, await read(batch)) } }
        var byIndex: [Int: Read] = [:]
        for await (index, answer) in group { byIndex[index] = answer }
        return byIndex
      }
      for index in wave.indices {
        answers += answered[index]?.values ?? []
        if refusal?.slotAction == nil, let seen = answered[index]?.refusal { refusal = seen }
      }
    }
    // The credential handler writes the slot's store: it is told once per call, from this task, never from a batch's own.
    if let credentials, let refusal { refusal.reportRefusal(token: credentials.token, to: onCredentialRefused) }
    return answers
  }

  /// One batch's answer and what the hub said about the credential.
  private struct Read {
    let values: [WidgetValue]
    let refusal: HubRefusal?
  }

  private func read(_ batch: [WidgetSource]) async -> Read {
    let failed = Read(values: [WidgetValue](repeating: .missing(.readFailed), count: batch.count), refusal: nil)
    guard let credentials, !credentials.isExpired(at: Date()),
      let request = WidgetValueWire.request(sources: batch, credentials: credentials),
      let response = try? await http.exchange(request)
    else { return failed }
    return Read(
      values: WidgetValueWire.decode(status: response.status, body: response.body, expected: batch.count),
      refusal: HubRefusal.of(status: response.status, body: response.body))
  }
}

/// Which stored credential a widget reads with. A list stamped with a slot belongs to ONE hub: only that slot's
/// credential is ever used, and without a usable one the answer is nil (never another hub's credential, which would
/// show or run another site's devices under this design). Only an unstamped list takes the first slot holding a
/// credential that has not expired (hub slots before the legacy one). A hub registered by an earlier build is stamped
/// with the legacy slot by the app (`registeredSlotHubKey`), so no fallback between slots exists here.
public enum WidgetCredentialPick {
  public static func pick(
    preferred: PushSlot?, slots: [PushSlot], read: (PushSlot) -> ApiCredentials?, now: Date
  ) -> (slot: PushSlot, credentials: ApiCredentials)? {
    let order = preferred.map { [$0] } ?? (slots.filter { !$0.isLegacy } + slots.filter(\.isLegacy))
    for slot in order {
      if let credentials = read(slot), !credentials.isExpired(at: now) { return (slot, credentials) }
    }
    return nil
  }

  /// Why `pick` found nothing, for the log: `no-credential` (every candidate slot is empty) or `expired`.
  public static func missReason(
    preferred: PushSlot?, slots: [PushSlot], read: (PushSlot) -> ApiCredentials?, now: Date
  ) -> String {
    let order = preferred.map { [$0] } ?? slots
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
      let ends = [range?.min, range?.max].compactMap { $0 } + (range?.zones ?? [])
      if ends.contains(where: \.readsToday) { item["today"] = true }
    }
    return item
  }
}
