import ExpoModulesCore

public class LivePictureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DominevoLivePicture")

    View(LivePictureView.self) {
      Events("onPictureState", "onPictureAspect", "onPictureQuality", "onPictureSound", "onPicturePresented", "onPictureInPicture", "onTicketNeeded")

      Prop("source") { (view: LivePictureView, source: LivePictureSource?) in view.setSource(source) }
      Prop("muted") { (view: LivePictureView, muted: Bool?) in view.setMuted(muted ?? true) }
      Prop("quality") { (view: LivePictureView, quality: String?) in view.setQuality(quality ?? "auto") }

      AsyncFunction("handTicket") { (view: LivePictureView, id: Int, ticket: String?) in view.handTicket(id, ticket) }
      AsyncFunction("startPictureInPicture") { (view: LivePictureView) in view.startPictureInPicture() }
      AsyncFunction("stopPictureInPicture") { (view: LivePictureView) in view.stopPictureInPicture() }
      AsyncFunction("pictureInPictureRestored") { (view: LivePictureView, isShown: Bool) in view.pictureInPictureRestored(isShown) }
      AsyncFunction("stop") { (view: LivePictureView) in view.stop() }
    }
  }
}
