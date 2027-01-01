import AVFoundation
import UIKit

@_silgen_name("trialRenderedSound")
func trialRenderedSound(_ playedMs: UnsafeMutablePointer<Double>, _ silentMs: UnsafeMutablePointer<Double>, _ longestMs: UnsafeMutablePointer<Double>, _ holes: UnsafeMutablePointer<Int>)

/// The trial app of the simulator: one view of the generated camera per codec, on a real window, then one line each
/// and the end. No network, no address, no sign-in.
final class TrialDelegate: NSObject, UIApplicationDelegate {}

/// The one scene of the trial (named in the app's property list by the build script): the system refuses an app
/// without one.
@objc(TrialScene)
final class TrialScene: NSObject, UIWindowSceneDelegate {
  var window: UIWindow?
  private var runs: [TrialRun] = []
  private var soundAfter: Double?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: scene)
    window.rootViewController = UIViewController()
    window.rootViewController?.view.backgroundColor = .black
    window.makeKeyAndVisible()
    self.window = window
    let environment = ProcessInfo.processInfo.environment
    let seconds = Double(environment["TRIAL_SECONDS"] ?? "") ?? 8
    var way = TrialHub.Way()
    way.jitterMs = Int(environment["TRIAL_JITTER_MS"] ?? "") ?? 0
    way.burstPictures = 20
    way.drift = Double(environment["TRIAL_DRIFT"] ?? "") ?? 0
    way.soundLagMs = Int(environment["TRIAL_SOUND_LAG_MS"] ?? "") ?? 100
    way.stallMs = Int(environment["TRIAL_STALL_MS"] ?? "") ?? 0
    way.soundBurstMs = Int(environment["TRIAL_SOUND_BURST_MS"] ?? "") ?? 0
    if way.soundBurstMs > 0 { way.burstPictures = 100 }
    soundAfter = Double(environment["TRIAL_SOUND_AFTER"] ?? "")
    // The trial is its own app and has no other owner of the session.
    if soundAfter != nil { try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers) }
    view(codecs: soundAfter == nil ? [.h264, .h265] : [.h264], seconds: seconds, way: way)
  }

  /// What really came out of the sound renderer, a line a second: the tone is never quiet, so silence is a hole.
  private func heardEachSecond() {
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
      var played = 0.0, silent = 0.0, longest = 0.0, holes = 0
      trialRenderedSound(&played, &silent, &longest, &holes)
      print(String(format: "rendered playedMs=%.0f silentMs=%.0f longestSilenceMs=%.0f holes=%d", played, silent, longest, holes))
      self?.heardEachSecond()
    }
  }

  private func view(codecs: [PictureCodec], seconds: Double, way: TrialHub.Way) {
    guard let codec = codecs.first, let root = window?.rootViewController?.view else {
      print("live-picture trial over")
      exit(0)
    }
    let run = TrialRun()
    runs = [run]
    run.surface.layer.frame = root.bounds
    root.layer.sublayers?.forEach { $0.removeFromSuperlayer() }
    root.layer.addSublayer(run.surface.layer)
    if soundAfter != nil { heardEachSecond() }
    run.run(codec: codec, seconds: seconds, way: way, soundAfter: soundAfter) { result in
      print(result?.line ?? "live-picture trial codec=\(codec) no encoder for it here")
      DispatchQueue.main.async { self.view(codecs: Array(codecs.dropFirst()), seconds: seconds, way: way) }
    }
  }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(TrialDelegate.self))
