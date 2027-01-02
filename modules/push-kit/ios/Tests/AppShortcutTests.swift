import XCTest

@testable import PushKitCore

/// The app shortcut widget (planning#1824): the per-server app list in the app group, and what one place shows.
final class AppShortcutTests: XCTestCase {
  private var defaults: UserDefaults!
  private let suite = "app-shortcut-tests-\(UUID().uuidString)"
  private let home = PushSlot(id: "aaaaaaaaaaaaaaaa")
  private let office = PushSlot(id: "bbbbbbbbbbbbbbbb")

  override func setUp() {
    defaults = UserDefaults(suiteName: suite)
  }

  override func tearDown() {
    defaults.removePersistentDomain(forName: suite)
  }

  private var catalog: AppShortcutCatalog { AppShortcutCatalog(defaults: defaults, servicePrefix: "test") }
  private let languages = AppShortcutApp(id: "language-practice", label: "Lingue", icon: "book")
  private let media = AppShortcutApp(id: "media", label: "Media", icon: "film")

  func testAServersListIsKeptInTheHubsOrderAndApartFromAnotherServers() {
    catalog.replace(slot: home, with: [languages, media])
    catalog.replace(slot: office, with: [media])
    XCTAssertEqual(catalog.apps(slot: home), [languages, media])
    XCTAssertEqual(catalog.apps(slot: office), [media])
    catalog.replace(slot: home, with: [media])
    XCTAssertEqual(catalog.apps(slot: home), [media], "the whole list is replaced: a withdrawn app leaves it")
    XCTAssertEqual(catalog.apps(slot: office), [media])
  }

  func testAServerThatNeverAnsweredIsUnknownAndAnEmptyAnswerIsEmpty() {
    XCTAssertNil(catalog.apps(slot: home))
    catalog.replace(slot: home, with: [])
    XCTAssertEqual(catalog.apps(slot: home), [])
  }

  func testWhatCouldNotBeOpenedOrDrawnIsLeftOut() {
    catalog.replace(
      slot: home,
      with: [
        AppShortcutApp(id: "../settings", label: "Path", icon: nil), AppShortcutApp(id: "a b", label: "Space", icon: nil),
        AppShortcutApp(id: "media", label: "   ", icon: nil), media, AppShortcutApp(id: "media", label: "Again", icon: nil),
        AppShortcutApp(id: "notes", label: String(repeating: "n", count: 200), icon: "no-such-glyph-in-the-catalog"),
      ])
    let kept = catalog.apps(slot: home) ?? []
    XCTAssertEqual(kept.map(\.id), ["media", "notes"])
    XCTAssertEqual(kept[1].label.count, AppShortcutCatalog.maxLabel)
    XCTAssertNil(kept[1].icon, "a key the icon catalog has not is no icon")
    XCTAssertNotNil(CatalogIcons.paths[AppShortcutFace.fallbackIcon], "the glyph of an app without one exists")
    catalog.replace(slot: office, with: (0..<200).map { AppShortcutApp(id: "app-\($0)", label: "App \($0)", icon: nil) })
    XCTAssertEqual(catalog.apps(slot: office)?.count, AppShortcutCatalog.maxApps)
  }

  func testSignOutTakesAServersListAndSigningOutOfTheDeviceTakesAll() {
    catalog.replace(slot: home, with: [languages])
    catalog.replace(slot: office, with: [media])
    catalog.clear(slot: home)
    XCTAssertNil(catalog.apps(slot: home))
    XCTAssertEqual(catalog.apps(slot: office), [media])
    catalog.clearAll()
    XCTAssertNil(catalog.apps(slot: office))
  }

  func testAWidgetJustAddedAsksToChooseAndItsTapOpensTheApp() {
    for picked: (id: String, label: String)? in [nil, (id: "", label: "")] {
      let face = AppShortcutFace.face(picked: picked, apps: [languages])
      XCTAssertEqual(face, .choose)
      XCTAssertEqual(face.url(scheme: "dominevo")?.absoluteString, "dominevo://home")
      XCTAssertNil(face.icon)
    }
  }

  func testAPickedAppOpensThroughTheLandingLinkWithTheListsNameAndIcon() {
    let face = AppShortcutFace.face(picked: (id: "language-practice", label: "An older name"), apps: [media, languages])
    XCTAssertEqual(face, .app(languages), "the name and the icon are the list's, not the ones stored with the pick")
    XCTAssertEqual(face.url(scheme: "dominevo")?.absoluteString, "dominevo://landing/language-practice")
    XCTAssertEqual(face.icon, "book")
    XCTAssertEqual(AppShortcutFace.app(AppShortcutApp(id: "notes", label: "Notes", icon: nil)).icon, "layers")
  }

  func testAnAppIsGoneOnlyFromAListThatAnsweredWithoutIt() {
    let picked = (id: "language-practice", label: "Lingue")
    let gone = AppShortcutFace.face(picked: picked, apps: [media])
    XCTAssertEqual(gone, .gone(label: "Lingue"))
    XCTAssertEqual(gone.url(scheme: "dominevo")?.absoluteString, "dominevo://home", "never an empty page: the app, where another is chosen")
    XCTAssertEqual(AppShortcutFace.face(picked: picked, apps: []), .gone(label: "Lingue"), "the hub answered: nothing is granted")
    let unknown = AppShortcutFace.face(picked: picked, apps: nil)
    XCTAssertEqual(unknown, .app(AppShortcutApp(id: "language-practice", label: "Lingue", icon: nil)), "no list is not a withdrawal")
    XCTAssertEqual(unknown.url(scheme: "dominevo")?.absoluteString, "dominevo://landing/language-practice")
  }
  func testAToneIsKeptWithItsAppAndAnUnknownKeyIsNoTone() {
    catalog.replace(slot: home, with: [AppShortcutApp(id: "media", label: "Media", icon: "film", tone: .heat)])
    XCTAssertEqual(catalog.apps(slot: home)?.first?.tone, .heat)
    XCTAssertNil(AppShortcutTone(rawValue: "purple"), "a key a newer app wrote draws the neutral tile")
    XCTAssertEqual(Set(AppShortcutTone.allCases.map(\.role)).count, AppShortcutTone.allCases.count, "each tone is its own palette role")
  }

  private static let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])

  private func pictures() -> (AppShortcutPictures, URL) {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("app-shortcut-\(UUID().uuidString)", isDirectory: true)
    return (AppShortcutPictures(directory: directory), directory)
  }

  func testAPictureIsKeptPerServerAndGoesWithTheAppOrTheServer() {
    let (store, directory) = pictures()
    defer { try? FileManager.default.removeItem(at: directory) }
    XCTAssertTrue(store.write(slot: home, appId: "media", data: Self.png))
    XCTAssertTrue(store.write(slot: home, appId: "language-practice", data: Self.png))
    XCTAssertTrue(store.write(slot: office, appId: "media", data: Self.png))
    XCTAssertEqual(store.data(slot: home, appId: "media"), Self.png)
    XCTAssertTrue(store.isFresh(slot: home, appId: "media"))
    XCTAssertFalse(store.isFresh(slot: home, appId: "media", now: Date().addingTimeInterval(AppShortcutPictures.freshFor + 60)))
    store.keep(slot: home, only: ["media"])
    XCTAssertNil(store.data(slot: home, appId: "language-practice"), "an app that left the list takes its picture")
    XCTAssertNotNil(store.data(slot: home, appId: "media"))
    store.clear(slot: home)
    XCTAssertNil(store.data(slot: home, appId: "media"))
    XCTAssertNotNil(store.data(slot: office, appId: "media"), "another server keeps its own")
    store.clearAll()
    XCTAssertNil(store.data(slot: office, appId: "media"))
  }

  func testWhatIsNotABoundedPictureOrNotAnAppIdIsRefused() {
    let (store, directory) = pictures()
    defer { try? FileManager.default.removeItem(at: directory) }
    XCTAssertFalse(store.write(slot: home, appId: "media", data: Data("<svg/>".utf8)))
    XCTAssertFalse(store.write(slot: home, appId: "media", data: Self.png + Data(count: AppShortcutPictures.maxBytes)))
    XCTAssertFalse(store.write(slot: home, appId: "../media", data: Self.png))
    XCTAssertFalse(store.write(slot: home, appId: "a/b", data: Self.png))
    XCTAssertNil(store.data(slot: home, appId: "media"))
  }

  func testAPickKeepsTheNameTheAppHadThroughTheStoredIdentifier() {
    let pick = AppShortcutPick(id: "language-practice", label: "Lingue | parole")
    XCTAssertEqual(AppShortcutPick(stored: pick.stored), pick)
    XCTAssertEqual(AppShortcutPick(stored: "media"), AppShortcutPick(id: "media", label: "media"))
    XCTAssertNil(AppShortcutPick(stored: "|Media"))
  }
}
