import DeviceCheck
import Foundation

/// `DCAppAttestService` behind the core's `AppAttestBackend`. App target only: the extensions never attest.
/// The service answers only on a real device; the simulator and a build without the capability are
/// "unsupported", which keeps the provider off (planning#957 5.1).
struct DeviceCheckAppAttest: AppAttestBackend {
  private var service: DCAppAttestService { DCAppAttestService.shared }

  var isSupported: Bool { service.isSupported }

  func generateKey() async throws -> String {
    try await translated { try await service.generateKey() }
  }

  func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data {
    try await translated { try await service.attestKey(keyId, clientDataHash: clientDataHash) }
  }

  func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data {
    try await translated { try await service.generateAssertion(keyId, clientDataHash: clientDataHash) }
  }

  /// `DCError.invalidKey` is the one failure the caller acts on (a new key and a full re-registration).
  private func translated<T>(_ call: () async throws -> T) async throws -> T {
    do {
      return try await call()
    } catch let error as DCError where error.code == .invalidKey {
      throw AppAttestError.invalidKey
    } catch let error as DCError where error.code == .featureUnsupported {
      throw AppAttestError.unsupported
    } catch {
      throw AppAttestError.failed("\((error as NSError).domain) \((error as NSError).code)")
    }
  }
}
