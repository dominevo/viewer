import Foundation

// The middle area of an expanded notification that an app describes (planning#1502). The hub answers `content/<dlv>` with
// a tree of the widget engine's primitives and the data it was frozen with when the notification was made; this file
// turns that answer into a design with NO source (everything it binds is already in `WidgetData`) or refuses the whole
// content with a named reason. A half-drawn area is never an outcome: the notification then shows title and text, as
// it did before content existed. Nothing here logs content: a reason word is all that leaves.

/// Why an area is not drawn. Every case is a log word (`rawValue`); none carries a text of the content.
public enum ContentRefusal: String, Error, Equatable, Sendable {
  // The answer itself.
  case tooLarge = "too-large"
  case notJSON = "not-json"
  case badShape = "bad-shape"
  case newerVersion = "newer-version"
  case newerRenderer = "newer-renderer"
  // The data.
  case unknownFieldType = "unknown-field-type"
  case badField = "bad-field"
  case reservedHead = "reserved-head"
  // The tree.
  case noTree = "no-tree"
  case interactiveNode = "interactive-node"
  case unsupportedNode = "unsupported-node"
  case needsSource = "needs-source"
  case treeTooLarge = "tree-too-large"
  // The exchange.
  case gone
  case noAccess = "no-access"
  case unauthorized
  case unsupportedHub = "unsupported-hub"
  case unavailable
  case noCredentials = "no-credentials"
}

/// The bounds of the area, each a named constant.
public enum NotificationContentLimits {
  /// The whole answer, judged before it is decoded. The hub refuses a larger content when the notification is made.
  public static let maxBytes = 64 * 1024
  /// The tallest the area gets, in points at the notification's width; what is past it is clipped and logged.
  public static let maxHeight: Double = 360
  /// The text scale the host applies at the largest accessibility sizes: past it the area clips instead of growing.
  public static let maxTextScale: Double = 2

  public struct Fit: Equatable, Sendable {
    public let points: Double
    public let clipped: Bool
    public init(points: Double, clipped: Bool) {
      self.points = points
      self.clipped = clipped
    }
  }

  /// The height the area takes for a natural height (at the scaled layout width) and the text scale.
  public static func height(natural: Double, scale: Double) -> Fit {
    let wanted = natural * scale
    return wanted > maxHeight ? Fit(points: maxHeight, clipped: true) : Fit(points: wanted, clipped: false)
  }

  /// The Dynamic Type factor the host zooms the drawn tree by: never below 1, never above `maxTextScale`.
  public static func textScale(_ factor: Double) -> Double { min(max(factor, 1), maxTextScale) }
}

public struct NotificationContent: Equatable, Sendable {
  /// The one design every content is drawn as (its tree has one size: the area is as wide as the notification).
  public static let sizeClass = WidgetSizeClass.large
  public let design: WidgetDesign
  public let data: WidgetData

  public init(design: WidgetDesign, data: WidgetData) {
    self.design = design
    self.data = data
  }

  /// The tree resolved against its frozen data; the host only paints it.
  public func draw(locale: Locale = .current, languages: [String] = Locale.preferredLanguages) -> WidgetDraw {
    WidgetInterpreter(design: design, data: data, locale: locale, languages: languages).draw(Self.sizeClass)
  }
}

public enum NotificationContentWire {
  /// The answer version this build reads.
  public static let supportedVersion = 1
  /// The head the content binds records under is reserved for the design itself (`design.name`...).
  static let reservedHead = "design"

  public static func decode(_ body: Data) -> Result<NotificationContent, ContentRefusal> {
    guard body.count <= NotificationContentLimits.maxBytes else { return .failure(.tooLarge) }
    guard (try? JSONSerialization.jsonObject(with: body)) != nil else { return .failure(.notJSON) }
    guard let head = try? JSONDecoder().decode(Head.self, from: body) else { return .failure(.badShape) }
    guard head.v == supportedVersion else { return .failure(head.v > supportedVersion ? .newerVersion : .badShape) }
    if (head.minRenderer ?? 1) > WidgetDesign.rendererVersion { return .failure(.newerRenderer) }
    let decoder = JSONDecoder.widget()
    guard let guardState = decoder.userInfo[.widgetGuard] as? WidgetDecodeGuard else { return .failure(.badShape) }
    let parsed: Parsed
    do {
      parsed = try decoder.decode(Parsed.self, from: body)
    } catch let refusal as ContentRefusal {
      return .failure(refusal)
    } catch {
      return .failure(.noTree)
    }
    if guardState.refused > 0 { return .failure(.treeTooLarge) }
    if let refusal = audit(parsed.tree) { return .failure(refusal) }
    let design = WidgetDesign(
      id: "notification-content", name: "notification-content", families: [NotificationContent.sizeClass], sources: [],
      sizes: [NotificationContent.sizeClass: parsed.tree])
    return .success(NotificationContent(design: design, data: parsed.data))
  }

  // MARK: Tree

  /// Node kinds a notification never draws: a tap has nowhere to land in it.
  private static let interactiveKinds: Set<String> = ["button", "controls", "image", "link"]

  /// The first thing in the tree that is not allowed, nil for a tree that is drawn whole. A node the decoder could not
  /// read (`unsupported`) refuses the content: the engine would draw a notice in its place.
  static func audit(_ node: WidgetNode) -> ContentRefusal? {
    switch node {
    case .tagged(_, let inner): return audit(inner)
    case .stack(_, _, _, let box, let children), .grid(_, _, let box, let children):
      if box.linkBind != nil { return .interactiveNode }
      return children.lazy.compactMap(audit).first
    case .list(_, _, _, _, _, _, let box, let item, let overflow, let empty):
      if box.linkBind != nil { return .interactiveNode }
      return [item, overflow, empty].lazy.compactMap { $0 }.compactMap(audit).first
    case .gauge(_, _, _, _, let center, _, _): return center.flatMap(audit)
    case .button, .controls, .image: return .interactiveNode
    case .value, .sparkline, .deviceTile: return .needsSource
    case .unsupported(let kind):
      if kind == "limit" { return .treeTooLarge }
      return interactiveKinds.contains(kind) ? .interactiveNode : .unsupportedNode
    case .spacer, .text, .icon, .swatch, .timeline: return nil
    }
  }

  // MARK: Envelope

  private struct Head: Decodable {
    let v: Int
    let minRenderer: Int?
  }

  private struct Parsed: Decodable {
    let tree: WidgetNode
    let data: WidgetData

    private enum Key: String, CodingKey { case tree, data }
    private enum DataKey: String, CodingKey { case records, collections }

    init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: Key.self)
      guard container.contains(.tree) else { throw ContentRefusal.noTree }
      tree = try container.decode(WidgetNode.self, forKey: .tree)
      let inner = try container.nestedContainer(keyedBy: DataKey.self, forKey: .data)
      let records = try inner.decode([String: [String: WireField]].self, forKey: .records)
      let collections = try inner.decode([String: [[String: WireField]]].self, forKey: .collections)
      guard !records.keys.contains(NotificationContentWire.reservedHead),
        !collections.keys.contains(where: { $0.split(separator: ".").first.map(String.init) == NotificationContentWire.reservedHead })
      else { throw ContentRefusal.reservedHead }
      data = WidgetData(
        records: records.mapValues { $0.mapValues(\.field) }, collections: collections.mapValues { $0.map { $0.mapValues(\.field) } })
    }
  }

  // MARK: Fields

  /// `{t, v}`: the six types a notification's data has. Any other word, and a value that is not its type's, refuses.
  private struct WireField: Decodable {
    let field: WidgetField

    private enum Key: String, CodingKey { case t, v }
    /// The inks that are a palette word; the data inks resolve against an item and a design this content has not.
    private static let plainInks: Set<WidgetInk> = [
      .foreground, .muted, .subtle, .primary, .success, .warning, .danger, .info, .live, .favourite, .onPicture,
    ]

    init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: Key.self)
      guard let type = try? container.decode(String.self, forKey: .t) else { throw ContentRefusal.badField }
      do {
        switch type {
        case "text": field = .text(try container.decode(String.self, forKey: .v))
        case "number": field = .number(try container.decode(Double.self, forKey: .v))
        case "flag": field = .flag(try container.decode(Bool.self, forKey: .v))
        case "ink":
          guard let ink = WidgetInk(rawValue: try container.decode(String.self, forKey: .v)), Self.plainInks.contains(ink)
          else { throw ContentRefusal.badField }
          field = .ink(ink)
        case "color":
          let hex = try container.decode(String.self, forKey: .v)
          guard Self.isHexColor(hex) else { throw ContentRefusal.badField }
          field = .color(hex)
        case "items": field = .items(try container.decode([[String: WireField]].self, forKey: .v).map { $0.mapValues(\.field) })
        default: throw ContentRefusal.unknownFieldType
        }
      } catch is DecodingError {
        throw ContentRefusal.badField
      }
    }

    private static func isHexColor(_ text: String) -> Bool {
      text.count == 7 && text.hasPrefix("#") && text.dropFirst().allSatisfy(\.isHexDigit)
    }
  }
}
