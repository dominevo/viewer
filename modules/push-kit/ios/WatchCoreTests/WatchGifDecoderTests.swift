import ImageIO
import UniformTypeIdentifiers
import XCTest

@testable import WatchCore

final class WatchGifDecoderTests: XCTestCase {
  private func gif(frames: Int, width: Int = 64, height: Int = 36) throws -> Data {
    let data = NSMutableData()
    let destination = try XCTUnwrap(
      CGImageDestinationCreateWithData(data, UTType.gif.identifier as CFString, frames, nil))
    for index in 0..<frames {
      let context = try XCTUnwrap(
        CGContext(
          data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
      context.setFillColor(red: CGFloat(index % 2), green: 0.5, blue: 0.2, alpha: 1)
      context.fill(CGRect(x: 0, y: 0, width: width, height: height))
      CGImageDestinationAddImage(destination, try XCTUnwrap(context.makeImage()), nil)
    }
    XCTAssertTrue(CGImageDestinationFinalize(destination))
    return data as Data
  }

  func testAnAnimationWithinBudgetKeepsItsFrames() throws {
    let frames = WatchGifDecoder.decode(try gif(frames: 6))
    XCTAssertGreaterThan(frames.count, 1)
    XCTAssertLessThanOrEqual(frames.count, 6)
  }

  func testAnAnimationOverBudgetFallsBackToFrameZero() throws {
    let frames = WatchGifDecoder.decode(try gif(frames: 6), budget: 1)
    XCTAssertEqual(frames.count, 1)
  }

  func testDataThatIsNotAnImageDecodesToNothingSoThePosterStays() {
    XCTAssertTrue(WatchGifDecoder.decode(Data([1, 2, 3, 4])).isEmpty)
  }
}
