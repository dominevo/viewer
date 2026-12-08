import Foundation
import Intents
import UserNotifications

/// The "message from a person" style: the bucket icon as the avatar, the
/// bucket name as the sender. Built only from a `SenderDescriptor`, which is
/// nil whenever the sender asked for a plain notification.
enum CommunicationNotification {
  static func apply(
    to content: UNNotificationContent, sender: SenderDescriptor, avatar: Data?, log: PushKitLog
  ) async -> UNNotificationContent {
    let handle = INPersonHandle(value: sender.senderId, type: .unknown)
    let person = INPerson(
      personHandle: handle, nameComponents: nil, displayName: sender.displayName,
      image: avatar.map { INImage(imageData: $0) }, contactIdentifier: nil, customIdentifier: sender.senderId)
    let intent = INSendMessageIntent(
      recipients: nil, outgoingMessageType: .outgoingMessageText, content: sender.messageText,
      speakableGroupName: nil, conversationIdentifier: sender.conversationId, serviceName: nil,
      sender: person, attachments: nil)
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .incoming
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      interaction.donate { error in
        if error != nil { log.warning("communication donation failed") }
        continuation.resume()
      }
    }
    do {
      return try content.updating(from: intent)
    } catch {
      log.warning("communication content update failed; delivering a plain notification")
      return content
    }
  }
}
