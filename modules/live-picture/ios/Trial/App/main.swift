import UIKit

/// The trial app of the simulator: one view of the generated camera per codec, on a real window, then one line each
/// and the end. No network, no address, no sign-in.
final class TrialDelegate: NSObject, UIApplicationDelegate {}

/// The one scene of the trial (named in the app's property list by the build script): the system refuses an app
/// without one.
@objc(TrialScene)
final class TrialScene: NSObject, UIWindowSceneDelegate {
  var window: UIWindow?
  private var runs: [TrialRun] = []

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: scene)
    window.rootViewController = UIViewController()
    window.rootViewController?.view.backgroundColor = .black
    window.makeKeyAndVisible()
    self.window = window
    let seconds = Double(ProcessInfo.processInfo.environment["TRIAL_SECONDS"] ?? "") ?? 8
    var way = TrialHub.Way()
    way.jitterMs = Int(ProcessInfo.processInfo.environment["TRIAL_JITTER_MS"] ?? "") ?? 0
    way.burstPictures = 20
    way.drift = Double(ProcessInfo.processInfo.environment["TRIAL_DRIFT"] ?? "") ?? 0
    view(codecs: [.h264, .h265], seconds: seconds, way: way)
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
    run.run(codec: codec, seconds: seconds, way: way) { result in
      print(result?.line ?? "live-picture trial codec=\(codec) no encoder for it here")
      DispatchQueue.main.async { self.view(codecs: Array(codecs.dropFirst()), seconds: seconds, way: way) }
    }
  }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(TrialDelegate.self))
