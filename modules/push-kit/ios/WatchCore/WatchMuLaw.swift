import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The talk plane's wire audio is G.711 µ-law; the codec itself is shared with the household intercom (`MuLaw`, Core).
public typealias WatchMuLaw = MuLaw

/// Cuts a µ-law byte stream into the 100 ms (800 byte) chunks the talk plane takes. The microphone's buffers do not
/// line up with the chunk size, so the remainder waits for the next buffer.
public struct WatchTalkChunker: Equatable {
  public let chunkBytes: Int
  private var pending: [UInt8] = []

  public init(chunkBytes: Int = WatchTalkWire.chunkBytes) { self.chunkBytes = max(chunkBytes, 1) }

  public var pendingCount: Int { pending.count }

  /// Every complete chunk the new bytes finish, in order.
  public mutating func append(_ bytes: [UInt8]) -> [Data] {
    pending.append(contentsOf: bytes)
    var chunks: [Data] = []
    while pending.count >= chunkBytes {
      chunks.append(Data(pending.prefix(chunkBytes)))
      pending.removeFirst(chunkBytes)
    }
    return chunks
  }

  /// The tail shorter than a chunk (the end of an utterance), or nil when there is none.
  public mutating func flush() -> Data? {
    guard !pending.isEmpty else { return nil }
    defer { pending.removeAll() }
    return Data(pending)
  }
}
