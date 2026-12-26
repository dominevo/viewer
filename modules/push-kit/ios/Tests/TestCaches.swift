import Foundation

/// The widgets' caches for a test's `RegistrationStore`. Without a directory it clears those of the real App Group container,
/// where macOS may ask for consent and holds the test process until somebody answers.
enum TestCaches {
  static let directory = FileManager.default.temporaryDirectory.appendingPathComponent("push-kit-caches-\(UUID().uuidString)", isDirectory: true)
}
