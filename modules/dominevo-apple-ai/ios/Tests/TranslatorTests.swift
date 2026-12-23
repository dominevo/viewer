import XCTest

@testable import DominevoAppleAiCore

final class TranslatorTests: XCTestCase {
  private func ready() -> FakeTranslationBackend {
    let backend = FakeTranslationBackend()
    backend.installed = ["de>it", "it>de"]
    return backend
  }

  private let request = AppleAiTranslateRequest(texts: ["Küche", "Besprechung", "Alice"], from: "de", to: "it")

  func testTheAnswerHasTheOrderOfTheInputWhateverOrderTheEngineAnswersIn() async {
    let backend = ready()
    backend.session = FakeTranslationSession { items in items.reversed().map { AppleAiTranslationItem(id: $0.id, text: "[\($0.text)]") } }
    let outcome = await AppleAiTranslator(backend: backend).translate(request)
    XCTAssertEqual(outcome, .translations(["[Küche]", "[Besprechung]", "[Alice]"]))
  }

  func testABatchIsAllOrNothing() async {
    let answers: [([AppleAiTranslationItem]) -> [AppleAiTranslationItem]] = [
      { Array($0.dropLast()) },
      { $0 + [AppleAiTranslationItem(id: "9", text: "extra")] },
      { items in items.map { AppleAiTranslationItem(id: "0", text: $0.text) } },
      { items in items.map { AppleAiTranslationItem(id: "", text: $0.text) } },
    ]
    for answer in answers {
      let backend = ready()
      backend.session = FakeTranslationSession { answer($0) }
      let outcome = await AppleAiTranslator(backend: backend).translate(request)
      XCTAssertEqual(outcome, .failed(.error))
    }
  }

  func testAPairThatIsNotInstalledIsAnsweredWithoutASession() async {
    let backend = FakeTranslationBackend()
    let outcome = await AppleAiTranslator(backend: backend).translate(request)
    XCTAssertEqual(outcome, .failed(.languageMissing))
    // No session: nothing that could start a download or show a system sheet was created.
    XCTAssertEqual(backend.opened.count, 0)
  }

  func testAnUnsupportedPairSaysSo() async {
    let backend = ready()
    backend.unsupported = ["de>it"]
    let outcome = await AppleAiTranslator(backend: backend).translate(request)
    XCTAssertEqual(outcome, .failed(.languageNotSupported))
    XCTAssertEqual(backend.opened.count, 0)
  }

  func testASessionThatCouldAskForADownloadIsNotUsed() async {
    let backend = ready()
    backend.session.canRequestDownloads = true
    let outcome = await AppleAiTranslator(backend: backend).translate(request)
    XCTAssertEqual(outcome, .failed(.error))
    XCTAssertEqual(backend.session.translated.count, 0)
  }

  func testABlankTextStaysWhereItIsAndIsNotSent() async {
    let backend = ready()
    let sent = Texts()
    backend.session = FakeTranslationSession { items in
      items.forEach { sent.add($0.text) }
      return items.map { AppleAiTranslationItem(id: $0.id, text: "[\($0.text)]") }
    }
    let outcome = await AppleAiTranslator(backend: backend).translate(AppleAiTranslateRequest(texts: ["", "Küche", "  "], from: "de", to: "it"))
    XCTAssertEqual(outcome, .translations(["", "[Küche]", "  "]))
    XCTAssertEqual(sent.all, ["Küche"])
    let none = await AppleAiTranslator(backend: backend).translate(AppleAiTranslateRequest(texts: ["", " "], from: "de", to: "it"))
    XCTAssertEqual(none, .translations(["", " "]))
  }

  func testAFailureCarriesTheBackendsCode() async {
    let backend = ready()
    backend.session = FakeTranslationSession { _ in throw FakeFailure(code: .languageMissing) }
    let outcome = await AppleAiTranslator(backend: backend).translate(request)
    XCTAssertEqual(outcome, .failed(.languageMissing))
  }

  func testACancelStopsTheSessionAndAnswersCancelled() async {
    let backend = ready()
    let started = Flag()
    backend.session = FakeTranslationSession { _ in
      started.set()
      while !Task.isCancelled { try? await Task.sleep(nanoseconds: 2_000_000) }
      throw CancellationError()
    }
    let translator = AppleAiTranslator(backend: backend)
    let request = self.request
    let task = Task { await translator.translate(request) }
    _ = await until { started.isSet }
    task.cancel()
    let outcome = await task.value
    XCTAssertEqual(outcome, .failed(.cancelled))
    XCTAssertEqual(backend.session.cancels.count, 1)
  }

  func testALanguageIsReadyWhenItIsHalfOfAnInstalledPair() async {
    let backend = FakeTranslationBackend()
    backend.installed = ["de>it"]
    let languages = await AppleAiTranslator(backend: backend).languages()
    XCTAssertEqual(languages.map(\.tag), ["de", "en", "it", "ja"])
    XCTAssertEqual(languages.map(\.ready), [true, false, true, false])
    XCTAssertEqual(languages[0].wire["state"] as? String, "ready")
    XCTAssertEqual(languages[1].wire["state"] as? String, "missing")
  }

  func testATranslateRequestIsReadFieldByField() {
    XCTAssertEqual(AppleAiTranslateRequest.parse(["texts": ["Küche"], "from": "de", "to": "it"]), AppleAiTranslateRequest(texts: ["Küche"], from: "de", to: "it"))
    XCTAssertNil(AppleAiTranslateRequest.parse(["texts": ["Küche", 3], "from": "de", "to": "it"]))
    XCTAssertNil(AppleAiTranslateRequest.parse(["texts": ["Küche"], "from": "", "to": "it"]))
    XCTAssertNil(AppleAiTranslateRequest.parse(["texts": ["Küche"], "from": "de"]))
  }
}
