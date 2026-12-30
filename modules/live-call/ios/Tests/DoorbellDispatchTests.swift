import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

private final class Action: SystemAction {
  let uuid = UUID()
  private(set) var done: [String] = []
  func fulfill() { done.append("fulfil") }
  func fail() { done.append("fail") }
}

/// The dispatch between the system's call layer and the owners, as `RingCallCenter` drives it.
final class DoorbellDispatchTests: XCTestCase {
  private let call = Desk.first.uuid
  private var released = 0

  private func dispatch(_ desk: Desk) -> DoorbellDispatch {
    DoorbellDispatch(calls: desk.calls, onMain: { $0() }, releaseSession: { [unowned self] in released += 1 })
  }

  private func answer(_ dispatch: DoorbellDispatch, _ desk: Desk) -> (Action, () -> Int) {
    let action = Action()
    var failed = 0
    dispatch.answer(call, action) { failed += 1 }
    desk.clock.settle()
    return (action, { failed })
  }

  func testAnAnswerIsFulfilledOnceWhenTheHubKnowsThePhone() {
    let desk = Desk()
    desk.ringing()
    let (action, failed) = answer(dispatch(desk), desk)
    desk.clock.advance(10_000)
    XCTAssertEqual(action.done, ["fulfil"])
    XCTAssertEqual(failed(), 0)
  }

  func testAnAnswerThatCannotBeConnectedIsFailedOnceAndSaid() {
    let desk = Desk()
    desk.ring()
    let (action, failed) = answer(dispatch(desk), desk)
    desk.clock.advance(10_000)
    XCTAssertEqual(action.done, ["fail"])
    XCTAssertEqual(failed(), 1)
  }

  func testACallWhoseSoundIsNotNativeIsFulfilledAtOnce() {
    let desk = Desk()
    desk.isChosen = false
    desk.ring()
    XCTAssertEqual(answer(dispatch(desk), desk).0.done, ["fulfil"])
  }

  func testTheActivationGoesToTheDoorbellOrToTheWalkie() {
    let desk = Desk()
    let dispatch = dispatch(desk)
    var walkie = 0
    dispatch.activated { walkie += 1 }
    XCTAssertEqual(walkie, 1)
    desk.ringing()
    _ = answer(dispatch, desk)
    dispatch.activated { walkie += 1 }
    XCTAssertEqual(walkie, 1)
    desk.calls.walkieAnswered(UUID())
    dispatch.activated { walkie += 1 }
    XCTAssertEqual(walkie, 2)
  }

  func testTheCallsOwnMuteComingBackDoesNotUndoAFastUnmute() {
    let desk = Desk()
    let dispatch = dispatch(desk)
    desk.ringing()
    _ = answer(dispatch, desk)
    dispatch.activated {}
    desk.clock.settle()
    XCTAssertEqual(desk.count("system mute true"), 1)
    let own = Action()
    dispatch.asks(own.uuid)
    // The person unmutes before the request has come back.
    var told: [Bool] = []
    dispatch.muted(call, false, Action()) { told.append(false) }
    desk.clock.settle()
    dispatch.muted(call, true, own) { told.append(true) }
    desk.clock.settle()
    XCTAssertEqual(told, [false])
    XCTAssertEqual(own.done, ["fulfil"])
    XCTAssertEqual(desk.states.last?.status.isMuted, false)
    XCTAssertEqual(desk.count("system mute false"), 1, "the button is asked again")
  }

  func testTheWalkieIsBusyWhileADoorbellCallHoldsTheAudio() {
    let desk = Desk()
    let dispatch = dispatch(desk)
    XCTAssertFalse(dispatch.isBusy(walkie: false))
    XCTAssertTrue(dispatch.isBusy(walkie: true))
    desk.ringing()
    XCTAssertFalse(dispatch.isBusy(walkie: false), "it only rings")
    _ = answer(dispatch, desk)
    XCTAssertTrue(dispatch.isBusy(walkie: false))
    dispatch.ended(call, .hungUp)
    XCTAssertFalse(dispatch.isBusy(walkie: false))
  }

  func testASessionLeftToADoorbellThatNeverGotItIsGivenBack() {
    let desk = Desk()
    let dispatch = dispatch(desk)
    dispatch.walkieFinished(callOwnsSession: false)
    XCTAssertEqual(released, 1)
    desk.ringing()
    _ = answer(dispatch, desk)
    dispatch.walkieFinished(callOwnsSession: false)
    XCTAssertEqual(released, 1, "the doorbell holds it")
    dispatch.ended(call, .hungUp)
    XCTAssertEqual(released, 2)
    dispatch.ended(call, .hungUp)
    XCTAssertEqual(released, 2)
  }

  func testASessionTheDoorbellWasGivenIsTheSystemsToDeactivate() {
    for isActivatedFirst in [true, false] {
      released = 0
      let desk = Desk()
      let dispatch = dispatch(desk)
      desk.ringing()
      _ = answer(dispatch, desk)
      if isActivatedFirst { dispatch.activated {} }
      dispatch.walkieFinished(callOwnsSession: false)
      if !isActivatedFirst { dispatch.activated {} }
      dispatch.ended(call, .hungUp)
      XCTAssertEqual(released, 0, "\(isActivatedFirst)")
    }
  }

  func testAWalkieCallsOwnSessionIsLeftAlone() {
    dispatch(Desk()).walkieFinished(callOwnsSession: true)
    XCTAssertEqual(released, 0)
  }
}
