import Foundation
import Testing

@testable import PushKitCore

// Why a design widget draws its empty state (planning#1353): each branch has one reason and the right words.

@Suite("Widget design pick")
struct WidgetDesignPickTests {
  private let v2 = #"{"version":2,"place":"home","id":"d1","name":"One","families":["small"],"sources":[],"sizes":{"small":{"kind":"text","text":"ok"}}}"#

  private func tempDirectory() throws -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("design-pick-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
  }

  private func write(_ json: String, to directory: URL) throws {
    try Data(json.utf8).write(to: directory.appendingPathComponent(WidgetDesignStore.fileName))
  }

  @Test("a store the app never wrote reads as no file")
  func noFile() throws {
    let store = WidgetDesignStore(directory: try tempDirectory())
    #expect(store.read() == .noFile)
    #expect(WidgetDesignPick.resolve(read: store.read(), pickedId: "d1") == .noFile)
  }

  @Test("an empty list and a file this build cannot decode are told apart")
  func emptyAndUnreadable() throws {
    let directory = try tempDirectory()
    let store = WidgetDesignStore(directory: directory)
    try write(#"{"designs":[]}"#, to: directory)
    #expect(WidgetDesignPick.resolve(read: store.read(), pickedId: nil) == .noDesigns)
    try write("not json", to: directory)
    #expect(WidgetDesignPick.resolve(read: store.read(), pickedId: nil) == .unreadable)
  }

  @Test("with designs: not picked, gone, and picked")
  func withDesigns() throws {
    let directory = try tempDirectory()
    let store = WidgetDesignStore(directory: directory)
    try write(#"{"designs":[\#(v2)]}"#, to: directory)
    #expect(WidgetDesignPick.resolve(read: store.read(), pickedId: nil) == .notPicked)
    #expect(WidgetDesignPick.resolve(read: store.read(), pickedId: "other") == .gone)
    guard case .picked(let design) = WidgetDesignPick.resolve(read: store.read(), pickedId: "d1") else {
      Issue.record("the picked id did not resolve back to its design")
      return
    }
    #expect(design.id == "d1")
  }

  @Test("no App Group container has its own reason, and only the nothing-to-pick states ask to create")
  func reasonsAndWords() {
    #expect(WidgetDesignPick.resolve(read: nil, pickedId: nil) == .noAppGroup)
    let reasons = [WidgetDesignPick.noAppGroup, .noFile, .unreadable, .noDesigns, .notPicked, .gone].map(\.reason)
    #expect(Set(reasons).count == reasons.count)
    #expect(WidgetDesignPick.noDesigns.asksToCreate)
    #expect(!WidgetDesignPick.notPicked.asksToCreate)
    #expect(WidgetText.createInApp(preferredLanguages: ["en"]) == "Create a widget in the Dominevo app")
    #expect(WidgetText.createInApp(preferredLanguages: ["it"]) == "Crea un widget nell'app Dominevo")
  }
}
