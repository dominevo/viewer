import Foundation
import Testing

@testable import PushKitCore

// The widget push token (planning#1443): the extension that receives it stores it for the app, which hands it to the relay.

@Suite("Widget push token")
struct WidgetPushTokenTests {
  private func tempDirectory() throws -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("widget-push-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
  }

  @Test("a token is written as lowercase hex, the form the relay takes")
  func hex() {
    #expect(WidgetPushToken.hex(Data([0x00, 0x0a, 0xff, 0x10])) == "000aff10")
  }

  @Test("with widgets installed the token is the one to hold; with none it is withdrawn")
  func decision() {
    let token = Data([0xab, 0xcd])
    #expect(WidgetPushToken.held(token: token, widgetCount: 1) == "abcd")
    #expect(WidgetPushToken.held(token: token, widgetCount: 3) == "abcd")
    #expect(WidgetPushToken.held(token: token, widgetCount: 0) == nil)
    #expect(WidgetPushToken.held(token: Data(), widgetCount: 2) == nil)
  }

  @Test("the store keeps the latest token, and a withdrawal removes it")
  func store() throws {
    let store = WidgetPushTokenStore(directory: try tempDirectory())
    #expect(store.read() == .absent)
    #expect(store.save("abcd"))
    #expect(store.read() == .token("abcd"))
    #expect(store.save("ef01"))
    #expect(store.read() == .token("ef01"))
    #expect(store.save(nil))
    #expect(store.read() == .absent)
    #expect(store.save(nil))
  }

  @Test("a file that is not a token is unreadable, never absent: the app must not withdraw on it")
  func corrupt() throws {
    let directory = try tempDirectory()
    try Data("not hex!".utf8).write(to: directory.appendingPathComponent(WidgetPushTokenStore.fileName))
    #expect(WidgetPushTokenStore(directory: directory).read() == .unreadable)
    try Data().write(to: directory.appendingPathComponent(WidgetPushTokenStore.fileName))
    #expect(WidgetPushTokenStore(directory: directory).read() == .unreadable)
  }

  @Test("a file that exists but cannot be read is unreadable")
  func unreadableFile() throws {
    let directory = try tempDirectory()
    // A directory where the file should be: it exists, and reading it fails.
    try FileManager.default.createDirectory(
      at: directory.appendingPathComponent(WidgetPushTokenStore.fileName), withIntermediateDirectories: false)
    #expect(WidgetPushTokenStore(directory: directory).read() == .unreadable)
  }
}
