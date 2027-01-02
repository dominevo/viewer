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
  /// The answer block (`ask`, planning#1504) is not one this build reads whole: a limit, a duplicate id, a `correct` that
  /// is not a choice, a wrong number of end titles, a key the contract does not have.
  case badAsk = "bad-ask"
  // The tree.
  case noTree = "no-tree"
  case interactiveNode = "interactive-node"
  case unsupportedNode = "unsupported-node"
  case needsSource = "needs-source"
  case treeTooLarge = "tree-too-large"
  /// The root draws a card, an outline, a shape or a background: the card is the host's, the same for every app.
  case rootBox = "root-box"
  // The exchange.
  case gone
  case noAccess = "no-access"
  case unauthorized
  case unsupportedHub = "unsupported-hub"
  case unavailable
  case noCredentials = "no-credentials"
  /// The watch only: the content asks a question, and those are answered on the phone.
  case askOnPhone = "ask-on-phone"
}

/// The bounds of the area, each a named constant.
public enum NotificationContentLimits {
  /// The whole answer, judged before it is decoded. The hub refuses a larger content when the notification is made.
  public static let maxBytes = 64 * 1024
  /// The tallest the area gets, in points at the notification's width; what is past it is clipped and logged.
  public static let maxHeight: Double = 360
  /// The same for an area that draws a pager (planning#1550): two lists of four rows with a pager each need more than
  /// `maxHeight` at the default text size. Long pages can need more than this too; `area` then draws no pager at all.
  public static let maxPagedHeight: Double = 560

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
  /// A height or width that is not a finite number of points (NaN, infinite) reads as no room at all; a negative one too.
  public static func height(natural: Double, scale: Double, cap: Double = maxHeight) -> Fit {
    let factor = textScale(scale)
    if natural == .infinity { return Fit(points: cap, clipped: true) }
    guard natural.isFinite, natural > 0 else { return Fit(points: 0, clipped: false) }
    let wanted = natural * factor
    return wanted > cap ? Fit(points: cap, clipped: true) : Fit(points: wanted, clipped: false)
  }

  /// The text scale an area is drawn at, and the height it takes there: one value for the size, the placement and the zoom.
  public struct ScaleFit: Equatable, Sendable {
    public let scale: Double
    public let points: Double
    /// The area is cut at the cap even at the lowest scale.
    public let clipped: Bool
    public init(scale: Double, points: Double, clipped: Bool) {
      self.scale = scale
      self.points = points
      self.clipped = clipped
    }
  }

  /// How many steps lie between the user's scale and the floor of 1: the search tries at most `scaleSteps + 1` scales.
  public static let scaleSteps = 8

  /// The user's text scale, lowered to the largest step at which the whole area fits `cap`, never below 1. `measure`
  /// is the natural height of the area at a scale, laid out at the notification's width over that scale (text wraps, so the
  /// height is not proportional). Only an area too tall even at 1 is clipped, at the cap.
  public static func fit(userScale: Double, cap: Double = maxHeight, measure: (Double) -> Double) -> ScaleFit {
    let start = textScale(userScale)
    let floor = min(1, start)
    let steps = start > floor ? scaleSteps : 0
    var last = ScaleFit(scale: floor, points: 0, clipped: false)
    for index in 0...steps {
      let scale = index == steps ? floor : start - (start - floor) * Double(index) / Double(steps)
      let result = height(natural: measure(scale), scale: scale, cap: cap)
      last = ScaleFit(scale: scale, points: result.points, clipped: result.clipped)
      if !result.clipped { return last }
    }
    return last
  }

  /// What an area draws and how large: always read together, because the fit of one tree says nothing of another.
  public struct Area: Equatable, Sendable {
    public let draw: WidgetDraw
    public let fit: ScaleFit
    /// What the host adds around the tree (`NotificationContent.cardInset`), in points before the text scale.
    public let inset: Double
    public init(draw: WidgetDraw, fit: ScaleFit, inset: Double = 0) {
      self.draw = draw
      self.fit = fit
      self.inset = inset
    }
  }

  /// The area of `draw` at the user's text scale. A tree with a pager may be `maxPagedHeight` tall; one still cut there at
  /// the lowest scale would lose the pager at its foot and hide rows behind arrows nobody can reach, so it is drawn
  /// without pagers, under the cap of every other area. `measure` is the natural height of a tree at a scale.
  public static func area(of draw: WidgetDraw, userScale: Double, inset: Double = 0, measure: (WidgetDraw, Double) -> Double) -> Area {
    if draw.hasPager {
      let paged = fit(userScale: userScale, cap: maxPagedHeight) { measure(draw, $0) }
      if !paged.clipped { return Area(draw: draw, fit: paged, inset: inset) }
    }
    let plain = draw.unpaged
    return Area(draw: plain, fit: fit(userScale: userScale) { measure(plain, $0) }, inset: inset)
  }

  /// The natural height of a tree with the host's inset around it. A tree that draws nothing stays nothing: an inset
  /// alone is never a card.
  public static func inset(natural: Double, by inset: Double) -> Double {
    guard natural.isFinite, natural > 0 else { return natural }
    return natural + 2 * max(0, inset)
  }

  /// The Dynamic Type factor the host zooms the drawn tree by: never below 1, never above `maxTextScale`; a factor that is
  /// not a number is the unscaled one.
  public static func textScale(_ factor: Double) -> Double {
    guard factor.isFinite else { return factor == .infinity ? maxTextScale : 1 }
    return min(max(factor, 1), maxTextScale)
  }

  /// The width the tree is laid out at: the proposal when it is a finite positive one, the notification's usual width
  /// otherwise (a host asked with no width, a zero one, NaN or infinity).
  public static func layoutWidth(_ proposed: Double?) -> Double {
    guard let proposed, proposed.isFinite, proposed > 0 else { return fallbackWidth }
    return proposed
  }

  /// The width assumed when the system proposes none.
  public static let fallbackWidth: Double = 320
}

public struct NotificationContent: Equatable, Sendable {
  /// The one design every content is drawn as (its tree has one size: the area is as wide as the notification).
  public static let sizeClass = WidgetSizeClass.large
  public let design: WidgetDesign
  public let data: WidgetData
  /// The answer block drawn below the tree (planning#1504); nil for a content that asks nothing.
  public let ask: AskBlock?
  /// The line the OPENED notification shows under its title in place of the text (planning#1818); nil for a content that
  /// has none, and then the text is there as before. The closed notification never reads it.
  public let summary: String?

  public init(design: WidgetDesign, data: WidgetData, ask: AskBlock? = nil, summary: String? = nil) {
    self.design = design
    self.data = data
    self.ask = ask
    self.summary = summary
  }

  /// The inset the host gives a tree that brings none: the question's own (`AskBlockView.padding`).
  public static let hostInset = PanelMargins.side

  /// What the host adds around the tree on its card. Nothing for a tree that pads itself: its root, or a container
  /// right under it (a colour bar that touches the card's edge beside a padded column of text), already decided where
  /// the content stands. A bare tree would touch the card's edge, so it gets the inset of the question.
  public var cardInset: Double {
    guard let root = design.sizes[Self.sizeClass] else { return 0 }
    return NotificationContentWire.padsItself(root) ? 0 : Self.hostInset
  }

  /// The tree resolved against its frozen data; the host only paints it.
  public func draw(locale: Locale = .current, languages: [String] = Locale.preferredLanguages) -> WidgetDraw {
    WidgetInterpreter(design: design, data: data, locale: locale, languages: languages).draw(Self.sizeClass)
  }
}

public enum NotificationContentWire {
  /// The answer version this build reads.
  public static let supportedVersion = 1
  /// The content renderer this build is: what `minRenderer` of an answer counts. It is not the widgets' renderer version
  /// (`WidgetDesign.rendererVersion`): content renderer 1 reads `divider` and `divided` as well as the widget vocabulary,
  /// renderer 2 the optional `ask` block (planning#1504). A content without `ask` still names 1 and reads as before.
  /// `paged` on a list (planning#1550) is read without a version of its own: a build that does not know it draws the
  /// list's first rows and its "+N" mark, so nothing has to be refused.
  public static let rendererVersion = 2
  /// The head the content binds records under is reserved for the design itself (`design.name`...).
  static let reservedHead = "design"

  public static func decode(_ body: Data) -> Result<NotificationContent, ContentRefusal> {
    guard body.count <= NotificationContentLimits.maxBytes else { return .failure(.tooLarge) }
    guard let document = try? JSONSerialization.jsonObject(with: body) else { return .failure(.notJSON) }
    guard let head = try? JSONDecoder().decode(Head.self, from: body) else { return .failure(.badShape) }
    guard head.v == supportedVersion else { return .failure(head.v > supportedVersion ? .newerVersion : .badShape) }
    if (head.minRenderer ?? 1) > rendererVersion { return .failure(.newerRenderer) }
    let decoder = JSONDecoder.widget()
    decoder.userInfo[.widgetContent] = true
    guard let guardState = decoder.userInfo[.widgetGuard] as? WidgetDecodeGuard else { return .failure(.badShape) }
    let parsed: Parsed
    do {
      parsed = try decoder.decode(Parsed.self, from: body)
    } catch let refusal as ContentRefusal {
      return .failure(refusal)
    } catch {
      return .failure(.badShape)
    }
    if guardState.refused > 0 { return .failure(.treeTooLarge) }
    // A child, an item, an overflow, an empty or a centre the decoder could not read: the area would be drawn with a hole.
    if guardState.malformed > 0 { return .failure(.badShape) }
    if let refusal = auditRoot(parsed.tree) ?? audit(parsed.tree) { return .failure(refusal) }
    let design = WidgetDesign(
      id: "notification-content", name: "notification-content", families: [NotificationContent.sizeClass], sources: [],
      sizes: [NotificationContent.sizeClass: parsed.tree])
    // Absent is a content that asks nothing; present and not a whole block refuses everything, the tree included.
    var ask: AskBlock?
    if let raw = (document as? [String: Any])?["ask"] {
      guard let block = AskBlockWire.decode(raw) else { return .failure(.badAsk) }
      ask = block
    }
    return .success(NotificationContent(design: design, data: parsed.data, ask: ask, summary: summary(of: document)))
  }

  /// `summary` when it is a string with something to read. Anything else is a content without one: an optional line
  /// never refuses the content it came with.
  static func summary(of document: Any) -> String? {
    guard let text = (document as? [String: Any])?["summary"] as? String else { return nil }
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? nil : trimmed
  }

  /// The box of a container; nil for a leaf.
  private static func box(of node: WidgetNode) -> WidgetBox? {
    switch node.untagged {
    case .stack(_, _, _, let box, _), .grid(_, _, let box, _), .list(_, _, _, _, _, _, let box, _, _, _): return box
    default: return nil
    }
  }

  /// The tree decides its own inset: its root pads, or a container right under the root does.
  static func padsItself(_ root: WidgetNode) -> Bool {
    guard let rootBox = box(of: root) else { return false }
    if rootBox.pad != .none { return true }
    let under: [WidgetNode]
    switch root.untagged {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): under = children
    case .list(_, _, _, _, _, _, _, let item, _, _): under = [item]
    default: under = []
    }
    return under.contains { (box(of: $0)?.pad ?? .none) != .none }
  }

  // MARK: Tree

  /// Node kinds a notification never draws: a tap has nowhere to land in it.
  private static let interactiveKinds: Set<String> = ["button", "controls", "image", "link"]

  /// The root draws no card of its own: the host paints it, the same for every app.
  static func auditRoot(_ root: WidgetNode) -> ContentRefusal? {
    let box: WidgetBox
    switch root.untagged {
    case .stack(_, _, _, let boxed, _), .grid(_, _, let boxed, _), .list(_, _, _, _, _, _, let boxed, _, _, _): box = boxed
    default: return nil
    }
    return box.fill != nil || box.fillBind != nil || box.fillIf != nil || box.outline != nil || box.shape != .rect
      ? .rootBox : nil
  }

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
    // A widget's own leaves: each lays out a whole face, and the notification contract does not have them.
    case .schedule, .spans: return .unsupportedNode
    case .unsupported(let kind):
      if kind == "limit" { return .treeTooLarge }
      return interactiveKinds.contains(kind) ? .interactiveNode : .unsupportedNode
    case .spacer, .divider, .text, .icon, .swatch, .timeline: return nil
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
      // Whatever is present and unreadable is a document of the wrong shape, never a missing tree.
      let inner: KeyedDecodingContainer<DataKey>
      let records: [String: [String: WireField]]
      let collections: [String: [[String: WireField]]]
      do {
        tree = try container.decode(WidgetNode.self, forKey: .tree)
        inner = try container.nestedContainer(keyedBy: DataKey.self, forKey: .data)
        records = try inner.decode([String: [String: WireField]].self, forKey: .records)
        collections = try inner.decode([String: [[String: WireField]]].self, forKey: .collections)
      } catch let refusal as ContentRefusal {
        throw refusal
      } catch {
        throw ContentRefusal.badShape
      }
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
