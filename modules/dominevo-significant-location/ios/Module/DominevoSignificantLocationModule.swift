import ExpoModulesCore

/// One batch for the system to upload. `body` holds the positions, `token` is the access token and never the refresh one.
struct TrailUploadRequest: Record {
  @Field var uploadId: String = ""
  @Field var hubId: String = ""
  @Field var url: String = ""
  @Field var token: String = ""
  @Field var body: String = ""
  @Field var seconds: Double = 0
}

public final class DominevoSignificantLocationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DominevoSignificantLocation")

    // Marks a binary that has the native significant-change monitor; an older one lacks it and the JS stays on
    // the low-power updates. `backgroundUploadVersion` marks one that has the upload and the hold on the app.
    Constants(["significantChangeVersion": 1, "backgroundUploadVersion": 1])

    Events("onFix", "onWorkExpiring")

    OnStartObserving("onFix") {
      SignificantLocationMonitor.shared.onFix = { [weak self] fix in
        self?.sendEvent("onFix", fix.asDictionary)
      }
    }
    OnStopObserving("onFix") {
      SignificantLocationMonitor.shared.onFix = nil
    }
    OnStartObserving("onWorkExpiring") {
      AppWork.shared.onExpiring = { [weak self] in self?.sendEvent("onWorkExpiring", [:]) }
    }
    OnStopObserving("onWorkExpiring") {
      AppWork.shared.onExpiring = nil
    }

    AsyncFunction("start") { SignificantLocationMonitor.shared.start() }
    AsyncFunction("stop") { SignificantLocationMonitor.shared.stop() }
    AsyncFunction("isMonitoring") { () -> Bool in SignificantLocationMonitor.shared.isMonitoring }
    AsyncFunction("peekFixes") { () -> [[String: Double]] in SignificantLocationMonitor.shared.peek().map(\.asDictionary) }
    AsyncFunction("discardFixes") { (through: Double) in SignificantLocationMonitor.shared.discard(through: through) }
    AsyncFunction("drainFixes") { () -> [[String: Double]] in SignificantLocationMonitor.shared.drain().map(\.asDictionary) }

    AsyncFunction("beginWork") { () -> Int? in AppWork.shared.begin() }
    AsyncFunction("endWork") { (id: Int) in AppWork.shared.end(id) }
    AsyncFunction("releaseWake") { AppWork.shared.releaseWake() }

    AsyncFunction("startUpload") { (request: TrailUploadRequest, promise: Promise) in
      TrailUploader.shared.start(
        uploadId: request.uploadId, hubId: request.hubId, url: request.url, token: request.token, body: request.body, seconds: request.seconds
      ) { promise.resolve($0) }
    }
    AsyncFunction("readUpload") { (promise: Promise) in
      TrailUploader.shared.read { result in
        switch result {
        case .success(let entry): promise.resolve(entry?.asDictionary)
        case .failure: promise.reject("ERR_TRAIL_UPLOAD", "The upload could not be read")
        }
      }
    }
    AsyncFunction("cancelUpload") { (hubId: String, promise: Promise) in
      TrailUploader.shared.cancel(hubId: hubId) { error in
        if error == nil { promise.resolve(nil) } else { promise.reject("ERR_TRAIL_UPLOAD", "The upload could not be deleted") }
      }
    }
  }
}
