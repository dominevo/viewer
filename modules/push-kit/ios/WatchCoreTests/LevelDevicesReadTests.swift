import XCTest

@testable import PushKitCore
@testable import WatchCore

/// What a Devices widget refresh asks of the hub: the tiles and the designs together, the values of every drawn device in one
/// read, pick order kept, and one connection pool for the process.
final class LevelDevicesReadTests: XCTestCase {
  /// Each side waits (bounded) for the other to have started: sequential reads never see each other.
  private final class Meeting: @unchecked Sendable {
    private let lock = NSLock()
    private var started: Set<String> = []
    private(set) var saw: [String: Bool] = [:]

    func arrive(_ me: String, waitFor other: String) async {
      lock.lock()
      started.insert(me)
      lock.unlock()
      for _ in 0..<100 {
        lock.lock()
        let met = started.contains(other)
        lock.unlock()
        if met { break }
        try? await Task.sleep(nanoseconds: 10_000_000)
      }
      lock.lock()
      saw[me] = started.contains(other)
      lock.unlock()
    }
  }

  private struct Tiles: WidgetTilesSource {
    let meeting: Meeting?
    func tiles(deviceIds: [Int]) async -> [WatchTile] {
      await meeting?.arrive("tiles", waitFor: "designs")
      return deviceIds.reversed().compactMap { id in
        let json = """
          {"v":1,"ref":{"kind":"device","deviceId":\(id)},"authority":\(id),"kind":"light","name":"Lamp","tone":"muted",
           "stateText":{"key":"s","params":{},"text":"On"},"value":null,"guarded":false,"primaryGated":false,"secondary":[]}
          """
        return WatchTilesWire.decodeTile(try? JSONSerialization.jsonObject(with: Data(json.utf8)))
      }
    }
  }

  private final class Values: WidgetValueSource, @unchecked Sendable {
    private let lock = NSLock()
    private(set) var asked: [[WidgetSource]] = []
    func values(for sources: [WidgetSource]) async -> [WidgetValue] {
      lock.lock()
      asked.append(sources)
      lock.unlock()
      return sources.enumerated().map { WidgetValue(value: .number(Double($0.offset))) }
    }
  }

  private func design(_ id: Int) throws -> LevelDesign {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/light.json")
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    let entry: [String: Any] = [
      "unchanged": false, "deviceId": id, "designVersion": "v1", "design": root["design"] as Any, "commands": root["commands"] as Any,
      "controls": root["controls"] as Any,
    ]
    return try XCTUnwrap(LevelDesignsWire.whole(entry, id: id, version: "v1"))
  }

  private func read(_ picks: [String], meeting: Meeting? = nil, values: Values = Values()) async throws -> [LevelDevice] {
    let held = Dictionary(uniqueKeysWithValues: try [1, 2, 3].map { ($0, try design($0)) })
    return await LevelDevicesRead.read(
      picks: picks, signedInSlot: "hub-a", tiles: Tiles(meeting: meeting), values: values,
      designs: { _, _ in
        await meeting?.arrive("designs", waitFor: "tiles")
        return held
      }, log: nil)
  }

  func testTilesAndDesignsAreReadTogether() async throws {
    let meeting = Meeting()
    _ = try await read(["hub-a:1", "hub-a:2"], meeting: meeting)
    XCTAssertEqual(meeting.saw["tiles"], true, "the tile read was in flight while the designs were read")
    XCTAssertEqual(meeting.saw["designs"], true)
  }

  func testEveryDrawnDevicesValuesAreOneRequestAnsweredByPosition() async throws {
    let values = Values()
    let devices = try await read(["hub-a:1", "hub-a:2", "hub-a:3"], values: values)
    XCTAssertEqual(values.asked.count, 1, "one read for every device, not one per device")
    let perDesign = try design(1).design.sources.filter { $0.kind.readsValue }.count
    XCTAssertEqual(values.asked[0].count, perDesign * 3)
    let key = try XCTUnwrap(try design(1).design.sources.first { $0.kind.readsValue }?.key)
    // The answer of the fake is its own position: each device got ITS slice, not the first one's.
    XCTAssertEqual(devices.map { $0.values[key]?.value }, [0, 1, 2].map { .number(Double($0 * perDesign)) })
  }

  func testPickOrderSurvivesATileAnswerInAnotherOrder() async throws {
    let devices = try await read(["hub-a:3", "hub-a:1", "hub-a:2"])
    XCTAssertEqual(devices.map(\.tile.ref), [.device(3), .device(1), .device(2)])
  }

  func testOneSessionServesTheProcess() {
    XCTAssertTrue(URLSessionHTTP().session === URLSessionHTTP().session)
    XCTAssertTrue(URLSessionHTTP().session === URLSessionHTTP.processSession)
  }

  func testWidgetDataReadsSeveralDesignsAndAsksNothingWhenNoneAsks() async {
    let values = Values()
    let none = await WidgetData.read([WidgetDesign](), values: values)
    XCTAssertTrue(none.isEmpty)
    XCTAssertTrue(values.asked.isEmpty)
  }
}

/// One session serves every hub, so it must carry no cookie and no cache.
final class SharedSessionConfigurationTests: XCTestCase {
  func testTheProcessSessionKeepsNoCookieAndNoCache() {
    let configuration = URLSessionHTTP.processSession.configuration
    XCTAssertFalse(configuration.httpShouldSetCookies)
    XCTAssertNil(configuration.httpCookieStorage)
    XCTAssertNil(configuration.urlCache)
    XCTAssertEqual(configuration.timeoutIntervalForRequest, 15)
    XCTAssertEqual(configuration.timeoutIntervalForResource, 20)
  }
}
