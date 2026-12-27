import Foundation

/// A point or a size in image fractions: 0 is the left / top edge of the frame, 1 the right / bottom.
public struct ReviewPoint: Equatable {
  public let x: Double
  public let y: Double
  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }
}

/// A box in image fractions, already clamped into the frame.
public struct ReviewBBox: Equatable {
  public let x: Double
  public let y: Double
  public let w: Double
  public let h: Double
  public init(x: Double, y: Double, w: Double, h: Double) {
    self.x = x
    self.y = y
    self.w = w
    self.h = h
  }
  public var area: Double { w * h }
}

public struct ReviewAnswerOption: Equatable {
  public let id: String
  /// In the recipient's language, drawn as received.
  public let text: String
  /// Put behind the "Something else" entry.
  public let more: Bool
  public init(id: String, text: String, more: Bool = false) {
    self.id = id
    self.text = text
    self.more = more
  }
}

/// The answer a box already has (a first answer stands): its id, and the hub's wording when it sent one.
public struct ReviewAnswered: Equatable {
  public let answerID: String
  public let text: String?
  /// The box was called imprecise beside the answer.
  public let boxOff: Bool
  public init(answerID: String, text: String? = nil, boxOff: Bool = false) {
    self.answerID = answerID
    self.text = text
    self.boxOff = boxOff
  }
}

public struct ReviewBox: Equatable {
  /// Opaque and local to the delivery.
  public let id: String
  public let className: String
  public let label: String?
  public let score: Double?
  public let bbox: ReviewBBox
  public let answers: [ReviewAnswerOption]
  /// Empty from an older hub.
  public let labels: [ReviewLabel]
  public let answered: ReviewAnswered?

  public init(
    id: String, className: String, label: String? = nil, score: Double? = nil, bbox: ReviewBBox,
    answers: [ReviewAnswerOption], labels: [ReviewLabel] = [], answered: ReviewAnswered? = nil
  ) {
    self.id = id
    self.className = className
    self.label = label
    self.score = score
    self.bbox = bbox
    self.answers = answers
    self.labels = labels
    self.answered = answered
  }

  /// The wording of an answer of this box, when the box lists it.
  public func text(ofAnswer answerID: String) -> String? { answers.first { $0.id == answerID }?.text ?? label(id: answerID)?.text }
}

public struct ReviewZone: Equatable {
  public let id: String
  public let name: String?
  public let points: [ReviewPoint]
  public init(id: String, name: String?, points: [ReviewPoint]) {
    self.id = id
    self.name = name
    self.points = points
  }
}

public struct ReviewFrame: Equatable {
  /// `review/<dlv>/frame`.
  public let path: String
  public let width: Double
  public let height: Double
  public init(path: String, width: Double, height: Double) {
    self.path = path
    self.width = width
    self.height = height
  }

  /// The frame as the decoded picture draws it: the picture's own size, and whether the hub's declared aspect disagreed
  /// (by more than 1%). A picture with no size leaves the declared one.
  public func reconciled(imageWidth: Double, imageHeight: Double) -> (frame: ReviewFrame, disagrees: Bool) {
    guard imageWidth > 0, imageHeight > 0 else { return (self, false) }
    let disagrees = abs(imageWidth / imageHeight - width / height) > 0.01 * (width / height)
    return (ReviewFrame(path: path, width: imageWidth, height: imageHeight), disagrees)
  }
}

/// The frozen review set of one delivery (`GET review/<dlv>`).
public struct ReviewSet: Equatable {
  public let deviceID: Int?
  /// nil only beside a `count`: the hub kept no picture of the moment it counted, and there are no boxes then.
  public let frame: ReviewFrame?
  public let subjectBoxID: String?
  public let boxes: [ReviewBox]
  public let zones: [ReviewZone]
  /// Where the subject came from, oldest point first, the last one at its box. Empty when the hub sent none, else at least
  /// two points.
  public let path: [ReviewPoint]
  /// Where the subject went after the picture, up to the sending. It goes on from the end of `path`, or from the subject's
  /// box without one. Empty when the hub sent none, else at least two points.
  public let pathAfter: [ReviewPoint]
  /// The question about the count, above the objects. nil when there is none, and from an older hub.
  public let count: ReviewCount?

  public init(
    deviceID: Int?, frame: ReviewFrame?, subjectBoxID: String?, boxes: [ReviewBox], zones: [ReviewZone], path: [ReviewPoint] = [],
    pathAfter: [ReviewPoint] = [], count: ReviewCount? = nil
  ) {
    self.deviceID = deviceID
    self.frame = frame
    self.subjectBoxID = subjectBoxID
    self.boxes = boxes
    self.zones = zones
    self.path = path
    self.pathAfter = pathAfter
    self.count = count
  }

  /// The same set over a frame whose size is the picture's own. Boxes, zones and paths are fractions of the picture, so they
  /// stay where the hub put them whatever size the hub declared.
  public func with(frame: ReviewFrame) -> ReviewSet {
    ReviewSet(
      deviceID: deviceID, frame: frame, subjectBoxID: subjectBoxID, boxes: boxes, zones: zones, path: path, pathAfter: pathAfter, count: count)
  }

  public func box(id: String) -> ReviewBox? { boxes.first { $0.id == id } }
  public var subject: ReviewBox? { subjectBoxID.flatMap { box(id: $0) } }
}

/// Reads the hub's answer tolerantly: an unknown field is ignored, one bad box, zone or path point is dropped alone, a
/// coordinate outside the frame is clamped into it. Anything that makes the set unusable as a whole (not an object, a version other
/// than 1, no frame to draw over and no count to ask about) reads as nil: the review is then unavailable and nothing changes for the viewer.
public enum ReviewSetDecoder {
  public static let supportedVersion = 1
  public static let maxBodyBytes = 262_144
  public static let maxBoxes = 32
  public static let maxZones = 16
  public static let maxPointsPerZone = 64
  public static let maxPathPoints = 64
  public static let maxAnswersPerBox = 32
  private static let maxText = 200
  /// An id goes back to the hub in a POST: one longer than this is never sent, and never cut to fit.
  public static let maxIDLength = 64

  public static func decode(_ body: Data, reference: String) -> ReviewSet? {
    guard body.count <= maxBodyBytes, let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      number(root["v"]) == Double(supportedVersion)
    else { return nil }
    let count = ReviewCountDecoder.count(root["count"])
    let frame = frame(root["frame"], reference: reference)
    // Only a frame the hub says it does not have may be missing.
    guard frame != nil || (count != nil && (root["frame"] ?? NSNull()) is NSNull) else { return nil }
    // Only what was counted is asked about; with no list the hub does not know, and everything is.
    let counted = count == nil ? nil : ReviewCountDecoder.boxIDs(root["count"])
    var seen = Set<String>()
    let boxes = (frame == nil ? [] : (root["boxes"] as? [Any]) ?? []).compactMap { box($0) }
      .filter { seen.insert($0.id).inserted && counted?.contains($0.id) != false }.prefix(maxBoxes)
    let zones = ((root["zones"] as? [Any]) ?? []).compactMap { zone($0) }.prefix(maxZones)
    let subject = (root["subjectBoxId"] as? String).flatMap { id in boxes.contains { $0.id == id } ? id : nil }
    return ReviewSet(
      deviceID: number(root["deviceId"]).flatMap { Int(exactly: $0) }, frame: frame, subjectBoxID: subject,
      boxes: Array(boxes), zones: Array(zones), path: path(root["path"]), pathAfter: path(root["pathAfter"]), count: count)
  }

  /// A JSON number, never a boolean (NSNumber bridges both).
  private static func number(_ raw: Any?) -> Double? {
    guard let value = raw as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID(), value.doubleValue.isFinite
    else { return nil }
    return value.doubleValue
  }

  private static func text(_ raw: Any?) -> String? {
    guard let value = (raw as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
    return String(value.prefix(maxText))
  }

  /// An identifier as the hub wrote it: trimmed like any text, but one that is too long is refused, not truncated.
  private static func identifier(_ raw: Any?) -> String? {
    guard let value = (raw as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty,
      value.count <= maxIDLength
    else { return nil }
    return value
  }

  private static func clamp(_ value: Double) -> Double { min(max(value, 0), 1) }

  private static func frame(_ raw: Any?, reference: String) -> ReviewFrame? {
    guard let object = raw as? [String: Any], let path = object["path"] as? String,
      ReviewGrant.isFrame(path, of: reference), let width = number(object["width"]), let height = number(object["height"]),
      width > 0, height > 0
    else { return nil }
    return ReviewFrame(path: path, width: width, height: height)
  }

  private static func box(_ raw: Any) -> ReviewBox? {
    guard let object = raw as? [String: Any], let id = identifier(object["id"]), let className = text(object["class"]),
      let bbox = bbox(object["bbox"])
    else { return nil }
    let answers = ((object["answers"] as? [Any]) ?? []).compactMap { answer($0) }
    var seen = Set<String>()
    let unique = answers.filter { seen.insert($0.id).inserted }.prefix(maxAnswersPerBox)
    let settled = answered(object["answered"])
    // A box with nothing to tap and nothing already answered is no box: the review would hide the buttons for nothing.
    let labels = labels(object["labels"])
    guard !unique.isEmpty || !labels.isEmpty || settled != nil else { return nil }
    return ReviewBox(
      id: id, className: className, label: text(object["label"]), score: number(object["score"]).map(clamp), bbox: bbox,
      answers: Array(unique), labels: labels, answered: settled)
  }

  private static func bbox(_ raw: Any?) -> ReviewBBox? {
    guard let object = raw as? [String: Any], let x = number(object["x"]), let y = number(object["y"]),
      let w = number(object["w"]), let h = number(object["h"])
    else { return nil }
    let left = clamp(x)
    let top = clamp(y)
    let width = min(clamp(w), 1 - left)
    let height = min(clamp(h), 1 - top)
    // A box with no area left after clamping cannot be seen or tapped.
    guard width > 0, height > 0 else { return nil }
    return ReviewBBox(x: left, y: top, w: width, h: height)
  }

  private static func answer(_ raw: Any) -> ReviewAnswerOption? {
    guard let object = raw as? [String: Any], let id = identifier(object["id"]), let words = text(object["text"]) else { return nil }
    return ReviewAnswerOption(id: id, text: words, more: (object["more"] as? Bool) ?? false)
  }

  /// The labels of a box, or none: without exactly one current label called `correct` nothing could be preselected, so the
  /// box shows its answers. A bad entry is dropped alone.
  private static func labels(_ raw: Any?) -> [ReviewLabel] {
    var seen = Set<String>()
    let labels = ((raw as? [Any]) ?? []).compactMap(label).filter { seen.insert($0.id).inserted }.prefix(maxAnswersPerBox)
    let current = labels.filter(\.isCurrent)
    guard current.count == 1, current.first?.id == ReviewAnswerID.correct else { return [] }
    return Array(labels)
  }

  private static func label(_ raw: Any) -> ReviewLabel? {
    guard let object = raw as? [String: Any], let id = identifier(object["id"]), let words = text(object["text"]) else { return nil }
    return ReviewLabel(
      id: id, className: text(object["class"]) ?? "", text: words, isCurrent: (object["current"] as? Bool) ?? false,
      isOtherAnimal: object["group"] as? String == "animal")
  }

  private static func answered(_ raw: Any?) -> ReviewAnswered? {
    guard let object = raw as? [String: Any], let id = identifier(object["answerId"]) else { return nil }
    return ReviewAnswered(answerID: id, text: text(object["text"]), boxOff: (object["boxOff"] as? Bool) ?? false)
  }

  private static func point(_ raw: Any) -> ReviewPoint? {
    guard let values = raw as? [Any], values.count == 2, let x = number(values[0]), let y = number(values[1]) else { return nil }
    return ReviewPoint(x: clamp(x), y: clamp(y))
  }

  /// The usable points, thinned evenly down to the bound with the first and the last kept.
  private static func path(_ raw: Any?) -> [ReviewPoint] {
    let points = ((raw as? [Any]) ?? []).compactMap { point($0) }
    guard points.count >= 2 else { return [] }
    guard points.count > maxPathPoints else { return points }
    return (0..<maxPathPoints).map { points[$0 * (points.count - 1) / (maxPathPoints - 1)] }
  }

  private static func zone(_ raw: Any) -> ReviewZone? {
    guard let object = raw as? [String: Any], let id = text(object["id"]), let pairs = object["points"] as? [Any],
      pairs.count >= 3, pairs.count <= maxPointsPerZone
    else { return nil }
    var points: [ReviewPoint] = []
    for pair in pairs {
      guard let point = point(pair) else { return nil }
      points.append(point)
    }
    return ReviewZone(id: id, name: text(object["name"]), points: points)
  }
}
