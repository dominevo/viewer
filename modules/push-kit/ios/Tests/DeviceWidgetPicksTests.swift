import Foundation
import Testing

@testable import PushKitCore

// Which devices the app builds the value catalogue for (planning#1418): only the ones the INSTALLED Devices widgets show.

private func directory() -> URL {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("picks-\(UUID().uuidString)", isDirectory: true)
  try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}

@Suite("Device widget picks")
struct DeviceWidgetPicksTests {
  @Test("only the picks of the installed kinds, of the asked hub, once each")
  func installedOnly() {
    let store = DeviceWidgetPicksStore(directory: directory())
    store.record(kind: "grid", picks: ["ab:3", "ab:1", "zz:9"])
    store.record(kind: "list", picks: ["ab:1", "ab:7"])
    store.record(kind: "gone", picks: ["ab:99"])
    let file = store.load()
    #expect(file.deviceIds(slot: "ab", installedKinds: ["grid", "list"]) == [1, 3, 7], "another hub's pick and an uninstalled kind are out")
    #expect(file.deviceIds(slot: "ab", installedKinds: []).isEmpty, "no Devices widget installed: nothing to fetch")
  }

  @Test("two widgets of one kind both keep their picks")
  func twoOfAKind() {
    let store = DeviceWidgetPicksStore(directory: directory())
    store.record(kind: "grid", picks: ["ab:1"])
    store.record(kind: "grid", picks: ["ab:2"])
    #expect(store.load().deviceIds(slot: "ab", installedKinds: ["grid"]) == [1, 2])
  }

  @Test("two kinds recording at once keep each other's picks")
  func kindsRecordingTogether() {
    for _ in 0..<20 {
      let store = DeviceWidgetPicksStore(directory: directory())
      let kinds = ["single", "grid", "list"]
      DispatchQueue.concurrentPerform(iterations: 30) { index in
        store.record(kind: kinds[index % 3], picks: ["ab:\(index)"])
      }
      let file = store.load()
      let found = Set(file.deviceIds(slot: "ab", installedKinds: Set(kinds)))
      #expect(found == Set(0..<30), "every pick of every kind survived the race")
    }
  }

  @Test("a rebuild that sees what is on file writes nothing; a new pick does; a stale one is forgotten")
  func writesOnlyOnChange() throws {
    let dir = directory()
    let store = DeviceWidgetPicksStore(directory: dir)
    let start = Date(timeIntervalSince1970: 1_000_000)
    #expect(store.record(kind: "grid", picks: ["ab:1"], now: start))
    #expect(!store.record(kind: "grid", picks: ["ab:1"], now: start.addingTimeInterval(600)), "same picks minutes later: no write")
    #expect(store.record(kind: "grid", picks: ["ab:1", "ab:2"], now: start.addingTimeInterval(1200)), "a new pick")
    let later = start.addingTimeInterval(DeviceWidgetPicksFile.lifetime + 10)
    #expect(store.record(kind: "grid", picks: ["ab:2"], now: later), "the first pick is stale and goes")
    #expect(store.load().deviceIds(slot: "ab", installedKinds: ["grid"]) == [2])
  }

  @Test("the catalogue is written, and the widgets redrawn, only when it changed")
  func catalogueSavedOnlyWhenChanged() {
    let store = DeviceValueCatalogStore(directory: directory())
    let file = DeviceValueCatalogFile(slot: "ab", devices: ["1": [DeviceValueOption(id: "c|a", cap: "c", path: "a", label: "A", quantity: "power")]])
    let first = store.saveIfChanged(file)
    #expect(first.saved && first.changed)
    let again = store.saveIfChanged(file)
    #expect(again.saved && !again.changed, "the same catalogue: nothing written, nothing to reload")
    var other = file
    other.devices["2"] = file.devices["1"]
    #expect(store.saveIfChanged(other).changed)
  }
}
