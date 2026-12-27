import AppKit
import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchContentHost
@testable import WatchCore

// The detection review on the watch while its picture is on its way, failed and in (planning#1634).

private let widths: [CGFloat] = [168, 197]
private let reference = "review/dlv_AbCdEfGhIjKlMnOpQrStUv"

private func opened() -> WatchReview {
  let answers = [("correct", "Right"), ("wrong", "Wrong"), ("wrong-as:animal", "It is: animal"), ("box-off", "Box off")]
  return WatchReview().ready(
    ReviewSet(
      deviceID: 101, frame: ReviewFrame(path: "\(reference)/frame", width: 3840, height: 2160), subjectBoxID: "b1",
      boxes: [
        ReviewBox(
          id: "b1", className: "person", label: nil, score: 0.87, bbox: ReviewBBox(x: 0.4, y: 0.3, w: 0.15, h: 0.4),
          answers: answers.map { ReviewAnswerOption(id: $0.0, text: $0.1) }, answered: nil)
      ], zones: []))
}

/// A flat frame of the size the hub sends.
private func frame() throws -> CGImage {
  let context = try #require(
    CGContext(
      data: nil, width: 1280, height: 720, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
  context.setFillColor(CGColor(red: 0.25, green: 0.32, blue: 0.36, alpha: 1))
  context.fill(CGRect(x: 0, y: 0, width: 1280, height: 720))
  return try #require(context.makeImage())
}

@MainActor
struct WidgetRenderWatchReviewTests {
  private func view(_ review: WatchReview, _ picture: CGImage? = nil) -> WatchReviewView {
    WatchReviewView(review: review, picture: picture, actions: WatchReviewActions())
  }

  private func height(_ view: some View, width: CGFloat) -> CGFloat {
    NSHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
  }

  @Test("the answers stay where they are when the picture comes or fails", arguments: widths)
  func thePlace(width: CGFloat) throws {
    let waiting = height(view(opened()), width: width)
    #expect(height(view(opened().pictureShown(), try frame()), width: width) == waiting)
    for problem in [WatchReview.Problem.unreachable, .noPicture, .failed] {
      #expect(height(view(opened().pictureFailed(problem)), width: width) == waiting)
    }
  }

  private func counted(_ counted: Int = 2, frame: Bool = true) -> WatchReview {
    let boxes = [(0.23, 0.5, 0.25), (0.53, 0.56, 0.29)].enumerated().map { index, at in
      ReviewBox(
        id: "b\(index)", className: "vehicle", score: 0.87, bbox: ReviewBBox(x: at.0, y: at.1, w: at.2, h: 0.28),
        answers: [ReviewAnswerOption(id: "correct", text: "Corretto")])
    }
    let ids = ["0", "1", "2", "3", "4", "5", "6+"]
    let zone = [(0.18, 0.48), (0.85, 0.48), (0.97, 0.98), (0.04, 0.98)].map { ReviewPoint(x: $0.0, y: $0.1) }
    return WatchReview().ready(
      ReviewSet(
        deviceID: 7, frame: frame ? ReviewFrame(path: "\(reference)/frame", width: 1280, height: 720) : nil, subjectBoxID: nil,
        boxes: frame ? boxes : [], zones: frame ? [ReviewZone(id: "z", name: nil, points: zone)] : [],
        count: ReviewCount(
          counted: counted, question: "Contati \(counted) veicoli. È giusto?",
          choices: ids.map { ReviewCount.Choice(id: $0, text: $0, isCounted: $0 == String(counted)) })))
  }

  @Test("the count's screens fit the smallest watch, and render", arguments: widths)
  func theCount(width: CGFloat) throws {
    let asked = counted().pictureShown()
    let number = asked.disputingCount()
    let three = number.turning(to: 3)
    let sent = try #require(three.reportingCount()).review
    let done = sent.finishing(
      .response(
        status: 200,
        body: Data(#"{"results":[],"count":{"status":"saved","answered":{"right":false,"actual":"3","text":"Segnalato: erano 3"}}}"#.utf8)))
    func titled(_ review: WatchReview, _ picture: CGImage?, _ title: String) -> WatchReviewView {
      WatchReviewView(review: review, picture: picture, actions: WatchReviewActions(), title: title)
    }
    // The number has no scroll view around it: with its failure too it stays inside the 40 mm screen under its bar.
    for shown in [three, sent.finishing(.unreachable)] {
      let least = NSHostingController(rootView: view(shown)).sizeThatFits(in: CGSize(width: width, height: 0)).height
      #expect(least <= 150)
    }
    #expect(height(titled(counted(), nil, "Vialetto"), width: width) == height(titled(asked, try frame(), "Vialetto"), width: width))
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let scenes = [
      titled(asked, try frame(), "Vialetto: 2 veicoli su 3"), titled(counted(), nil, "Vialetto: 2 veicoli su 3"), view(number), view(three),
      view(sent.finishing(.unreachable)), view(done), titled(counted(0, frame: false), nil, "Vialetto: libera"),
    ]
    let sheet = HStack(alignment: .top, spacing: 14) {
      ForEach(scenes.indices, id: \.self) {
        scenes[$0].frame(width: width).frame(minHeight: 200, alignment: .top).padding(8).background(Color.black, in: RoundedRectangle(cornerRadius: 22))
      }
    }
    try writePNG(
      sheet.padding(14).background(Color(white: 0.25)).environment(\.colorScheme, .dark),
      to: URL(fileURLWithPath: path).appendingPathComponent("watch-count-\(Int(width)).png"))
  }

  @Test("the states render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  func pictures() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let scenes = [
      view(opened()), view(opened().pictureFailed(.unreachable)), view(opened().pictureFailed(.noPicture)), view(opened().pictureShown(), try frame()),
    ]
    for width in widths {
      let sheet = HStack(alignment: .top, spacing: 14) {
        ForEach(scenes.indices, id: \.self) { scenes[$0].frame(width: width).padding(8).background(Color.black, in: RoundedRectangle(cornerRadius: 22)) }
      }
      try writePNG(
        sheet.padding(14).background(Color(white: 0.25)).environment(\.colorScheme, .dark),
        to: directory.appendingPathComponent("watch-review-\(Int(width)).png"))
    }
  }
}
