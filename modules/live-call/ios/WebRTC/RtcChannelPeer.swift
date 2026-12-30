import Foundation
import WebRTC

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

/// The one factory of this module: its own, so nothing of the app's calls and their audio is shared with it.
public final class ChannelFactory {
  public static let shared = ChannelFactory()

  public let audio = InertAudioDevice()
  let factory: RTCPeerConnectionFactory

  private init() {
    RTCInitializeSSL()
    factory = RTCPeerConnectionFactory(encoderFactory: nil, decoderFactory: nil, audioDevice: audio)
  }
}

/// One ordered data channel without media, STUN or TURN.
public final class RtcChannelPeer: NSObject, ChannelPeer {
  private static let nothing = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)

  private let factory: ChannelFactory
  private var connection: RTCPeerConnection?
  private var channel: RTCDataChannel?
  /// The library calls back on a thread of its own.
  private let lock = NSLock()
  private var listener: ((ChannelPeerEvent) -> Void)?
  private var events: ((ChannelPeerEvent) -> Void)? {
    get { lock.withLock { listener } }
    set { lock.withLock { listener = newValue } }
  }

  public init(factory: ChannelFactory = .shared) { self.factory = factory }

  public func offer(_ events: @escaping (ChannelPeerEvent) -> Void, _ made: @escaping (Secret?) -> Void) {
    self.events = events
    let settings = RTCConfiguration()
    settings.sdpSemantics = .unifiedPlan
    settings.iceServers = []
    let ordered = RTCDataChannelConfiguration()
    ordered.isOrdered = true
    guard let connection = factory.factory.peerConnection(with: settings, constraints: Self.nothing, delegate: self),
      let channel = connection.dataChannel(forLabel: LiveProtocol.subprotocol, configuration: ordered)
    else { return made(nil) }
    channel.delegate = self
    self.connection = connection
    self.channel = channel
    connection.offer(for: Self.nothing) { [weak connection] offer, _ in
      guard let offer, let connection else { return made(nil) }
      connection.setLocalDescription(offer) { error in made(error == nil ? Secret(offer.sdp) : nil) }
    }
  }

  public func accept(answer: Secret, _ taken: @escaping (Bool) -> Void) {
    guard let connection else { return taken(false) }
    connection.setRemoteDescription(RTCSessionDescription(type: .answer, sdp: answer.exposed)) { taken($0 == nil) }
  }

  public func send(text: String) -> Bool { give(Data(text.utf8), isBinary: false) }
  public func send(bytes: Data) -> Bool { give(bytes, isBinary: true) }
  public var waitingBytes: Int { Int(clamping: channel?.bufferedAmount ?? 0) }
  public func closeChannel() { channel?.close() }

  public func close() {
    events = nil
    channel?.delegate = nil
    connection?.close()
    channel = nil
    connection = nil
  }

  private func give(_ data: Data, isBinary: Bool) -> Bool {
    channel?.sendData(RTCDataBuffer(data: data, isBinary: isBinary)) ?? false
  }
}

extension RtcChannelPeer: RTCDataChannelDelegate {
  public func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {
    switch dataChannel.readyState {
    case .open: events?(.opened)
    case .closed: events?(.ended)
    default: break
    }
  }

  public func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
    if buffer.isBinary { return events?(.bytes(buffer.data)) ?? () }
    // Not text: the reader of the protocol skips it.
    events?(.text(String(decoding: buffer.data, as: UTF8.self)))
  }
}

extension RtcChannelPeer: RTCPeerConnectionDelegate {
  public func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCPeerConnectionState) {
    if newState == .failed { events?(.ended) }
  }

  // A pipe has no use for the rest.
  public func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
  public func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
  public func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
}
