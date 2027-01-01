import AVFoundation
import ExpoModulesCore
import UIKit

/// The screen's brightness and the audio outputs that appear or go away (planning#1762). It only READS the audio route:
/// it never sets a category and never activates the session, which calls and the live player own.
public final class DominevoMediaDeviceModule: Module {
  private var hold = BrightnessHold()
  private var resignObserver: NSObjectProtocol?
  private var routeObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("DominevoMediaDevice")

    Events("onOutputChange")

    OnCreate {
      self.resignObserver = NotificationCenter.default.addObserver(
        forName: UIApplication.willResignActiveNotification, object: nil, queue: .main
      ) { [weak self] _ in self?.restoreBrightness() }
    }

    OnDestroy {
      if let observer = self.resignObserver { NotificationCenter.default.removeObserver(observer) }
      self.resignObserver = nil
      self.stopObservingRoute()
      DispatchQueue.main.async { self.restoreBrightness() }
    }

    OnStartObserving("onOutputChange") {
      self.startObservingRoute()
    }
    OnStopObserving("onOutputChange") {
      self.stopObservingRoute()
    }

    // planning#1777. A probe for the logs; not part of the API an app's screen gets.
    AsyncFunction("describeWindows") { () -> [[String: Any]] in
      WindowProbe.describe()
    }.runOnQueue(.main)

    AsyncFunction("getBrightness") { () -> Double in
      Double(UIScreen.main.brightness)
    }.runOnQueue(.main)

    AsyncFunction("setBrightness") { (value: Double) in
      let active = UIApplication.shared.applicationState == .active
      switch self.hold.set(value, current: Double(UIScreen.main.brightness), active: active) {
      case .apply(let level): UIScreen.main.brightness = CGFloat(level)
      case .ignore: break
      case .refuse: throw InvalidBrightnessException()
      }
    }.runOnQueue(.main)

    AsyncFunction("restoreBrightness") {
      self.restoreBrightness()
    }.runOnQueue(.main)
  }

  /// Main queue only.
  private func restoreBrightness() {
    if let level = hold.restore() { UIScreen.main.brightness = CGFloat(level) }
  }

  private func startObservingRoute() {
    stopObservingRoute()
    routeObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
    ) { [weak self] notification in self?.routeChanged(notification) }
  }

  private func stopObservingRoute() {
    if let observer = routeObserver { NotificationCenter.default.removeObserver(observer) }
    routeObserver = nil
  }

  private func routeChanged(_ notification: Notification) {
    guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
      let reason = AVAudioSession.RouteChangeReason(rawValue: raw)
    else { return }
    let previous = notification.userInfo?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription
    let changes = outputChanges(
      reason: Self.reason(reason),
      previous: Self.outputs(of: previous),
      current: Self.outputs(of: AVAudioSession.sharedInstance().currentRoute))
    for change in changes {
      sendEvent("onOutputChange", ["connected": change.connected, "kind": change.kind.rawValue])
    }
  }

  private static func reason(_ reason: AVAudioSession.RouteChangeReason) -> RouteReason {
    switch reason {
    case .newDeviceAvailable: return .newDevice
    case .oldDeviceUnavailable: return .oldDeviceGone
    default: return .other
    }
  }

  private static func outputs(of route: AVAudioSessionRouteDescription?) -> [AudioOutput] {
    (route?.outputs ?? []).map { AudioOutput(port: port($0.portType), uid: $0.uid) }
  }

  private static func port(_ type: AVAudioSession.Port) -> OutputPort {
    switch type {
    case .builtInSpeaker: return .builtInSpeaker
    case .builtInReceiver: return .builtInReceiver
    case .headphones: return .headphones
    case .lineOut: return .lineOut
    case .usbAudio: return .usbAudio
    case .bluetoothA2DP: return .bluetoothA2DP
    case .bluetoothHFP: return .bluetoothHFP
    case .bluetoothLE: return .bluetoothLE
    default: return .other
    }
  }
}

final class InvalidBrightnessException: Exception {
  override var reason: String { "The brightness must be a number" }
}
