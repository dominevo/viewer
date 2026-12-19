import Foundation

/// A camera widget's picture (planning#1353): `GET /addon/snapshot/media/<deviceId>.jpg?cached=1&w=<width>` with the
/// device credential, the route the watch thumbnails already read (`WatchThumbnailWire`). Cache-only: a widget refresh
/// never wakes a camera, and a camera with no held frame answers 204 and draws its placeholder. Pure: the transport is
/// injected.
public enum WidgetSnapshotWire {
  public static let timeout: TimeInterval = 10
  /// The widths the hub's ladder serves that a widget uses: a small tile and a medium one.
  public static let smallWidth = 320
  public static let mediumWidth = 480
  /// A widget timeline entry is held in memory by the system: a picture larger than this is not drawn.
  public static let maxBytes = 1_500_000

  public static func width(for family: WidgetFamilyName) -> Int { family == .medium ? mediumWidth : smallWidth }

  /// nil for an id the route would not accept or an endpoint that is not https.
  public static func request(deviceId: Int, width: Int, credentials: ApiCredentials) -> URLRequest? {
    guard deviceId > 0,
      var request = HubRoute.request(
        .snapshot, segments: ["media", "\(deviceId).jpg"], method: "GET", credentials: credentials, timeout: timeout),
      let url = request.url, var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
    else { return nil }
    components.queryItems = [URLQueryItem(name: "cached", value: "1"), URLQueryItem(name: "w", value: String(width))]
    guard let withQuery = components.url else { return nil }
    request.url = withQuery
    return request
  }

  /// The picture of a 200, or nil: any other status, an empty or oversized body, or bytes that are not a JPEG (an error
  /// page is never drawn as a picture).
  public static func decode(status: Int, body: Data) -> Data? {
    guard status == 200, !body.isEmpty, body.count <= maxBytes, body.starts(with: [0xFF, 0xD8]) else { return nil }
    return body
  }
}

/// The seam a widget reads a camera's picture through.
public protocol WidgetSnapshotSource: Sendable {
  func snapshot(deviceId: Int, width: Int) async -> Data?
}

/// The hub client behind `WidgetSnapshotSource`. No credential, a refused call or no frame is no picture.
public struct HubWidgetSnapshotSource: WidgetSnapshotSource, @unchecked Sendable {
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

  public func snapshot(deviceId: Int, width: Int) async -> Data? {
    guard let credentials, !credentials.isExpired(at: Date()),
      let request = WidgetSnapshotWire.request(deviceId: deviceId, width: width, credentials: credentials),
      let response = try? await http.exchange(request)
    else { return nil }
    HubRefusal.of(status: response.status, body: response.body).reportRefusal(
      token: credentials.token, to: onCredentialRefused)
    return WidgetSnapshotWire.decode(status: response.status, body: response.body)
  }
}

extension WidgetDesignValues {
  /// The values of a design plus, for a camera snapshot design, the picture of its first pick.
  public static func read(
    _ design: WidgetDesign, values source: WidgetValueSource, snapshots: WidgetSnapshotSource, family: WidgetFamilyName
  ) async -> WidgetDesignValues {
    let values = await read(design, from: source)
    guard design.template == .cameraSnapshot, let id = design.primary?.deviceId else { return values }
    return values.with(snapshot: await snapshots.snapshot(deviceId: id, width: WidgetSnapshotWire.width(for: family)))
  }
}
