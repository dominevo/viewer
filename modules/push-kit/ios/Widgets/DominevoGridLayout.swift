import AppIntents
import SwiftUI
import WidgetKit

/// The Devices grid widget's Layout parameter (planning#1431): Automatic (the widget's own devices and density, as ever) or one of
/// the user's saved grids on the selected server. A saved grid is complete (devices, places, spans, labels, density), so the
/// widget's own list and density are ignored while one is picked. Decoding, placement and the checks of the hub's answer live in
/// `WatchCore/GridLayouts.swift` and `GridLayoutRead.swift`, where `swift test` covers them.

/// A layout the picker offers. Its id is `<slot>:<gridId>` (`GridLayoutPick`), so a widget moved to another server never draws the
/// first server's grid; `automatic` is the one entry that names no server.
struct GridLayoutEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Layout"
  static var defaultQuery = GridLayoutQuery()

  let id: String
  let name: String
  /// "Medium · Squares": the size and density of the grid; none for Automatic and for an id no list knows.
  let subtitle: String?

  var displayRepresentation: DisplayRepresentation {
    if id == GridLayoutPick.automaticId { return DisplayRepresentation(title: "Automatic") }
    guard let subtitle else { return DisplayRepresentation(title: "\(name)") }
    return DisplayRepresentation(title: "\(name)", subtitle: "\(subtitle)")
  }

  static let automatic = GridLayoutEntity(id: GridLayoutPick.automaticId, name: "", subtitle: nil)

  init(id: String, name: String, subtitle: String?) {
    self.id = id
    self.name = name
    self.subtitle = subtitle
  }

  init(pick: GridLayoutPick, layout: SavedGrid) {
    self.init(id: pick.id, name: layout.name, subtitle: GridLayoutText.subtitle(layout))
  }

  /// A pick no list knows keeps its id, so a configuration is never silently emptied.
  init(id: String) { self.init(id: id, name: id, subtitle: nil) }
}

struct GridLayoutQuery: EntityQuery {
  /// The server of the widget being configured: the grids are the ones of that server.
  @IntentParameterDependency<DevicesWidgetIntent>(\.$server) var multiple

  private var server: String? { multiple?.server.id }

  /// Asked before every timeline of a configured widget: the cached grids answer first (`GridLayoutRead.lookup`).
  func entities(for identifiers: [String]) async throws -> [GridLayoutEntity] {
    let picks = identifiers.compactMap { GridLayoutPick(id: $0) }
    var known: [String: [String: SavedGrid]] = [:]
    var out: [GridLayoutEntity] = []
    for id in identifiers {
      guard id != GridLayoutPick.automaticId else {
        out.append(.automatic)
        continue
      }
      guard let pick = GridLayoutPick(id: id) else {
        out.append(GridLayoutEntity(id: id))
        continue
      }
      if known[pick.slot] == nil {
        known[pick.slot] = await GridLayoutHub.lookup(ids: picks.filter { $0.slot == pick.slot }.map(\.gridId), server: pick.slot)
      }
      out.append(known[pick.slot]?[pick.gridId].map { GridLayoutEntity(pick: pick, layout: $0) } ?? GridLayoutEntity(id: id))
    }
    return out
  }

  func suggestedEntities() async throws -> [GridLayoutEntity] {
    let (_, slot) = DevicePicker.context(server: server, trace: "layout picker")
    guard let slot else { return [.automatic] }
    let layouts = await GridLayoutHub.layouts(server: server, trace: "layout picker")
    return [.automatic] + layouts.map { GridLayoutEntity(pick: GridLayoutPick(slot: slot, gridId: $0.id), layout: $0) }
  }
}

enum GridLayoutHub {
  /// The saved grids of the widget's server: the hub's list, else the last one it gave (`GridLayoutRead.list`).
  static func layouts(server: String?, trace: String) async -> [SavedGrid] {
    let (access, slot) = DevicePicker.context(server: server, trace: trace)
    guard let slot else { return [] }
    let layouts = await GridLayoutRead.list(
      credentials: access?.credentials, slot: slot, cache: GridLayoutCache.appGroup(), http: URLSessionHTTP(), log: DesignHub.log)
    DesignHub.log.flush()
    return layouts
  }

  /// The grids `ids` name on `server` (the picks' own slot), by id: the cached ones when they hold them all, else one bounded
  /// read of the hub's list, whose outcome the process remembers.
  static func lookup(ids: [String], server: String) async -> [String: SavedGrid] {
    let layouts = await GridLayoutRead.lookup(
      ids: ids, credentials: DevicePicker.askingCredentials(slot: server, trace: "layout lookup"), slot: server,
      cache: GridLayoutCache.appGroup(), http: URLSessionHTTP(), log: DesignHub.log, gate: .process)
    DesignHub.log.flush()
    return layouts
  }
}

extension DevicesTimeline {
  /// One refresh of the grid widget with a saved grid picked. Only the grid's own server is read (a grid picked on another one is
  /// refused with words and nothing is asked of the hub); the grid is read before its devices, so a grid that was deleted says
  /// so, and one that could not be read keeps its last good copy.
  static func buildLayout(
    pick id: String, server: String?, background: CalendarTint?, family: WidgetFamily, frame: CGSize
  ) async -> Timeline<LevelEntry> {
    let now = Date()
    let policy = TimelineReloadPolicy.after(now.addingTimeInterval(DesignTimeline.refreshInterval))
    func said(_ message: GridLayoutMessage) -> Timeline<LevelEntry> {
      DesignHub.log.warning("devices widget layout not drawn", ["reason": "\(message)"])
      DesignHub.log.flush()
      let entry = LevelEntry(
        date: now, grid: LevelEntry.placeholder(frame).grid, cells: [], hidden: 0, hint: GridLayoutText.message(message), background: background)
      return Timeline(entries: [entry], policy: policy)
    }
    guard let access = DesignHub.access(server: server, trace: "devices widget layout") else { return said(.unreadable) }
    let pick: GridLayoutPick
    switch GridLayoutResolve.pick(id, signedInSlot: access.slot) {
    case .failure(let message): return said(message)
    case .success(let found): pick = found
    }
    let outcome = await GridLayoutRead.read(
      credentials: access.credentials, id: pick.gridId, slot: access.slot, cache: GridLayoutCache.appGroup(), http: URLSessionHTTP(),
      log: DesignHub.log)
    switch GridLayoutResolve.decide(outcome, size: size(family), frame: frame) {
    case .message(let message): return said(message)
    case .show(let plan, let layout):
      let devices = await readDevices(picks: GridLayoutDraw.picks(layout, slot: access.slot), access: access)
      let drawn = GridLayoutDraw.cells(plan, devices: devices)
      if drawn.dropped > 0 { DesignHub.log.warning("devices widget layout cells empty", ["empty": drawn.dropped, "cells": plan.placements.count]) }
      DesignHub.log.flush()
      let hint = drawn.cells.isEmpty ? WidgetText.devicesUnavailable() : nil
      let entry = LevelEntry(date: now, grid: plan.grid, cells: drawn.cells, hidden: 0, hint: hint, title: plan.title, background: background)
      return Timeline(entries: [entry], policy: policy)
    }
  }
}
