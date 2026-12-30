/// Whether a frame of voice may go now. One that may not is thrown away: a voice that queues behind a slow link is
/// late for the rest of the talk.
struct VoiceWindow: Sendable {
  /// Handed to the carrier and not on the network yet: about half a second of voice.
  static let waitingMaxBytes = 4096
  /// Longer than the way there and back takes on a link that can be talked over.
  static let unconfirmedMaxMs = 1000
  /// So much voice without a word of the hub: the link is dead.
  static let unheardMaxMs = 5000
  /// Of a longer pause between two frames only so much counts: the phone stood still.
  static let pauseCountsMs = 200

  private var unconfirmed: [(seq: Int, atMs: Int)] = []
  private var lastAtMs: Int?
  private var askedAtMs: Int?
  private var unheardMs = 0

  /// Asked once for each frame, whether it may go or not. `true`: nobody hears this voice.
  mutating func isUnheard(now: Int) -> Bool {
    unheardMs += min(now - (askedAtMs ?? now), Self.pauseCountsMs)
    askedAtMs = now
    return unheardMs > Self.unheardMaxMs
  }

  func mayGo(now: Int, waitingBytes: Int) -> Bool {
    guard waitingBytes <= Self.waitingMaxBytes else { return false }
    guard let oldest = unconfirmed.first, now - oldest.atMs > Self.unconfirmedMaxMs else { return true }
    // One asks whether the link is back: the hub confirms only what reaches it.
    return now - (lastAtMs ?? now) >= Self.unconfirmedMaxMs
  }

  mutating func sent(seq: Int, now: Int) {
    unconfirmed.append((seq, now))
    lastAtMs = now
  }

  /// The hub names the newest one it has read.
  mutating func confirmed(seq: Int) {
    unheardMs = 0
    unconfirmed.removeAll { $0.seq <= seq }
  }
}
