/// Names and sizes of the live protocol, as far as a call uses them. A test holds them to the hub's own.
public enum LiveProtocol {
  public static let subprotocol = "dominevo.media.v1"
  /// Behind the address of the hub.
  public static let route = "/addon/stream-broker/live-ws"
  public static let headerBytes = 20
  /// The talk session of a request is named here, never in its address.
  public static let talkSessionHeader = "x-dominevo-talk-session"
  /// One message on the carrier, with its header.
  public static let messageMaxBytes = 60 * 1024
  /// In UTF-16 units, as the hub counts.
  public static let textMaxChars = 16 * 1024
  /// Arrays and objects inside one another. The phone's own limit, far over any message.
  public static let textMaxDepth = 64
  public static let offerMaxChars = 8192
  /// From the offer to the open channel: the hub drops a set-up that takes longer.
  public static let channelOpenMaxMs = 10_000

  public enum CloseCode {
    public static let normal = 1000
    public static let protocolError = 4006
  }
}

/// The voice of a talk: mu-law, 8 kHz, mono.
public enum VoiceRate {
  public static let samplesPerSecond = 8000
  /// 40 ms, which is also the longest frame the hub takes.
  public static let frameBytes = 320
  /// The hub plays nothing that is later.
  public static let lateMaxMs = 300
}
