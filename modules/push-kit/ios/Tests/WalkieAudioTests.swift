import Foundation
import XCTest

@testable import PushKitCore

final class WalkieAudioTests: XCTestCase {
  private func frames(_ count: Int, fill: UInt8 = 0x55) -> Data { Data(repeating: fill, count: count * WalkieAudio.frameBytes) }

  // Framer

  func testTheFramerCutsTwentyMillisecondFramesAndKeepsTheRemainder() {
    var framer = WalkieFramer()
    XCTAssertTrue(framer.append([UInt8](repeating: 1, count: 100)).isEmpty)
    let out = framer.append([UInt8](repeating: 2, count: 300))
    XCTAssertEqual(out.map(\.count), [160, 160])
    XCTAssertEqual(out[0].prefix(100), Data(repeating: 1, count: 100))
    XCTAssertEqual(framer.pendingCount, 80)
  }

  func testTheFramerPacksPcmThroughTheMuLawEncoder() {
    var framer = WalkieFramer()
    let out = framer.append(pcm: [Int16](repeating: 1_000, count: 160))
    XCTAssertEqual(out.count, 1)
    XCTAssertEqual(out[0].first, MuLaw.encode(1_000))
  }

  func testTheFlushedTailIsOneFullFramePaddedWithSilence() throws {
    var framer = WalkieFramer()
    _ = framer.append([UInt8](repeating: 7, count: 10))
    let tail = try XCTUnwrap(framer.flush())
    XCTAssertEqual(tail.count, 160)
    XCTAssertEqual(tail.suffix(150), Data(repeating: MuLaw.silence, count: 150))
    XCTAssertNil(framer.flush())
  }

  func testMuLawRoundTripsWithinItsQuantisation() {
    for sample: Int16 in [0, 100, -100, 5_000, -5_000, 30_000] {
      let back = Int(MuLaw.decode(MuLaw.encode(sample)))
      XCTAssertLessThan(abs(back - Int(sample)), max(Int(abs(Int(sample))) / 16, 8))
    }
  }

  // Playout

  func testNothingPlaysUntilThePrebufferIsFull() {
    var queue = WalkiePlayoutQueue(prebufferMs: 100, maxQueuedMs: 4_000)
    queue.push(frames(4))
    XCTAssertNil(queue.pull(maxFrames: 5))
    queue.push(frames(1))
    XCTAssertEqual(queue.pull(maxFrames: 5)?.count, 5 * 160)
  }

  func testAFrameSplitAcrossTwoMessagesIsJoined() {
    var queue = WalkiePlayoutQueue(prebufferMs: 20, maxQueuedMs: 4_000)
    queue.push(Data(repeating: 1, count: 100))
    XCTAssertEqual(queue.queuedFrames, 0)
    queue.push(Data(repeating: 2, count: 100))
    XCTAssertEqual(queue.queuedFrames, 1)
    XCTAssertEqual(queue.pull(maxFrames: 1)?.count, 160)
  }

  func testTheWholeReplayOfThreeSecondsIsKept() {
    var queue = WalkiePlayoutQueue()
    XCTAssertEqual(queue.push(frames(150)), 0)
    XCTAssertEqual(queue.queuedMs, 3_000)
    XCTAssertEqual(queue.droppedFrames, 0)
  }

  func testPastTheCeilingTheOldestFramesGoAndItIsCounted() throws {
    var queue = WalkiePlayoutQueue(prebufferMs: 20, maxQueuedMs: 200)
    queue.push(Data(repeating: 1, count: 10 * 160))
    let dropped = queue.push(Data(repeating: 2, count: 3 * 160))
    XCTAssertEqual(dropped, 3)
    XCTAssertEqual(queue.queuedFrames, 10)
    let all = try XCTUnwrap(queue.pull(maxFrames: 10))
    XCTAssertEqual(all.suffix(480), Data(repeating: 2, count: 480))
    XCTAssertEqual(all.prefix(160), Data(repeating: 1, count: 160))
  }

  func testRunningDryIsAnUnderrunAndTheQueueRebuffersAgain() {
    var queue = WalkiePlayoutQueue(prebufferMs: 40, maxQueuedMs: 4_000)
    queue.push(frames(2))
    XCTAssertNotNil(queue.pull(maxFrames: 10))
    XCTAssertNil(queue.pull(maxFrames: 10))
    XCTAssertEqual(queue.underruns, 1)
    queue.push(frames(1))
    XCTAssertNil(queue.pull(maxFrames: 10))
    queue.push(frames(1))
    XCTAssertNotNil(queue.pull(maxFrames: 10))
  }

  func testAFinishedStreamPlaysItsShortTailAndThenIsDrained() {
    var queue = WalkiePlayoutQueue(prebufferMs: 200, maxQueuedMs: 4_000)
    queue.push(frames(2))
    XCTAssertNil(queue.pull(maxFrames: 10))
    queue.finish()
    XCTAssertEqual(queue.pull(maxFrames: 10)?.count, 320)
    XCTAssertTrue(queue.isDrained)
    XCTAssertEqual(queue.underruns, 0)
  }
}
