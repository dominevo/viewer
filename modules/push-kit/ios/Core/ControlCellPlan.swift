import Foundation

/// What one place of the device grid stands for: whose cell it is, how it is built and what a tap on it does now.
public struct ControlCellSlot: Equatable {
  /// Everything a person reads or that decides what a tap runs. A reading that only informs (a temperature) is not in it.
  public struct Action: Equatable {
    public let target: CameraControls.Target?
    public let line: String?
    /// The same "Toggle" does the opposite thing once the state is another one.
    public let state: String?
    public let guarded: Bool
    public let armed: Bool
    public let enabled: Bool

    public init(target: CameraControls.Target?, line: String?, state: String?, guarded: Bool, armed: Bool, enabled: Bool) {
      self.target = target
      self.line = line
      self.state = state
      self.guarded = guarded
      self.armed = armed
      self.enabled = enabled
    }
  }

  public let key: String
  public let category: ControlCategory
  public let showsTemperature: Bool
  public let action: Action

  public init(key: String, category: ControlCategory, showsTemperature: Bool, action: Action) {
    self.key = key
    self.category = category
    self.showsTemperature = showsTemperature
    self.action = action
  }

  func isSameCell(as other: ControlCellSlot) -> Bool {
    key == other.key && category == other.category && showsTemperature == other.showsTemperature
  }
}

/// How the grid goes from the list on screen to the next one (planning#1618). The list is read again every few seconds: a cell
/// made anew would take the button away from the finger on it. Pure; `ControlGridView` carries it out.
public enum ControlCellPlan {
  public enum Step: Equatable {
    /// The cell at `from` stays and shows the new state. `dropsTouch`: a tap that began on it meant something else, or the
    /// cell goes to another place, so a finger already down must run nothing.
    case keep(from: Int, dropsTouch: Bool)
    case make
  }

  /// One step per cell of `after`; a cell of `before` that no step keeps is gone.
  public static func steps(from before: [ControlCellSlot], to after: [ControlCellSlot]) -> [Step] {
    var free = Set(before.indices)
    return after.enumerated().map { place, slot in
      guard let from = free.sorted().first(where: { before[$0].isSameCell(as: slot) }) else { return .make }
      free.remove(from)
      return .keep(from: from, dropsTouch: from != place || before[from].action != slot.action)
    }
  }
}
