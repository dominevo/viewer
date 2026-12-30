import AVFAudio
import Foundation
import UIKit
import WebRTC

/// The trial app of the simulator. `TRIAL_HUB`: the address of the bench. `TRIAL_CONTROL`: a call with the audio of
/// libwebrtc's own device, which must show up in every count that has to stay empty otherwise.
/// It writes one line of JSON to its output and leaves.
@_silgen_name("AudioWatchCounts") private func audioWatchCounts() -> NSDictionary

private struct Outcome: Encodable {
  let carrier: String
  let call: TrialReport?
  let audioTouched: [String: Int]
  let inertDeviceAsked: Int
  let sessionBefore: String
  let sessionAfter: String
  let microphone: String
}

private func session() -> String {
  let session = AVAudioSession.sharedInstance()
  return "\(session.category.rawValue) \(session.mode.rawValue) \(session.categoryOptions.rawValue)"
}

private func microphone() -> String {
  switch AVAudioSession.sharedInstance().recordPermission {
  case .undetermined: return "never asked"
  case .denied: return "denied"
  case .granted: return "granted"
  @unknown default: return "?"
  }
}

private func leave(_ carrier: String, _ call: TrialReport?, before: String, asked: Int) {
  let outcome = Outcome(
    carrier: carrier, call: call, audioTouched: audioWatchCounts() as? [String: Int] ?? ["unreadable": 1],
    inertDeviceAsked: asked, sessionBefore: before, sessionAfter: session(), microphone: microphone())
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
  print("TRIAL", String(decoding: (try? encoder.encode(outcome)) ?? Data(), as: UTF8.self))
  fflush(stdout)
  exit(0)
}

/// Two connections of this app with sound between them.
private final class Control: NSObject, RTCPeerConnectionDelegate {
  private let factory = RTCPeerConnectionFactory()
  private var a: RTCPeerConnection?
  private var b: RTCPeerConnection?

  func start() {
    let none = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
    let settings = RTCConfiguration()
    settings.sdpSemantics = .unifiedPlan
    a = factory.peerConnection(with: settings, constraints: none, delegate: self)
    b = factory.peerConnection(with: settings, constraints: none, delegate: self)
    guard let a, let b else { return }
    a.add(factory.audioTrack(withTrackId: "tone"), streamIds: ["s"])
    a.offer(for: none) { offer, _ in
      guard let offer else { return }
      a.setLocalDescription(offer) { _ in }
      b.setRemoteDescription(offer) { _ in
        b.answer(for: none) { answer, _ in
          guard let answer else { return }
          b.setLocalDescription(answer) { _ in }
          a.setRemoteDescription(answer) { _ in }
        }
      }
    }
  }

  func peerConnection(_ peer: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
    (peer === a ? b : a)?.add(candidate) { _ in }
  }
  func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
  func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
  func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
  func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
  func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}
  func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
  func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
  func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
}

private final class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  private var call: TrialCall?
  private var running: Control?

  func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    let window = UIWindow(frame: UIScreen.main.bounds)
    window.rootViewController = UIViewController()
    window.makeKeyAndVisible()
    self.window = window
    let environment = ProcessInfo.processInfo.environment
    let before = session()
    if environment["TRIAL_CONTROL"] != nil {
      let control = Control()
      running = control
      control.start()
      DispatchQueue.main.asyncAfter(deadline: .now() + 4) { leave("control", nil, before: before, asked: 0) }
      return true
    }
    guard let hub = environment["TRIAL_HUB"].flatMap(URL.init), let route = CarrierRoute.of(hub) else {
      print("TRIAL no address")
      exit(1)
    }
    let http = URLSession(configuration: .ephemeral)
    // Made only when the channel is: a call over the socket never starts libwebrtc.
    let call = TrialCall(hub: hub, http: http, makePeer: { RtcChannelPeer() })
    self.call = call
    call.run { report in
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
        leave("\(route)", report, before: before, asked: route == .channel ? ChannelFactory.shared.audio.timesAsked : 0)
      }
    }
    return true
  }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
