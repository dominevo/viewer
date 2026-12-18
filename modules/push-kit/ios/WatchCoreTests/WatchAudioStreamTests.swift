import AVFoundation
import XCTest

@testable import WatchCore

/// The hub's live audio is HLS packed audio (ID3 + ADTS AAC-LC, 16 kHz mono); the watch fetches and decodes it itself.
final class WatchAudioStreamTests: XCTestCase {
  /// 0.25 s of a 440 Hz tone: AAC-LC, 16 kHz, mono, 32 kbps, ADTS (made with `afconvert -f adts -d aac -b 32000`).
  private static let tone = Data(
    base64Encoded:
      "//lgYAFgAADQQAf/+WBgF2AAASCfzD837TtNwGZz9XwX97Kr+3/p+/661q7Q216cPjtoGAw/bQMBh+2gYDDxI6CKXEkzSGdzlYs5Ku09TBqUPx1ikrIP03w7rniXWvWXFOwvxHpfxHef2T5v1ztftTsvjTjfcGk8+Z/5RxfEcXsGx7BmeEw9st9st+Aj+dej/Kfo/qPq/qPq/qPv/vPv0rEmaUrUHZYc0BzfqTQOpJGmeRnZndnZndnZndnZndnZ2Z2d2duA//lgYAigAAEW1aDWMDEINO3u/PZ/30tpcwgOiIeAnIs5LNGpqZrIGkmqVVVThSQs1PBaYxtm0WzoLL0GWkwxYO+5DJ8c//lgYAfgAAEUFZigGxBYQgIRAIQgV46+e/7b//+hbRoF/gFjhjgzs+Pb4drOzo7OAo3PsuFOlhoACwAIBcAH//lgYAwgAAESVaj2EJCQBiIAiUBK349/Hz3//2bQBbSah8SEBFZ48t4nOObRtCg6v53Pz+Ljw0BJAw0aWQAwY8R5aABBXTfEhAAKiwl4gA8kQADVTwgAA7Am7AAAVzAoHP/5YGAbwAABGJ/ODZbIgt/kPy/49v3+uF17f/H9/r9b1IS6zbtIED9ph/bbD4B22H+Ds/vAzVNTSZxUU27yBYhQosoSobUmgeCcRkaZ5EoHtm8JNU2iTtx8JNU2iSSaaSSaaSSaaSSaaQGBgkJBgYJOAxsJOAwMEpSRFEQRsjdhdj3xk92VEkwMzokmWCQI4mZ5ArSZ3kDNJlWQIomRJAaOP+fOf94c/8+c/7w3nvDu/pzp/pzp/pjeerNX6s1fqzV+rKXpSl6UpelKXpTXfiGx9ibH2JsfYmx9ibH2J//5YGABYAAA0MAH")!

  /// An ID3v2.4 tag shaped like the hub's: a PRIV frame carrying the transport-stream timestamp.
  private func id3Tag() -> Data {
    let owner = Data("com.apple.streaming.transportStreamTimestamp\0".utf8)
    let payload = owner + Data(repeating: 0, count: 8)
    func synchsafe(_ value: Int) -> Data { Data([UInt8((value >> 21) & 0x7f), UInt8((value >> 14) & 0x7f), UInt8((value >> 7) & 0x7f), UInt8(value & 0x7f)]) }
    let frame = Data("PRIV".utf8) + synchsafe(payload.count) + Data([0, 0]) + payload
    return Data("ID3".utf8) + Data([4, 0, 0]) + synchsafe(frame.count) + frame
  }

  func testThePlaylistYieldsSegmentsFromTheMediaSequence() {
    let text = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:7\n#EXTINF:2.000,\nseg-7.aac\n#EXTINF:1.500,\nseg-8.aac\n"
    XCTAssertEqual(
      WatchAudioStream.parsePlaylist(text),
      [WatchAudioSegmentRef(seq: 7, name: "seg-7.aac", durationMs: 2000), WatchAudioSegmentRef(seq: 8, name: "seg-8.aac", durationMs: 1500)])
  }

  func testAPlaylistCannotPointOutsideTheSegmentNames() {
    let text = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:1.000,\n../seg-1.aac\n#EXTINF:1.000,\nhttps://other.example/x.aac\n#EXTINF:1.000,\nseg-2.aac\n"
    XCTAssertEqual(WatchAudioStream.parsePlaylist(text)?.map(\.name), ["seg-2.aac"])
    XCTAssertEqual(WatchAudioStream.parsePlaylist(text)?.map(\.seq), [2])
  }

  func testNonPlaylistTextIsRejected() {
    XCTAssertNil(WatchAudioStream.parsePlaylist("<html>nope</html>"))
  }

  func testTheId3TagIsStripped() {
    XCTAssertEqual(WatchAudioStream.adts(id3Tag() + Self.tone), Self.tone)
    XCTAssertEqual(WatchAudioStream.adts(Self.tone), Self.tone)
  }

  func testASegmentDecodesToSpeechRatePcm() throws {
    let buffer = try WatchAudioStream.decode(id3Tag() + Self.tone)
    XCTAssertEqual(buffer.format.sampleRate, 16000)
    XCTAssertEqual(buffer.format.channelCount, 1)
    XCTAssertGreaterThan(buffer.frameLength, 3500)
    let samples = UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength))
    XCTAssertGreaterThan(samples.map { abs($0) }.max() ?? 0, 0.2, "the tone must survive, not decode to silence")
  }

  func testATagOnlySegmentIsEmpty() {
    XCTAssertThrowsError(try WatchAudioStream.decode(id3Tag())) { XCTAssertEqual($0 as? WatchAudioStream.DecodeFailure, .empty) }
  }
}
