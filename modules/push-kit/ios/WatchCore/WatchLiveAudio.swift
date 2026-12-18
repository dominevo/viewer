import AVFoundation
import Foundation

/// The pure half of listening on the watch. The hub offers the audio of a live session as an HLS "packed audio"
/// playlist (`index.m3u8` of bare `seg-<n>.aac` ADTS segments, each opened by an ID3 timestamp tag, AAC-LC mono 16 kHz).
/// `AVPlayer` on watchOS routes network audio to Bluetooth only, so the watch fetches the segments itself and plays the
/// decoded PCM through `AVAudioEngine`, which uses the built-in speaker.
public struct WatchAudioSegmentRef: Equatable, Sendable {
  public let seq: Int
  public let name: String
  public let durationMs: Int
}

public enum WatchAudioStream {
  /// The segments of a live playlist, oldest first. A name that is not exactly `seg-<digits>.aac` is dropped, so the
  /// playlist can never point the watch at another path. `nil` when the text is not an HLS playlist at all.
  public static func parsePlaylist(_ text: String) -> [WatchAudioSegmentRef]? {
    let lines = text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }
    guard lines.first == "#EXTM3U" else { return nil }
    var pendingMs: Int?
    var refs: [WatchAudioSegmentRef] = []
    for line in lines.dropFirst() {
      if let value = line.dropPrefix("#EXTINF:") {
        let seconds = Double(value.split(separator: ",").first ?? "") ?? 0
        pendingMs = Int((seconds * 1000).rounded())
      } else if !line.hasPrefix("#"), !line.isEmpty {
        defer { pendingMs = nil }
        // The sequence is the one in the segment's name (the hub names `seg-<seq>.aac`), so a gap or a media sequence
        // that jumps ahead cannot shift it.
        guard let ms = pendingMs, isSegmentName(line), let seq = Int(line.dropFirst(4).dropLast(4)) else { continue }
        refs.append(WatchAudioSegmentRef(seq: seq, name: line, durationMs: ms))
      }
    }
    return refs
  }

  static func isSegmentName(_ name: String) -> Bool {
    guard name.hasPrefix("seg-"), name.hasSuffix(".aac") else { return false }
    let digits = name.dropFirst(4).dropLast(4)
    return !digits.isEmpty && digits.count <= 12 && digits.allSatisfy(\.isASCII) && digits.allSatisfy(\.isNumber)
  }

  /// The ADTS frames of a packed-audio segment: the leading ID3v2 tag (10-byte header, synchsafe length) is removed.
  public static func adts(_ segment: Data) -> Data {
    let bytes = [UInt8](segment.prefix(10))
    guard bytes.count == 10, bytes[0] == 0x49, bytes[1] == 0x44, bytes[2] == 0x33 else { return segment }
    let size = Int(bytes[6] & 0x7f) << 21 | Int(bytes[7] & 0x7f) << 14 | Int(bytes[8] & 0x7f) << 7 | Int(bytes[9] & 0x7f)
    let footer = bytes[5] & 0x10 != 0 ? 10 : 0
    let end = 10 + size + footer
    return end < segment.count ? segment.subdata(in: segment.startIndex.advanced(by: end)..<segment.endIndex) : Data()
  }

  public enum DecodeFailure: Error, Equatable { case empty, unreadable(String), noBuffer }

  /// One segment as PCM. The decoder is the system's file reader over a temporary `.aac` file: it parses ADTS itself, so
  /// no packet table is built by hand.
  public static func decode(_ segment: Data) throws -> AVAudioPCMBuffer {
    let frames = adts(segment)
    guard !frames.isEmpty else { throw DecodeFailure.empty }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("watch-live-\(UUID().uuidString).aac")
    try frames.write(to: url, options: .atomic)
    defer { try? FileManager.default.removeItem(at: url) }
    let file: AVAudioFile
    do {
      file = try AVAudioFile(forReading: url)
    } catch {
      throw DecodeFailure.unreadable(String(describing: error))
    }
    let count = AVAudioFrameCount(file.length)
    guard count > 0, let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: count) else {
      throw DecodeFailure.noBuffer
    }
    do {
      try file.read(into: buffer)
    } catch {
      throw DecodeFailure.unreadable(String(describing: error))
    }
    return buffer
  }
}

extension String {
  fileprivate func dropPrefix(_ prefix: String) -> String? {
    hasPrefix(prefix) ? String(dropFirst(prefix.count)) : nil
  }
}
