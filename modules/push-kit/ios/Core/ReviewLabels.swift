import Foundation

/// One word a box can be given (planning#1499). The hub lists them per box; an older hub lists none, and the box then shows
/// its `answers` as before.
public struct ReviewLabel: Equatable {
  /// Goes back to the hub as the answer's id.
  public let id: String
  /// Chooses the icon and nothing else.
  public let className: String
  /// A neutral word in the recipient's language, drawn as received.
  public let text: String
  /// What the box is labelled now: exactly one per box, and its id is `correct`.
  public let isCurrent: Bool
  /// Kept behind the "Another animal" entry. Never the current one.
  public let isOtherAnimal: Bool

  public init(id: String, className: String, text: String, isCurrent: Bool = false, isOtherAnimal: Bool = false) {
    self.id = id
    self.className = className
    self.text = text
    self.isCurrent = isCurrent
    self.isOtherAnimal = isOtherAnimal && !isCurrent
  }

  /// The catalog icon the label wears. Behind "Another animal" the words tell the entries apart, so they share its dots.
  public var icon: String { isOtherAnimal ? ReviewLabelIcon.otherAnimal : ReviewLabelIcon.key(forClass: className) }
}

/// Class -> catalog icon, the same one the app's event pages draw for it.
public enum ReviewLabelIcon {
  public static let otherAnimal = "ellipsis"
  public static let boxOff = "scan"
  public static let back = "chevron-left"

  private static let keys: [String: String] = [
    "person": "user", "vehicle": "car", "car": "car", "truck": "truck", "bus": "bus", "motorcycle": "bike", "bicycle": "bike",
    "airplane": "plane", "boat": "sailboat", "train": "train-front", "package": "package", "animal": "paw-print", "dog": "dog",
    "cat": "cat", "bird": "bird", "horse": "paw-print", "sheep": "paw-print", "cow": "paw-print", "deer": "paw-print",
    "squirrel": "squirrel", "elephant": "paw-print", "bear": "paw-print", "zebra": "paw-print", "giraffe": "paw-print", "none": "ban",
  ]

  /// A class this build does not know gets the neutral icon.
  public static func key(forClass name: String) -> String { keys[name.lowercased()] ?? ControlIcon.neutralKey }
}

/// The answers with a meaning of their own, whatever the box.
public enum ReviewAnswerID {
  public static let correct = "correct"
  /// There is no object.
  public static let nothing = "wrong"
  /// The label is right and the box is not: `correct` with `boxOff`, as a hub without labels names it.
  public static let boxOff = "box-off"
}

extension ReviewBox {
  public var hasLabels: Bool { !labels.isEmpty }
  public var currentLabel: ReviewLabel? { labels.first(where: \.isCurrent) }
  public func label(id: String) -> ReviewLabel? { labels.first { $0.id == id } }
  public var otherAnimals: [ReviewLabel] { labels.filter(\.isOtherAnimal) }

  /// The first choices in the hub's order, the other animals behind one entry where the first of them was.
  public var firstLabels: [ReviewLabelTile.Entry] {
    var grouped = false
    return labels.compactMap { label in
      guard label.isOtherAnimal else { return .label(label) }
      defer { grouped = true }
      return grouped ? nil : .otherAnimals
    }
  }
}

/// One cell of the label grid.
public struct ReviewLabelTile: Equatable {
  public enum Entry: Equatable {
    case label(ReviewLabel)
    case otherAnimals
  }

  public let entry: Entry
  public let text: String
  /// nil where the word alone is drawn.
  public let icon: String?
  public let isSelected: Bool
}

/// The label grid of the selected box, as the panel draws it.
public struct ReviewLabelGrid: Equatable {
  public let heading: String
  public let tiles: [ReviewLabelTile]
  /// The other animals are shown, with a way back to the first labels.
  public let showsOtherAnimals: Bool
  /// nil where the box cannot be called imprecise: there is no object to put it around.
  public let boxOff: Bool?
}

extension ReviewState {
  /// The label a box is given now: the tapped one, else the current one. nil for a box without labels.
  public func label(of box: ReviewBox) -> ReviewLabel? { choices[box.id].flatMap(box.label(id:)) ?? box.currentLabel }

  /// nil when the selected box has no labels or is already answered.
  public func labelGrid(preferredLanguages: [String] = Locale.preferredLanguages) -> ReviewLabelGrid? {
    guard let box = selectedBox, !isAnswered(box.id), let given = label(of: box) else { return nil }
    func text(_ label: ReviewText.Label) -> String { ReviewText.text(label, preferredLanguages: preferredLanguages) }
    let grouped = moreShown.contains(box.id) && !box.otherAnimals.isEmpty
    let tiles: [ReviewLabelTile] =
      grouped
      ? box.otherAnimals.map { ReviewLabelTile(entry: .label($0), text: $0.text, icon: nil, isSelected: $0 == given) }
      : box.firstLabels.map { entry in
        switch entry {
        case .label(let label): return ReviewLabelTile(entry: entry, text: label.text, icon: label.icon, isSelected: label == given)
        case .otherAnimals:
          return ReviewLabelTile(entry: entry, text: text(.anotherAnimal), icon: ReviewLabelIcon.otherAnimal, isSelected: given.isOtherAnimal)
        }
      }
    return ReviewLabelGrid(
      heading: text(grouped ? .anotherAnimal : .whatIsIt), tiles: tiles, showsOtherAnimals: grouped,
      boxOff: given.id == ReviewAnswerID.nothing ? nil : isBoxOff(box))
  }
}
