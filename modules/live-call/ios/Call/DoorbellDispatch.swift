import Foundation

/// An action of the system's call layer, done with exactly one of the two. A `CXAction` is one.
public protocol SystemAction: AnyObject {
  var uuid: UUID { get }
  func fulfill()
  func fail()
}

/// What the system's call layer says, routed between the doorbell calls with native sound (`DoorbellCalls`) and
/// everything else: the walkie, and a ring whose sound is JavaScript's. Every function is called on the system's thread.
public final class DoorbellDispatch {
  private let calls: DoorbellCalls
  private let onMain: (@escaping () -> Void) -> Void
  private let releaseSession: () -> Void
  /// The mute actions this side asked for and that did not come back yet.
  private var asked: Set<UUID> = []
  /// The system's activation is on, for a doorbell call.
  private var isActive = false
  /// The walkie ended and left the session to a doorbell call that had not been given it.
  private var isLeftActive = false

  /// `releaseSession` deactivates the audio session: only what the walkie would have done itself.
  public init(
    calls: DoorbellCalls, onMain: @escaping (@escaping () -> Void) -> Void, releaseSession: @escaping () -> Void
  ) {
    self.calls = calls
    self.onMain = onMain
    self.releaseSession = releaseSession
  }

  /// `failed` runs when the answer of a call with native sound fails.
  public func answer(_ call: UUID, _ action: SystemAction, failed: @escaping () -> Void) {
    guard calls.isNative(call) else { return action.fulfill() }
    calls.answer(call) { [onMain] isConnected in
      onMain {
        if isConnected { return action.fulfill() }
        failed()
        action.fail()
      }
    }
  }

  /// This side is about to ask the system to mute, with the action `action`.
  public func asks(_ action: UUID) { asked.insert(action) }

  /// A mute action arrived. `person` runs when it is somebody's wish, not this side's own coming back.
  public func muted(_ call: UUID, _ isMuted: Bool, _ action: SystemAction, person: () -> Void) {
    if asked.remove(action.uuid) != nil {
      calls.echoed(call, muted: isMuted)
    } else {
      person()
      calls.mute(call, muted: isMuted)
    }
    action.fulfill()
  }

  /// `walkie` runs when the activation is not for a doorbell call of this owner.
  public func activated(walkie: () -> Void) {
    guard calls.activated() else { return walkie() }
    isActive = true
    isLeftActive = false
  }

  public func deactivated() {
    isActive = false
    calls.deactivated()
  }

  /// A walkie push is turned down while this is `true`. `walkie`: the walkie is busy by itself.
  public func isBusy(walkie: Bool) -> Bool { walkie || calls.holdsAudio }

  /// The walkie's listen is over. `callOwnsSession`: the system deactivates it with the walkie's call.
  public func walkieFinished(callOwnsSession: Bool) {
    guard !callOwnsSession else { return }
    guard calls.holdsAudio else { return releaseSession() }
    isLeftActive = !isActive
  }

  public func ended(_ call: UUID, _ how: RingEnd) {
    calls.end(call, how)
    guard isLeftActive, !calls.holdsAudio else { return }
    isLeftActive = false
    releaseSession()
  }

  public func reset() {
    calls.reset()
    asked = []
    isActive = false
    isLeftActive = false
  }
}
