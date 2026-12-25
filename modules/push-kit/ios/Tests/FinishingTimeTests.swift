import XCTest

@testable import PushKitCore

/// The time the notification asks for to finish a request once it is closed (planning#1550), with the system replaced by closures.
final class FinishingTimeTests: XCTestCase {
  /// The system's side: the block on a queue of its own, `returned` once the time was given back.
  private func asking(_ returned: XCTestExpectation) -> FinishingTime.Ask {
    { block in
      DispatchQueue.global().async {
        block(false)
        returned.fulfill()
      }
    }
  }

  func testTheTimeIsHeldUntilTheRequestIsAnswered() {
    let (early, returned) = (expectation(description: "held"), expectation(description: "given back"))
    early.isInverted = true
    let release = FinishingTime.hold { block in
      DispatchQueue.global().async {
        block(false)
        early.fulfill()
        returned.fulfill()
      }
    }
    wait(for: [early], timeout: 0.2)
    release()
    wait(for: [returned], timeout: 5)
  }

  func testTheTimeIsGivenBackWhenItRunsOut() {
    let returned = expectation(description: "given back")
    var system: ((Bool) -> Void)?
    let release = FinishingTime.hold { block in
      system = block
      self.asking(returned)(block)
    }
    system?(true)
    wait(for: [returned], timeout: 5)
    // The answer that comes later has nothing left to give back.
    release()
  }

  func testAnAnswerBeforeTheSystemRunsTheBlockHoldsNothing() {
    var system: ((Bool) -> Void)?
    let release = FinishingTime.hold { system = $0 }
    release()
    let returned = expectation(description: "given back")
    DispatchQueue.global().async {
      system?(false)
      returned.fulfill()
    }
    wait(for: [returned], timeout: 5)
  }

  func testWithNoTimeAtAllNothingWaits() {
    let release = FinishingTime.hold { $0(true) }
    release()
  }
}
