import XCTest

@testable import PushKitCore

final class WidgetServerTests: XCTestCase {
  private let now = Date(timeIntervalSince1970: 1_000_000)
  private let a = PushSlot(id: "aaaa"), b = PushSlot(id: "bbbb")
  private func credentials(_ host: String, expiresAt: Date? = nil) -> ApiCredentials {
    ApiCredentials(endpoint: URL(string: "https://\(host)/")!, token: "tok-\(host)", expiresAt: expiresAt)
  }
  private var both: (PushSlot) -> ApiCredentials? {
    { $0 == self.a ? self.credentials("one.example") : $0 == self.b ? self.credentials("two.example") : nil }
  }

  func testTwoWidgetsEachReadTheirOwnHub() {
    let slots = [PushSlot.legacy, a, b]
    let first = WidgetServer.pick(picked: a.id, active: a.id, slots: slots, read: both, now: now)
    let second = WidgetServer.pick(picked: b.id, active: a.id, slots: slots, read: both, now: now)
    XCTAssertEqual(first?.slot, a)
    XCTAssertEqual(first?.credentials.token, "tok-one.example")
    XCTAssertEqual(second?.slot, b)
    XCTAssertEqual(second?.credentials.token, "tok-two.example")
  }

  func testAnUnsetServerReadsTheActiveSlot() {
    let slots = [PushSlot.legacy, a, b]
    XCTAssertEqual(WidgetServer.pick(picked: nil, active: b.id, slots: slots, read: both, now: now)?.slot, b)
    XCTAssertEqual(WidgetServer.pick(picked: "", active: b.id, slots: slots, read: both, now: now)?.slot, b)
    XCTAssertEqual(WidgetServer.preferredSlot(picked: nil, active: nil), nil)
  }

  func testAServerWhoseSlotVanishedReadsNothingNeverTheActiveHub() {
    let gone = PushSlot(id: "cccc")
    XCTAssertNil(WidgetServer.pick(picked: gone.id, active: a.id, slots: [.legacy, a, b], read: both, now: now))
    let expired: (PushSlot) -> ApiCredentials? = { $0 == self.b ? self.credentials("two.example", expiresAt: self.now.addingTimeInterval(-1)) : self.credentials("one.example") }
    XCTAssertNil(WidgetServer.pick(picked: b.id, active: a.id, slots: [a, b], read: expired, now: now))
  }

  func testTheOptionsAreTheUsableServersTheActiveOneFirstNamedByHost() {
    let expired: (PushSlot) -> ApiCredentials? = { $0 == self.b ? self.credentials("two.example") : $0 == self.a ? self.credentials("one.example", expiresAt: self.now.addingTimeInterval(-1)) : nil }
    XCTAssertEqual(
      WidgetServer.options(slots: [.legacy, a, b], active: nil, read: expired, now: now),
      [WidgetServerOption(slot: "bbbb", name: "two.example")])
    XCTAssertEqual(
      WidgetServer.options(slots: [.legacy, a, b], active: b.id, read: both, now: now).map(\.slot), ["bbbb", "aaaa"])
  }

  func testTwoServersOnOneHostAreToldApartByANumber() {
    let same: (PushSlot) -> ApiCredentials? = { _ in self.credentials("hub.example") }
    XCTAssertEqual(
      WidgetServer.options(slots: [a, b], active: nil, read: same, now: now).map(\.name), ["hub.example (1)", "hub.example (2)"])
  }

  func testACommandStampedWithAHubRunsOnlyUnderThatHub() async {
    // The runner reads with the command's own slot, so a widget on the second hub runs its taps there.
    let command = WidgetCommand(ref: .device(7), action: "toggle", slot: b.id)
    let picked = WidgetServer.pick(picked: command.slot, active: a.id, slots: [a, b], read: both, now: now)
    XCTAssertEqual(picked?.slot.id, command.slot)
  }
}
