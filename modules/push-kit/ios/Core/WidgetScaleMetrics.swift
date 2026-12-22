import Foundation

/// The point sizes of the tokens, the ONE table: the fit measures with it and the host (`WidgetScale`) paints with it.
public enum WidgetScaleMetrics {
  public static func space(_ space: WidgetSpace) -> Double {
    switch space {
    case .none: return 0
    case .xs: return 2
    case .s: return 4
    case .m: return 8
    case .l: return 12
    case .xl: return 16
    }
  }

  public static func text(_ size: WidgetSize) -> Double {
    switch size {
    case .xxs: return 8
    case .xs: return 10
    case .s: return 12
    case .m: return 14
    case .l: return 18
    case .xl: return 22
    case .xxl: return 28
    case .display: return 34
    case .title: return 13
    case .label: return 11
    }
  }

  public static func icon(_ size: WidgetSize) -> Double {
    switch size {
    case .xxs: return 10
    case .xs: return 14
    case .s: return 18
    case .m: return 22
    case .l: return 26
    case .xl: return 40
    case .xxl: return 56
    case .display: return 72
    case .title: return 20
    case .label: return 16
    }
  }
}
