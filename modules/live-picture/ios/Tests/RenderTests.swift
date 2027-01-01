import CoreMedia
import LivePictureCore
import LivePictureRender
import LivePictureTrial
import VideoToolbox
import XCTest

final class RenderTests: XCTestCase {
  /// The footage goes through the hub's bytes and comes out of the system's decoder as pictures of the right size.
  private func decodes(_ codec: PictureCodec) throws {
    guard let footage = TrialFootage.make(codec: codec, width: 640, height: 360, seconds: 1) else { throw XCTSkip("no encoder for it here") }
    let config = try PictureConfig.read(TrialWire.config(footage.config)).get()
    XCTAssertEqual(config, footage.config)
    let format = try XCTUnwrap(PictureBuffers.format(config))
    XCTAssertEqual(CMVideoFormatDescriptionGetDimensions(format).width, 640)
    var session: VTDecompressionSession?
    XCTAssertEqual(VTDecompressionSessionCreate(allocator: nil, formatDescription: format, decoderSpecification: nil, imageBufferAttributes: nil, outputCallback: nil, decompressionSessionOut: &session), noErr)
    let decoder = try XCTUnwrap(session)
    var decoded = 0
    var sizes = Set<Int>()
    for (index, picture) in footage.pictures.enumerated() {
      let unit = PictureUnit(seq: index, timeMs: index * 50, run: 1, epoch: 1, isKeyframe: picture.isKeyframe, isAfterJump: false, isBurst: false, payload: picture.payload)
      XCTAssertTrue(PictureUnit.isWellFormed(unit.payload))
      let sample = try XCTUnwrap(PictureBuffers.picture(unit, format: format, atMs: index * 50, isShown: true))
      XCTAssertEqual(CMSampleBufferGetPresentationTimeStamp(sample), CMTime(value: CMTimeValue(index * 50), timescale: 1000))
      let status = VTDecompressionSessionDecodeFrame(decoder, sampleBuffer: sample, flags: [], infoFlagsOut: nil) { status, _, image, _, _ in
        guard status == noErr, let image else { return }
        decoded += 1
        sizes.insert(CVPixelBufferGetWidth(image) * 10_000 + CVPixelBufferGetHeight(image))
      }
      XCTAssertEqual(status, noErr)
    }
    VTDecompressionSessionWaitForAsynchronousFrames(decoder)
    XCTAssertEqual(decoded, footage.pictures.count)
    XCTAssertEqual(sizes, [640 * 10_000 + 360])
  }

  func testH264OfTheHubIsDecodedByTheSystem() throws { try decodes(.h264) }

  func testH265OfTheHubIsDecodedByTheSystem() throws { try decodes(.h265) }

  func testAPictureThatIsOnlyDecodedSaysSoToTheLayer() throws {
    let footage = try XCTUnwrap(TrialFootage.make(codec: .h264, width: 320, height: 180, seconds: 1))
    let format = try XCTUnwrap(PictureBuffers.format(footage.config))
    let delta = PictureUnit(seq: 1, timeMs: 0, run: 1, epoch: 1, isKeyframe: false, isAfterJump: false, isBurst: true, payload: footage.pictures[1].payload)
    let sample = try XCTUnwrap(PictureBuffers.picture(delta, format: format, atMs: 0, isShown: false))
    let attachments = try XCTUnwrap((CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]])?.first)
    XCTAssertEqual(attachments[kCMSampleAttachmentKey_DoNotDisplay] as? Bool, true)
    XCTAssertEqual(attachments[kCMSampleAttachmentKey_NotSync] as? Bool, true)
    let key = PictureUnit(seq: 0, timeMs: 0, run: 1, epoch: 1, isKeyframe: true, isAfterJump: false, isBurst: false, payload: footage.pictures[0].payload)
    let shown = try XCTUnwrap(PictureBuffers.picture(key, format: format, atMs: 0, isShown: true))
    let none = (CMSampleBufferGetSampleAttachmentsArray(shown, createIfNecessary: false) as? [[CFString: Any]])?.first
    XCTAssertNil(none?[kCMSampleAttachmentKey_DoNotDisplay])
    XCTAssertNil(none?[kCMSampleAttachmentKey_NotSync])
  }

  func testParameterSetsTheSystemDoesNotTakeAreNoFormat() {
    let config = PictureConfig(codec: .h264, width: 16, height: 16, codecString: "avc1.4d001f", parameterSets: [Data([1])])
    XCTAssertNil(PictureBuffers.format(config))
  }

  /// The whole way on this computer: the generated camera, the hub's bytes in pieces, the owner, the line, the surface.
  func testAViewOfTheGeneratedCameraPlays() throws {
    let done = expectation(description: "the trial ends")
    var result: TrialResult?
    let run = TrialRun()
    var way = TrialHub.Way()
    way.pieceBytes = 2048
    way.burstPictures = 10
    run.run(codec: .h264, seconds: 2, way: way) {
      result = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 30)
    let measured = try XCTUnwrap(result)
    print(measured.line)
    XCTAssertEqual(measured.aspect, "1280x720")
    XCTAssertNotNil(measured.firstPictureMs)
    XCTAssertLessThan(measured.firstPictureMs ?? .max, 1000)
    XCTAssertGreaterThan(measured.presentedPictures, 10)
    XCTAssertGreaterThan(measured.acks, 3)
    // The last one may still be on its way when the numbers are read.
    XCTAssertLessThanOrEqual(measured.sentPictures - measured.enqueued, 1, "every picture reached the layer, the burst unseen")
    XCTAssertEqual(measured.keyframeAsks, 0)
    XCTAssertFalse(measured.isLayerLost)
  }
}

final class SurfaceRateTests: XCTestCase {
  func testTheTimelineRunsAtTheSpeedItIsTold() {
    let surface = PictureSurface()
    XCTAssertEqual(surface.rate, 1)
    surface.setRate(1.004)
    XCTAssertEqual(surface.rate, 1.004, accuracy: 0.00001)
    // Not an exact speed, which a sleep cannot show: that it runs at all, with no picture given yet.
    let before = surface.nowMs
    usleep(200_000)
    XCTAssertGreaterThan(surface.nowMs - before, 150, "it goes on")
    XCTAssertLessThan(surface.nowMs - before, 400)
    surface.setRate(1)
    XCTAssertEqual(surface.rate, 1)
  }
}
