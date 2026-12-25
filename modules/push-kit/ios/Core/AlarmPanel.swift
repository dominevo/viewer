import Foundation

/// The life of the alarm's buttons in the notification on screen (planning#1550): where each one is, a tap, its answer. The
/// view controller gives it the phone (`Ports`) and draws `drawn`. Used on the main thread.
public final class AlarmPanel {
  public struct Ports {
    /// Whether the notification can draw the buttons at all; where it cannot they stay in the system's list.
    let canDraw: () -> Bool
    let unlocked: () -> Bool
    /// Asks the system for time to finish a request once the notification is closed; the answer gives that time back.
    let hold: () -> () -> Void
    /// Runs a button through the executor of the system's own buttons. Any thread may answer.
    let send: (String, @escaping (ActionOutcome) -> Void) -> Void
    /// Takes an answer to the main thread.
    let deliver: (@escaping () -> Void) -> Void
    /// Seconds of a clock that never goes back.
    let now: () -> TimeInterval
    /// The buttons changed; the text is what VoiceOver says about it.
    let changed: (String?) -> Void
    /// A tap or an answer that does nothing, and why.
    let dropped: (String) -> Void

    public init(
      canDraw: @escaping () -> Bool, unlocked: @escaping () -> Bool, hold: @escaping () -> () -> Void,
      send: @escaping (String, @escaping (ActionOutcome) -> Void) -> Void, deliver: @escaping (@escaping () -> Void) -> Void,
      now: @escaping () -> TimeInterval, changed: @escaping (String?) -> Void, dropped: @escaping (String) -> Void
    ) {
      self.canDraw = canDraw
      self.unlocked = unlocked
      self.hold = hold
      self.send = send
      self.deliver = deliver
      self.now = now
      self.changed = changed
      self.dropped = dropped
    }
  }

  /// How long after the buttons moved a tap does nothing: a finger already on its way would land on the one that took the
  /// place of its target, and "exclude" would disarm the alarm.
  static let settle: TimeInterval = 0.35

  private let ports: Ports
  private var buttons: AlarmButtons?
  private var records: [ButtonRecord] = []
  private var delivery: String?
  /// One per set of buttons. The next alarm notification reuses the request identifier and the buttons' own, so only this
  /// tells an answer to the buttons on screen from one to those they replaced.
  private var generation = 0
  private var place: [Double] = []
  private var movedAt: TimeInterval = -.infinity

  public init(_ ports: Ports) { self.ports = ports }

  /// What the notification draws; nil when it draws no alarm button.
  public var drawn: AlarmButtons? { buttons.flatMap { $0.inside.isEmpty && !$0.movedToMenu ? nil : $0 } }
  /// The buttons that leave the system's list.
  public var inside: Set<String> { buttons?.inside ?? [] }

  /// The notification on screen. The same delivery again (iOS refreshes a request in place) keeps what became of its buttons.
  public func show(_ records: [ButtonRecord], delivery: String?) {
    if let delivery, delivery == self.delivery, records == self.records { return }
    generation += 1
    self.records = records
    self.delivery = delivery
    buttons = ports.canDraw() ? AlarmButtons(records, unlocked: ports.unlocked) : nil
    changed(nil)
  }

  /// Where the buttons are in the notification, told at every layout.
  public func placed(top: Double, height: Double) {
    guard place != [top, height] else { return }
    place = [top, height]
    movedAt = ports.now()
  }

  public func tap(_ id: String) {
    guard ports.now() - movedAt > Self.settle else { return ports.dropped("buttons-moved") }
    guard let start = buttons?.begin(id, unlocked: ports.unlocked) else { return }
    switch start {
    case .nothing: ports.dropped("not-pressable")
    case .movedToMenu: changed(AlarmText.movedToMenu())
    case .send:
      changed(status(of: id))
      let sent = generation
      let release = ports.hold()
      let deliver = ports.deliver
      ports.send(id) { [weak self] outcome in
        release()
        deliver { self?.finish(id, outcome: outcome, generation: sent) }
      }
    }
  }

  private func finish(_ id: String, outcome: ActionOutcome, generation sent: Int) {
    guard sent == generation else { return ports.dropped("answer-to-replaced-buttons") }
    buttons?.finish(id, outcome: outcome)
    changed(status(of: id))
  }

  private func status(of id: String) -> String? {
    guard let buttons, let record = buttons.record(id) else { return nil }
    return AlarmText.status(of: record, phase: buttons.phase(of: id))
  }

  /// A status can take two lines and push down the button below it, with the block in the same place.
  private func changed(_ announcement: String?) {
    movedAt = ports.now()
    ports.changed(announcement)
  }
}
