import Foundation

/// The address of a pass handed in by the app's JavaScript. Over `https` any host; over `http` only a name of the home
/// network or an address of a private network or of a private mesh. Read strictly: what two readers could take for two
/// hosts is refused.
enum HandedAddress {
  enum Refusal: String, Error {
    case notAnAddress = "not-an-address"
    case scheme
    case userInfo = "user-info"
    case host
    case port
  }

  static func read(_ text: String) -> Result<URL, Refusal> {
    let lower = text.lowercased()
    let isSecure = lower.hasPrefix("https://")
    guard isSecure || lower.hasPrefix("http://") else { return .failure(.scheme) }
    guard text.unicodeScalars.allSatisfy({ $0.value > 0x20 && $0.value < 0x7f }),
      !text.contains(where: { "\\%?#".contains($0) })
    else { return .failure(.notAnAddress) }
    let authority = String(lower.dropFirst(isSecure ? 8 : 7).prefix { $0 != "/" })
    guard !authority.contains("@") else { return .failure(.userInfo) }
    guard let parts = split(authority) else { return .failure(.host) }
    if let port = parts.port {
      guard !port.isEmpty, port.allSatisfy(\.isNumber), let number = Int(port), (1...65535).contains(number) else {
        return .failure(.port)
      }
    }
    guard isSecure || (parts.isBracketed ? isPrivateV6(parts.host) : isPrivateV4(parts.host) || isHomeName(parts.host))
    else { return .failure(.host) }
    // The system's reading must be of the same host.
    guard let url = URL(string: text), url.host?.lowercased() == parts.host else { return .failure(.notAnAddress) }
    return .success(url)
  }

  private static func split(_ authority: String) -> (host: String, port: String?, isBracketed: Bool)? {
    if authority.hasPrefix("[") {
      guard let close = authority.firstIndex(of: "]") else { return nil }
      let host = String(authority[authority.index(after: authority.startIndex)..<close])
      let rest = authority[authority.index(after: close)...]
      guard !host.isEmpty, rest.isEmpty || rest.hasPrefix(":") else { return nil }
      return (host, rest.isEmpty ? nil : String(rest.dropFirst()), true)
    }
    let pieces = authority.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
    guard let host = pieces.first, !host.isEmpty, pieces.count <= 2 else { return nil }
    return (host, pieces.count == 2 ? pieces[1] : nil, false)
  }

  /// Four decimal numbers with no leading zero, in 10/8, 172.16/12, 192.168/16, 169.254/16 or the mesh's 100.64/10.
  private static func isPrivateV4(_ host: String) -> Bool {
    let pieces = host.split(separator: ".", omittingEmptySubsequences: false)
    let numbers = pieces.compactMap { piece in UInt8(piece).flatMap { String($0) == piece ? $0 : nil } }
    guard pieces.count == 4, numbers.count == 4 else { return false }
    switch (numbers[0], numbers[1]) {
    case (10, _), (192, 168), (169, 254): return true
    case (172, 16...31), (100, 64...127): return true
    default: return false
    }
  }

  /// Unique-local (`fc00::/7`, which holds a mesh's) or link-local (`fe80::/10`).
  private static func isPrivateV6(_ host: String) -> Bool {
    var address = in6_addr()
    guard inet_pton(AF_INET6, host, &address) == 1 else { return false }
    let bytes = withUnsafeBytes(of: &address) { [UInt8]($0) }
    return bytes[0] & 0xfe == 0xfc || (bytes[0] == 0xfe && bytes[1] & 0xc0 == 0x80)
  }

  /// `.local`, `.lan`, `.internal`, a name under `home.arpa`, or one label that is a word: not a number some reader
  /// takes for an address, and not this device itself.
  private static func isHomeName(_ host: String) -> Bool {
    let labels = host.split(separator: ".", omittingEmptySubsequences: false)
    guard labels.allSatisfy({ !$0.isEmpty && $0.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" } }) else { return false }
    if labels.count == 1 {
      let isHex = host.hasPrefix("0x") && host.dropFirst(2).allSatisfy(\.isHexDigit)
      return !isHex && host != "localhost" && host.contains(where: \.isLetter)
    }
    if let last = labels.last, ["local", "lan", "internal"].contains(last) { return true }
    return labels.count >= 3 && host.hasSuffix(".home.arpa")
  }
}
