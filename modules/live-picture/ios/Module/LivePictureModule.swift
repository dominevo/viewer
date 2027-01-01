import ExpoModulesCore

public class LivePictureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DominevoLivePicture")

    // The view can be heard: sound that comes later than its picture is waited for (planning#1368). The app reads it.
    Constant("playsLateSound") { true }

    // For the comparison of two players on one device: what the system counts against this process.
    Function("footprintMb") { () -> Double in PictureMemory.footprintMb }

    View(LivePictureView.self) {
      Events("onPictureState", "onPictureAspect", "onPictureQuality", "onPictureSound", "onPictureHeard", "onPicturePresented", "onPictureInPicture", "onTicketNeeded", "onChannelOfferNeeded")

      Prop("source") { (view: LivePictureView, source: LivePictureSource?) in view.setSource(source) }
      Prop("muted") { (view: LivePictureView, muted: Bool?) in view.setMuted(muted ?? true) }
      Prop("quality") { (view: LivePictureView, quality: String?) in view.setQuality(quality ?? "auto") }
      Prop("startsPictureInPictureByItself") { (view: LivePictureView, isOn: Bool?) in
        view.setStartsPictureInPictureByItself(isOn ?? false)
      }

      AsyncFunction("handTicket") { (view: LivePictureView, id: Int, ticket: String?) in view.hand(id, ticket) }
      AsyncFunction("handChannelAnswer") { (view: LivePictureView, id: Int, answer: String?) in view.hand(id, answer) }
      AsyncFunction("reopen") { (view: LivePictureView, intent: String?) in view.reopen(intent) }
      AsyncFunction("startPictureInPicture") { (view: LivePictureView) in view.startPictureInPicture() }
      AsyncFunction("stopPictureInPicture") { (view: LivePictureView) in view.stopPictureInPicture() }
      AsyncFunction("pictureInPictureRestored") { (view: LivePictureView, isShown: Bool) in view.pictureInPictureRestored(isShown) }
      AsyncFunction("stop") { (view: LivePictureView) in view.stop() }
    }
  }
}
