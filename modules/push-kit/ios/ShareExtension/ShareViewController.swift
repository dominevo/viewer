import MobileCoreServices
import UIKit
import UniformTypeIdentifiers

/// The share extension (planning#1264): copies every shared attachment into the App Group inbox
/// `shared-inbox/<uuid>/` with a manifest, then opens the app on `<scheme>://share?inbox=<uuid>`. Any file type
/// is taken; what to do with it is the receiving app's concern. When the system will not let an extension open the
/// app, the sheet says so and the person opens Dominevo by hand (the inbox stays for 24 h).
final class ShareViewController: UIViewController {
  private let label = UILabel()
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let doneButton = UIButton(type: .system)

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    label.textAlignment = .center
    label.numberOfLines = 0
    label.font = .preferredFont(forTextStyle: .headline)
    doneButton.setTitle(Self.localized("Done", "Fine"), for: .normal)
    doneButton.addTarget(self, action: #selector(finish), for: .touchUpInside)
    doneButton.isHidden = true
    let stack = UIStackView(arrangedSubviews: [spinner, label, doneButton])
    stack.axis = .vertical
    stack.spacing = 16
    stack.alignment = .center
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
    ])
    label.text = Self.localized("Preparing…", "Preparazione…")
    spinner.startAnimating()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    Task { await run() }
  }

  private func run() async {
    guard let inboxId = await copyAttachments() else { return show(Self.localized("Nothing to share.", "Niente da condividere.")) }
    guard let scheme = Bundle.main.object(forInfoDictionaryKey: "ShareTargetScheme") as? String,
      let url = ShareInbox.openURL(scheme: scheme, inboxId: inboxId)
    else { return show(Self.openManually) }
    if await openHostApp(url) {
      extensionContext?.completeRequest(returningItems: nil)
    } else {
      show(Self.openManually)
    }
  }

  /// The inbox id, or nil when nothing could be copied.
  private func copyAttachments() async -> String? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "PushKitAppGroup") as? String,
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
    let id = UUID().uuidString.lowercased()
    let directory = ShareInbox.directory(container: container, id: id)
    do { try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true) } catch { return nil }

    var entries: [ShareManifestEntry] = []
    for provider in providers {
      guard let typeId = provider.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .data) == true }),
        let entry = await copy(provider, typeId: typeId, index: entries.count, into: directory)
      else { continue }
      entries.append(entry)
    }
    guard !entries.isEmpty else {
      try? FileManager.default.removeItem(at: directory)
      return nil
    }
    do {
      try ShareManifest(files: entries).encoded().write(to: directory.appendingPathComponent(ShareInbox.manifestFile))
    } catch {
      try? FileManager.default.removeItem(at: directory)
      return nil
    }
    return id
  }

  private func copy(_ provider: NSItemProvider, typeId: String, index: Int, into directory: URL) async -> ShareManifestEntry? {
    await withCheckedContinuation { continuation in
      // The temporary URL is deleted when this handler returns: the copy happens inside it.
      provider.loadFileRepresentation(forTypeIdentifier: typeId) { source, _ in
        guard let source else { return continuation.resume(returning: nil) }
        let name = provider.suggestedName.map { name in
          (name as NSString).pathExtension.isEmpty ? name + (source.pathExtension.isEmpty ? "" : "." + source.pathExtension) : name
        } ?? source.lastPathComponent
        let stored = ShareInbox.storedName(index: index, original: source.lastPathComponent)
        let destination = directory.appendingPathComponent(stored)
        do {
          try FileManager.default.copyItem(at: source, to: destination)
          let size = (try? FileManager.default.attributesOfItem(atPath: destination.path)[.size] as? NSNumber)?.int64Value
          continuation.resume(
            returning: ShareManifestEntry(file: stored, name: name, size: size, mimeType: UTType(typeId)?.preferredMIMEType))
        } catch {
          continuation.resume(returning: nil)
        }
      }
    }
  }

  /// An extension has no `UIApplication.shared`; the responder chain reaches the host app's. `openURL:options:completionHandler:`
  /// is called through the runtime because the typed API is unavailable to extensions. The answer is `false` when
  /// the system refused, and the sheet then asks the person to open the app.
  private func openHostApp(_ url: URL) async -> Bool {
    var responder: UIResponder? = self
    while let current = responder {
      if let application = current as? UIApplication {
        let selector = NSSelectorFromString("openURL:options:completionHandler:")
        guard let method = class_getInstanceMethod(UIApplication.self, selector) else { return false }
        typealias OpenFunction = @convention(c) (AnyObject, Selector, URL, [UIApplication.OpenExternalURLOptionsKey: Any], ((Bool) -> Void)?) -> Void
        let open = unsafeBitCast(method_getImplementation(method), to: OpenFunction.self)
        return await withCheckedContinuation { continuation in
          open(application, selector, url, [:]) { continuation.resume(returning: $0) }
        }
      }
      responder = current.next
    }
    return false
  }

  private func show(_ text: String) {
    spinner.stopAnimating()
    label.text = text
    doneButton.isHidden = false
  }

  @objc private func finish() {
    extensionContext?.completeRequest(returningItems: nil)
  }

  private static var openManually: String { localized("Open Dominevo to continue", "Apri Dominevo per continuare") }

  private static func localized(_ english: String, _ italian: String) -> String {
    Locale.preferredLanguages.first?.hasPrefix("it") == true ? italian : english
  }
}
