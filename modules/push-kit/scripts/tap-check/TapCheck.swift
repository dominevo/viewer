import XCTest

/// Debug only (planning#1618): real drags over the real content extension, opened by the system on a simulator. One test per kind
/// of control. `server.py` plays the hub and keeps what `Probe.m` saw, so a drag that pressed something is named.
final class TapCheck: XCTestCase {
  private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private var shots = 0
  private var scenario: String?

  override func setUp() { continueAfterFailure = true }

  // MARK: one per control kind

  func testReviewObjectCell() {
    open("review")
    scrolls(over: ["Person=80%"], kind: "ReviewObjectCell")
    taps("Person=80%", nth: 1)
  }

  func testReviewLabelTile() {
    open("review")
    bringUp("Truck")
    scrolls(over: ["Dog", "Cat", "Truck"], kind: "ReviewLabelTileView")
    taps("Cat")
    // The next object has the same answers in the same places. "Cat" is now the first object's name too.
    scrolls(over: ["Dog", "Truck"], kind: "ReviewLabelTileView")
  }

  func testReviewBoxOffRowAndSwitch() {
    open("review")
    bringUp("The box", types: [.switch])
    let knob: () -> CGPoint? = {
      if self.middle(of: "The box", types: [.switch]) == nil { self.bringUp("The box", types: [.switch]) }
      return self.middle(of: "The box", types: [.switch])
    }
    let row: () -> CGPoint? = { knob().map { CGPoint(x: 120, y: $0.y) } }
    drags(on: knob, name: "switch")
    drags(on: row, name: "row", kind: "ReviewBoxOffRow")
    tap(at: row(), name: "row")
    tap(at: knob(), name: "switch")
  }

  func testReviewOtherAnimalsAndWayBack() {
    open("review")
    bringUp("Another animal")
    scrolls(over: ["Another animal"], kind: "ReviewLabelTileView")
    taps("Another animal")
    bringUp("All labels")
    scrolls(over: ["All labels"], kind: "ReviewBackView")
    taps("All labels")
  }

  func testReviewChipAndSend() {
    open("chips")
    bringUp("Not right")
    scrolls(over: ["Not right"], kind: "ReviewTapView")
    taps("Not right")
    bringUp("Send")
    scrolls(over: ["Send"], kind: "ReviewTapView")
    // The press and its request.
    taps("Send", presses: 2)
  }

  func testReviewPicture() {
    open("review")
    // The second box of the picture, which is above the cells.
    let person = NSPredicate(format: "label == 'Person' AND value == '80%'")
    let box = pulledDown {
      let cells = self.board.buttons.matching(person).allElementsBoundByIndex.filter(\.exists).map(\.frame)
      return cells.map(\.midY).min().map { CGPoint(x: 142, y: $0 - 190) }
    }
    drags(on: box, name: "picture", kind: "ReviewCanvasView")
    tap(at: box(), name: "picture")
  }

  func testHeaderAndOpenButton() {
    open("review")
    drags(on: { CGPoint(x: 90, y: 60) }, name: "header")
    drags(on: { CGPoint(x: 328, y: 64) }, name: "open button")
    tap(at: CGPoint(x: 90, y: 60), name: "header")
  }

  func testDeviceControl() {
    open("controls")
    scrolls(over: ["Device 00", "Device 03", "Device 04"], kind: "ControlCell")
    taps("Device 04", presses: 2)
  }

  /// A tap right after a scroll, or after another tap, still presses.
  func testEveryTapAfterAScrollPresses() {
    open("controls")
    for round in 0..<3 {
      for device in ["Device 00", "Device 01", "Device 02", "Device 03", "Device 04", "Device 05"] {
        reopenIfGone()
        if middle(of: device) == nil { bringUp(device) }
        guard let place = middle(of: device) else { XCTFail("no \(device)"); continue }
        if round < 2 { Fingers.play([[(0, place), (0.3, CGPoint(x: place.x, y: place.y - 50)), (0.6, place)]]) }
        settle()
        tap(at: middle(of: device) ?? place, name: "round \(round) \(device)", presses: 2)
        sleep(2)
      }
    }
  }

  /// The grid reads its list again every ten seconds, so one lands under a finger held for eleven.
  func testAListUnderAFingerKeepsItsButton() {
    open("controls")
    sleep(4)
    let from = "BEGIN held over a list"
    mark(from)
    point(middle(of: "Device 00") ?? .zero).press(forDuration: 11)
    sleep(1)
    XCTAssertTrue(since(from).prefix { !$0.hasPrefix("touch ended") }.contains("listed the devices"), "no list under the finger")
    XCTAssertEqual(presses(since: from).count, 2, "\(since(from))")
  }

  /// "Turn on" became "Turn off" under the finger: neither runs.
  func testAButtonThatChangesItsActionUnderAFingerRunsNothing() {
    open("controls")
    sleep(4)
    let from = "BEGIN held over a change"
    mark(from)
    send("turn-on", "")
    point(middle(of: "Device 00") ?? .zero).press(forDuration: 11)
    sleep(1)
    XCTAssertTrue(since(from).contains("listed the devices"), "no list under the finger")
    XCTAssertEqual(presses(since: from), [])
    // The next finger runs what the button says now.
    taps("Device 00", presses: 2)
    XCTAssertTrue(presses(since: "BEGIN tap Device 00").contains { $0.contains("switch.off") })
  }

  func testAlarmButton() {
    open("alarm")
    scrolls(over: ["Disarm", "Exclude Window 1", "Arm anyway"], kind: "AlarmButtonsView")
    bringUp("Disarm")
    taps("Disarm")
  }

  func testAskChoiceAndAdvance() {
    open("ask")
    scrolls(over: ["la casa"], kind: "AskBlockView")
    XCTAssertFalse(selected("la casa"), "a scroll answered the question")
    tap(at: middle(of: "la casa"), name: "choice", presses: nil)
    XCTAssertTrue(selected("la casa"))
  }

  /// The strip scrolls sideways and its tiles are not selected by that.
  func testMediaTilesAndStrip() {
    open("clip")
    let before = tileLefts()
    guard let first = before.first else { return XCTFail("no tiles") }
    mark("BEGIN strip sideways")
    drag(from: CGPoint(x: 260, y: first.y), by: CGVector(dx: -150, dy: 0))
    sleep(1)
    nothingPressed("BEGIN strip sideways", kind: "TileView")
    // Tiles that left the strip are not listed, so the first one listed is another one.
    XCTAssertGreaterThan(abs((tileLefts().first?.x ?? first.x) - first.x), 5, "the strip did not scroll")
    let tile = pulledDown { self.tileLefts().first { $0.x > 40 }.map { CGPoint(x: $0.x + 30, y: $0.y) } }
    drags(on: tile, name: "tile", kind: "TileView")
    tap(at: tile(), name: "tile")
  }

  func testClipButtonsAndSlider() {
    open("clip")
    // The first picture comes before the clip.
    tap(at: tileLefts().dropFirst().first.map { CGPoint(x: $0.x + 30, y: $0.y) }, name: "clip tile", presses: nil)
    sleep(2)
    let bar: () -> CGRect? = { self.board.sliders.allElementsBoundByIndex.first { $0.exists }?.frame }
    let play = pulledDown { bar().map { CGPoint(x: $0.minX - 24, y: $0.midY) } }
    drags(on: play, name: "play")
    tap(at: play(), name: "play")
    // Only the thumb slides, and the clip may be moving it.
    for _ in 0..<4 {
      guard let slider = bar() else { return XCTFail("no slider") }
      let thumb = board.sliders.firstMatch.normalizedSliderPosition
      mark("BEGIN slide")
      point(CGPoint(x: slider.minX + 12 + (slider.width - 24) * thumb, y: slider.midY)).press(
        forDuration: 0.05, thenDragTo: point(CGPoint(x: thumb < 0.5 ? slider.maxX - 20 : slider.minX + 20, y: slider.midY)), withVelocity: 200, thenHoldForDuration: 0.1)
      sleep(1)
      if since("BEGIN slide").filter({ $0.hasPrefix("slide") }).count > 5 { return }
    }
    XCTFail("the slider does not follow the finger")
  }

  /// A finger rests on an answer while another one answers: the resting one must not answer the next object when it goes up.
  func testAFingerAlreadyDownDoesNotAnswerTheNextObject() {
    open("review")
    bringUp("Truck")
    guard let resting = middle(of: "Dog"), let tapping = middle(of: "Truck") else { return XCTFail("no answers") }
    mark("BEGIN two fingers")
    Fingers.play([
      [(0, resting), (1.6, resting)],
      [(0.6, tapping), (0.68, tapping)],
    ])
    sleep(1)
    XCTAssertEqual(presses(since: "BEGIN two fingers").count, 1, "\(since("BEGIN two fingers"))")
  }

  /// One finger scrolls while a second one lands on a button.
  func testASecondFingerDuringAScrollPressesNothing() {
    open("controls")
    mark("BEGIN second finger")
    Fingers.play([
      [(0, CGPoint(x: 100, y: 300)), (1.4, CGPoint(x: 100, y: 200))],
      [(0.8, CGPoint(x: 280, y: 300)), (0.88, CGPoint(x: 280, y: 300))],
    ])
    sleep(1)
    XCTAssertEqual(presses(since: "BEGIN second finger"), [])
  }

  // MARK: gestures

  /// Up, down, slowly, sideways, a short one, a flick, and one that comes back to where it began. The button is looked up before
  /// each: a scroll leaves it somewhere else. `kind` is the view the finger must go down on.
  private func drags(on place: () -> CGPoint?, name: String, kind: String? = nil) {
    func check(_ gesture: String, _ play: (CGPoint) -> Void) {
      reopenIfGone()
      guard let start = place() else { return XCTFail("nothing to drag: \(name) \(gesture)") }
      let from = "BEGIN \(name) \(gesture)"
      mark(from)
      play(start)
      usleep(700_000)
      shot("\(name) \(gesture)")
      nothingPressed(from, kind: kind)
      settle()
    }
    for (gesture, dx, dy, speed) in [("up", 0, -90, 400), ("down", 0, 35, 150), ("slow", 0, -40, 60), ("side", 40, 0, 200), ("short", 0, 18, 60)] as [(String, CGFloat, CGFloat, CGFloat)] {
      check(gesture) { drag(from: $0, by: CGVector(dx: dx, dy: dy), speed: speed) }
    }
    // A flick can end before a second sample of it arrives.
    check("flick") { Fingers.play([[(0, $0), (0.034, CGPoint(x: $0.x, y: $0.y - 45))]]) }
    check("back") { Fingers.play([[(0, $0), (0.3, CGPoint(x: $0.x, y: $0.y - 50)), (0.6, $0)]]) }
  }

  private func scrolls(over labels: [String], kind: String) {
    for label in labels {
      drags(on: {
        if self.middle(of: label) == nil { self.bringUp(label) }
        return self.middle(of: label)
      }, name: label, kind: kind)
    }
  }

  private func drag(from start: CGPoint, by move: CGVector, speed: CGFloat = 400) {
    let end = CGPoint(x: start.x + move.dx, y: start.y + move.dy)
    point(start).press(forDuration: 0.02, thenDragTo: point(end), withVelocity: XCUIGestureVelocity(speed), thenHoldForDuration: 0.05)
  }

  private func nothingPressed(_ from: String, kind: String? = nil) {
    let began = since(from).filter { $0.hasPrefix("touch began") }
    XCTAssertFalse(began.isEmpty, "\(from): the extension got no touch")
    if let kind { XCTAssertTrue(began.contains { $0.contains(kind) }, "\(from) went down on \(began), not on \(kind)") }
    XCTAssertEqual(presses(since: from), [], from)
  }

  private func taps(_ label: String, nth: Int = 0, presses count: Int = 1) {
    settle()
    if middle(of: label, nth: nth) == nil { bringUp(label) }
    tap(at: middle(of: label, nth: nth), name: label, presses: count)
  }

  private func tap(at place: CGPoint?, name: String, presses count: Int? = 1) {
    guard let place else { return XCTFail("nothing to tap: \(name)") }
    settle()
    mark("BEGIN tap \(name)")
    point(place).tap()
    sleep(1)
    shot("tap \(name)")
    if let count { XCTAssertEqual(presses(since: "BEGIN tap \(name)").count, count, "tap \(name): \(since("BEGIN tap \(name)"))") }
  }

  /// The content is back where it was.
  private func settle() { usleep(900_000) }

  /// Scrolls down until the place is well inside the notification.
  private func pulledDown(_ place: @escaping () -> CGPoint?) -> () -> CGPoint? {
    {
      for _ in 0..<8 where (place()?.y ?? 0) < 110 {
        self.drag(from: CGPoint(x: 187, y: 300), by: CGVector(dx: 0, dy: 50), speed: 200)
        self.settle()
      }
      return place()
    }
  }

  /// Scrolls until the button is well inside the notification.
  private func bringUp(_ label: String, types: [XCUIElement.ElementType] = [.button]) {
    for move in [-120, -120, -120, 120, 120, 120, 120] as [CGFloat] where middle(of: label, types: types) == nil {
      drag(from: CGPoint(x: 187, y: 280), by: CGVector(dx: 0, dy: move), speed: 250)
      settle()
    }
  }

  /// `Label=value` for a button whose label alone is also another one's.
  private func middle(of label: String, nth: Int = 0, types: [XCUIElement.ElementType] = [.button]) -> CGPoint? {
    let parts = label.components(separatedBy: "=")
    let wanted = parts.count == 2 ? NSPredicate(format: "label BEGINSWITH %@ AND value == %@", parts[0], parts[1]) : NSPredicate(format: "label BEGINSWITH %@", label)
    for type in types {
      let found = board.descendants(matching: type).matching(wanted).allElementsBoundByIndex
        .filter { $0.exists }.map(\.frame).filter { (20...70).contains($0.height) && (110...470).contains($0.midY) }
      if found.count > nth { return CGPoint(x: found[nth].midX, y: found[nth].midY) }
    }
    return nil
  }

  private func selected(_ label: String) -> Bool {
    board.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", label)).allElementsBoundByIndex.contains { $0.isSelected }
  }

  /// The strip's tiles, left to right.
  private func tileLefts() -> [CGPoint] {
    board.buttons.allElementsBoundByIndex.filter(\.exists).map(\.frame).filter { (45...55).contains($0.height) && (60...85).contains($0.width) }
      .sorted { $0.minX < $1.minX }.map { CGPoint(x: $0.minX, y: $0.midY) }
  }

  private func point(_ place: CGPoint) -> XCUICoordinate {
    board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: place.x, dy: place.y))
  }

  /// A drag down at the top may close the notification, as it does on a phone.
  private func reopenIfGone() {
    if let scenario, !board.staticTexts["Tap check"].exists { open(scenario) }
  }

  private func open(_ scenario: String) {
    self.scenario = scenario
    let host = XCUIApplication(bundleIdentifier: "app.tapcheck.host")
    host.launch()
    let alert = board.alerts.firstMatch
    if alert.waitForExistence(timeout: 3) { alert.buttons.element(boundBy: 1).tap() }
    sleep(1)
    XCUIDevice.shared.press(.home)
    sleep(1)
    send("push/\(scenario)", "")
    let banner = board.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Tap check'")).firstMatch
    XCTAssertTrue(banner.waitForExistence(timeout: 10), "no banner")
    point(CGPoint(x: 187, y: 40)).press(forDuration: 1.2)
    sleep(4)
    shot("open \(scenario)")
  }

  // MARK: what happened

  private func presses(since from: String) -> [String] { since(from).filter { $0.hasPrefix("press") || $0.hasPrefix("request") } }

  private func since(_ from: String) -> [String] {
    let all = (try? JSONDecoder().decode([String].self, from: send("events", nil))) ?? []
    guard let start = all.lastIndex(of: "mark \(from)") else { return [] }
    let rest = all[(start + 1)...]
    return Array(rest.prefix { !$0.hasPrefix("mark") })
  }

  private func mark(_ text: String) { send("mark", text) }

  @discardableResult
  private func send(_ path: String, _ body: String?) -> Data {
    var request = URLRequest(url: URL(string: "https://localhost:18618/\(path)")!)
    request.httpMethod = body == nil ? "GET" : "POST"
    request.httpBody = body.map { Data($0.utf8) }
    let done = expectation(description: path)
    var answer = Data()
    URLSession.shared.dataTask(with: request) { data, _, _ in
      answer = data ?? Data()
      done.fulfill()
    }.resume()
    wait(for: [done], timeout: 20)
    return answer
  }

  private func shot(_ name: String) {
    guard let folder = ProcessInfo.processInfo.environment["SHOTS"] else { return }
    shots += 1
    let test = self.name.split(separator: " ").last.map { $0.dropLast() } ?? ""
    let file = "\(folder)/\(test)-\(String(format: "%02d", shots))-\(name.replacingOccurrences(of: " ", with: "-")).png"
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: file))
  }
}

/// Several fingers at once, or one that turns back: XCTest has no public call for it, so this goes through the one its own gestures use.
private enum Fingers {
  static func play(_ fingers: [[(at: TimeInterval, place: CGPoint)]]) {
    let record = make("XCSynthesizedEventRecord", "initWithName:interfaceOrientation:") { object, selector, method in
      typealias Function = @convention(c) (AnyObject, Selector, NSString, Int) -> Unmanaged<AnyObject>
      return unsafeBitCast(method, to: Function.self)(object, selector, "fingers", 1).takeUnretainedValue()
    }
    for finger in fingers {
      guard let first = finger.first, let last = finger.last else { continue }
      let path = make("XCPointerEventPath", "initForTouchAtPoint:offset:") { object, selector, method in
        typealias Function = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Unmanaged<AnyObject>
        return unsafeBitCast(method, to: Function.self)(object, selector, first.place, first.at).takeUnretainedValue()
      }
      for (from, to) in zip(finger, finger.dropFirst()) where from.place != to.place {
        // Steps a phone's own digitizer would report.
        let steps = max(1, Int((to.at - from.at) * 60))
        for step in 1...steps {
          let part = Double(step) / Double(steps)
          let place = CGPoint(x: from.place.x + (to.place.x - from.place.x) * part, y: from.place.y + (to.place.y - from.place.y) * part)
          typealias Move = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Void
          let selector = NSSelectorFromString("moveToPoint:atOffset:")
          unsafeBitCast(path.method(for: selector), to: Move.self)(path, selector, place, from.at + (to.at - from.at) * part)
        }
      }
      typealias Lift = @convention(c) (AnyObject, Selector, Double) -> Void
      let lift = NSSelectorFromString("liftUpAtOffset:")
      unsafeBitCast(path.method(for: lift), to: Lift.self)(path, lift, last.at)
      _ = record.perform(NSSelectorFromString("addPointerEventPath:"), with: path)
    }
    typealias Synthesize = @convention(c) (AnyObject, Selector, UnsafeMutableRawPointer?) -> Bool
    let selector = NSSelectorFromString("synthesizeWithError:")
    XCTAssertTrue(unsafeBitCast(record.method(for: selector), to: Synthesize.self)(record, selector, nil), "the gesture was not played")
  }

  private static func make(_ name: String, _ initializer: String, _ call: (AnyObject, Selector, IMP) -> AnyObject) -> NSObject {
    guard let type = NSClassFromString(name) as? NSObject.Type,
      let object = (type as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue(),
      let method = class_getMethodImplementation(type, NSSelectorFromString(initializer)),
      let made = call(object, NSSelectorFromString(initializer), method) as? NSObject
    else { fatalError("this Xcode has no \(name)") }
    return made
  }
}
