import Foundation
import Network

/// The network path the open runs over (wifi, cellular, ...), for the live open timeline. No entitlement is needed;
/// the first answer arrives within milliseconds and is only read at the summary.
final class NetworkPathProbe {
  private let monitor = NWPathMonitor()
  private let queue = DispatchQueue(label: "push-kit.network-path")

  /// Called on the main queue with every new label.
  func start(_ onLabel: @escaping (String) -> Void) {
    monitor.pathUpdateHandler = { path in
      let label = LiveTimeline.networkLabel(
        satisfied: path.status == .satisfied, wifi: path.usesInterfaceType(.wifi),
        cellular: path.usesInterfaceType(.cellular), wired: path.usesInterfaceType(.wiredEthernet))
      DispatchQueue.main.async { onLabel(label) }
    }
    monitor.start(queue: queue)
  }

  func stop() { monitor.cancel() }
}
