import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// What a Devices widget draws (planning#1417): for each picked device its tile (`getTiles`), its design (`getDeviceDesigns`) and
// the reads that design asks for (`readValues`). A design carries no state; the tile and the values are the state.

public enum LevelDevicesRead {
  /// The devices in pick order. A device with no tile (the hub did not answer for it) or no design (gone, or not visible to the
  /// caller) is not drawn; the counts are logged, never an id or a name.
  public static func read(
    picks: [String], signedInSlot: String?, tiles tileSource: WidgetTilesSource, values valueSource: WidgetValueSource,
    designs: ([Int]) async -> [Int: LevelDesign], log: PushKitLog?
  ) async -> [LevelDevice] {
    let answer = await DevicesTilesRead.read(picks: picks, signedInSlot: signedInSlot, source: tileSource, log: log)
    guard !answer.tiles.isEmpty else { return [] }
    let held = await designs(answer.deviceIds)
    var shown: [LevelDevice] = []
    for id in answer.deviceIds {
      guard let design = held[id], let tile = answer.tiles.first(where: { $0.ref == .device(id) }) else { continue }
      let data = await WidgetData.read(design.design, values: valueSource).stamped(slot: signedInSlot)
      shown.append(
        LevelDevice(
          design: design.design, tile: tile, values: data.values, commands: design.commands, controls: design.controls, slot: signedInSlot))
    }
    if shown.count < answer.deviceIds.count {
      log?.warning("devices widget not drawn", ["picked": answer.deviceIds.count, "tiles": answer.tiles.count, "drawn": shown.count])
    }
    return shown
  }
}
