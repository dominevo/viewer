import CoreGraphics
import Foundation

/// One absolute drawing step of an SVG path.
public enum SVGPathSegment: Equatable {
  case move(CGPoint)
  case line(CGPoint)
  case quad(control: CGPoint, to: CGPoint)
  case cubic(control1: CGPoint, control2: CGPoint, to: CGPoint)
  case close
}

public enum SVGPathError: Error, Equatable {
  /// A command letter this reader does not know, at the character offset.
  case unknownCommand(Character, offset: Int)
  /// A number or arc flag was expected at the offset.
  case expectedNumber(offset: Int)
  /// Drawing before any `M`.
  case noCurrentPoint(offset: Int)
}

/// Reads the `d` of an SVG path into absolute segments: every command of the SVG path grammar, relative or absolute,
/// with compact numbers (`-.5.5`) and compact arc flags (`a1 1 0 011 1`). Arcs become cubic curves. The icon catalog
/// (`CatalogIcons`) is the only input; the reader is pure so it is tested on macOS like the rest of Core.
public enum SVGPath {
  public static func parse(_ d: String) throws -> [SVGPathSegment] {
    var reader = Reader(Array(d.unicodeScalars))
    return try reader.segments()
  }

  /// The path as a CoreGraphics path, in the same 24 box the icon was drawn in.
  public static func cgPath(_ segments: [SVGPathSegment]) -> CGPath {
    let path = CGMutablePath()
    for segment in segments {
      switch segment {
      case .move(let p): path.move(to: p)
      case .line(let p): path.addLine(to: p)
      case .quad(let c, let p): path.addQuadCurve(to: p, control: c)
      case .cubic(let c1, let c2, let p): path.addCurve(to: p, control1: c1, control2: c2)
      case .close: path.closeSubpath()
      }
    }
    return path
  }

  private struct Reader {
    let chars: [Unicode.Scalar]
    var index = 0
    var current = CGPoint.zero
    var start = CGPoint.zero
    var lastCubicControl: CGPoint?
    var lastQuadControl: CGPoint?
    var hasPoint = false
    var out: [SVGPathSegment] = []

    init(_ chars: [Unicode.Scalar]) { self.chars = chars }

    mutating func segments() throws -> [SVGPathSegment] {
      var command: Character?
      while true {
        skipSeparators()
        guard index < chars.count else { break }
        let scalar = chars[index]
        if isLetter(scalar) {
          command = Character(scalar)
          index += 1
          if command == "z" || command == "Z" {
            out.append(.close)
            current = start
            lastCubicControl = nil
            lastQuadControl = nil
            continue
          }
        } else if command == nil || command == "z" || command == "Z" {
          throw SVGPathError.expectedNumber(offset: index)
        }
        guard let active = command else { break }
        try run(active)
        // After a move, further coordinate pairs are implicit lines.
        if active == "M" { command = "L" } else if active == "m" { command = "l" }
      }
      return out
    }

    private mutating func run(_ command: Character) throws {
      let relative = command.isLowercase
      let base = relative ? current : .zero
      switch command {
      case "M", "m":
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        out.append(.move(p))
        current = p
        start = p
        hasPoint = true
        lastCubicControl = nil
        lastQuadControl = nil
      case "L", "l":
        try requirePoint()
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        line(to: p)
      case "H", "h":
        try requirePoint()
        line(to: CGPoint(x: try number() + base.x, y: current.y))
      case "V", "v":
        try requirePoint()
        line(to: CGPoint(x: current.x, y: try number() + base.y))
      case "C", "c":
        try requirePoint()
        let c1 = CGPoint(x: try number() + base.x, y: try number() + base.y)
        let c2 = CGPoint(x: try number() + base.x, y: try number() + base.y)
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        cubic(c1, c2, p)
      case "S", "s":
        try requirePoint()
        let c1 = reflected(lastCubicControl)
        let c2 = CGPoint(x: try number() + base.x, y: try number() + base.y)
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        cubic(c1, c2, p)
      case "Q", "q":
        try requirePoint()
        let c = CGPoint(x: try number() + base.x, y: try number() + base.y)
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        quad(c, p)
      case "T", "t":
        try requirePoint()
        let c = reflected(lastQuadControl)
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        quad(c, p)
      case "A", "a":
        try requirePoint()
        let rx = try number()
        let ry = try number()
        let rotation = try number()
        let large = try flag()
        let sweep = try flag()
        let p = CGPoint(x: try number() + base.x, y: try number() + base.y)
        arc(rx: rx, ry: ry, rotation: rotation, large: large, sweep: sweep, to: p)
      default:
        throw SVGPathError.unknownCommand(command, offset: index - 1)
      }
    }

    private func requirePoint() throws {
      if !hasPoint { throw SVGPathError.noCurrentPoint(offset: index) }
    }

    private func reflected(_ control: CGPoint?) -> CGPoint {
      guard let control else { return current }
      return CGPoint(x: 2 * current.x - control.x, y: 2 * current.y - control.y)
    }

    private mutating func line(to p: CGPoint) {
      out.append(.line(p))
      current = p
      lastCubicControl = nil
      lastQuadControl = nil
    }

    private mutating func cubic(_ c1: CGPoint, _ c2: CGPoint, _ p: CGPoint) {
      out.append(.cubic(control1: c1, control2: c2, to: p))
      current = p
      lastCubicControl = c2
      lastQuadControl = nil
    }

    private mutating func quad(_ c: CGPoint, _ p: CGPoint) {
      out.append(.quad(control: c, to: p))
      current = p
      lastQuadControl = c
      lastCubicControl = nil
    }

    /// The endpoint form of an arc (SVG implementation notes F.6.5) as at most quarter-turn cubic pieces.
    private mutating func arc(rx rxIn: Double, ry ryIn: Double, rotation: Double, large: Bool, sweep: Bool, to p: CGPoint) {
      let from = current
      var rx = abs(rxIn)
      var ry = abs(ryIn)
      if from == p { return }
      if rx == 0 || ry == 0 {
        line(to: p)
        return
      }
      let phi = rotation * .pi / 180
      let cosPhi = cos(phi)
      let sinPhi = sin(phi)
      let dx = (Double(from.x) - Double(p.x)) / 2
      let dy = (Double(from.y) - Double(p.y)) / 2
      let x1 = cosPhi * dx + sinPhi * dy
      let y1 = -sinPhi * dx + cosPhi * dy
      let lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
      if lambda > 1 {
        let scale = lambda.squareRoot()
        rx *= scale
        ry *= scale
      }
      let numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
      let denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1
      var factor = denominator == 0 ? 0 : (max(0, numerator) / denominator).squareRoot()
      if large == sweep { factor = -factor }
      let cxp = factor * rx * y1 / ry
      let cyp = -factor * ry * x1 / rx
      let cx = cosPhi * cxp - sinPhi * cyp + (Double(from.x) + Double(p.x)) / 2
      let cy = sinPhi * cxp + cosPhi * cyp + (Double(from.y) + Double(p.y)) / 2
      let startAngle = atan2((y1 - cyp) / ry, (x1 - cxp) / rx)
      var delta = atan2((-y1 - cyp) / ry, (-x1 - cxp) / rx) - startAngle
      if sweep && delta < 0 { delta += 2 * .pi }
      if !sweep && delta > 0 { delta -= 2 * .pi }

      let pieces = max(1, Int((abs(delta) / (.pi / 2)).rounded(.up)))
      let step = delta / Double(pieces)
      let k = 4 / 3 * tan(step / 4)
      var angle = startAngle
      for piece in 0..<pieces {
        let nextAngle = angle + step
        let (cos1, sin1) = (cos(angle), sin(angle))
        let (cos2, sin2) = (cos(nextAngle), sin(nextAngle))
        func map(_ ux: Double, _ uy: Double) -> CGPoint {
          let x = rx * ux
          let y = ry * uy
          return CGPoint(x: cosPhi * x - sinPhi * y + cx, y: sinPhi * x + cosPhi * y + cy)
        }
        let c1 = map(cos1 - k * sin1, sin1 + k * cos1)
        let c2 = map(cos2 + k * sin2, sin2 - k * cos2)
        // The last piece lands exactly on the requested endpoint.
        let end = piece == pieces - 1 ? p : map(cos2, sin2)
        cubic(c1, c2, end)
        angle = nextAngle
      }
    }

    private func isLetter(_ s: Unicode.Scalar) -> Bool {
      (s.value >= 65 && s.value <= 90) || (s.value >= 97 && s.value <= 122)
    }

    private mutating func skipSeparators() {
      while index < chars.count, chars[index] == " " || chars[index] == "," || chars[index] == "\n" || chars[index] == "\t" || chars[index] == "\r" {
        index += 1
      }
    }

    /// An arc flag is one `0` or `1`, with no separator needed after it.
    private mutating func flag() throws -> Bool {
      skipSeparators()
      guard index < chars.count, chars[index] == "0" || chars[index] == "1" else {
        throw SVGPathError.expectedNumber(offset: index)
      }
      defer { index += 1 }
      return chars[index] == "1"
    }

    private mutating func number() throws -> Double {
      skipSeparators()
      let begin = index
      var i = index
      if i < chars.count, chars[i] == "+" || chars[i] == "-" { i += 1 }
      var digits = 0
      while i < chars.count, isDigit(chars[i]) { i += 1; digits += 1 }
      if i < chars.count, chars[i] == "." {
        i += 1
        while i < chars.count, isDigit(chars[i]) { i += 1; digits += 1 }
      }
      guard digits > 0 else { throw SVGPathError.expectedNumber(offset: begin) }
      if i < chars.count, chars[i] == "e" || chars[i] == "E" {
        var j = i + 1
        if j < chars.count, chars[j] == "+" || chars[j] == "-" { j += 1 }
        if j < chars.count, isDigit(chars[j]) {
          while j < chars.count, isDigit(chars[j]) { j += 1 }
          i = j
        }
      }
      var text = ""
      text.unicodeScalars.append(contentsOf: chars[begin..<i])
      guard let value = Double(text) else { throw SVGPathError.expectedNumber(offset: begin) }
      index = i
      return value
    }

    private func isDigit(_ s: Unicode.Scalar) -> Bool { s.value >= 48 && s.value <= 57 }
  }
}

extension CatalogIcons {
  /// Whether the catalog draws `key`.
  public static func contains(_ key: String) -> Bool { paths[key] != nil }

  /// The icon as a path in its 24 box, or nil for a key the catalog does not have or a path that does not read.
  public static func path(for key: String) -> CGPath? {
    guard let d = paths[key], let segments = try? SVGPath.parse(d) else { return nil }
    return SVGPath.cgPath(segments)
  }
}
