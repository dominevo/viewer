/**
 * The units a value can be shown in, by the hub's quantity: the twin of `WidgetUnits.scales` in the Swift renderer, whose
 * base units are the hub's own (`QUANTITY_BASE`). `__tests__/unit-scales.spec.ts` compares this table with both, so the
 * designer never offers a unit the widget cannot convert to. Pure — no React.
 */

/** `base = shown * factor + offset`. */
interface UnitScale {
  readonly factor: number
  readonly offset: number
}

type Scales = Readonly<Record<string, UnitScale>>

const by = (factor: number, offset = 0): UnitScale => ({ factor, offset })

/** A quantity that is not here has one unit only (humidity, illuminance, an index), so there is nothing to choose. */
export const UNIT_SCALES: Readonly<Record<string, Scales>> = {
  temperature: { '°C': by(1), '°F': by(5 / 9, (-32 * 5) / 9), K: by(1, -273.15) },
  pressure: { hPa: by(1), mbar: by(1), kPa: by(10), Pa: by(0.01), bar: by(1000), inHg: by(33.8639), mmHg: by(1.33322), psi: by(68.9476) },
  speed: { 'm/s': by(1), 'km/h': by(1 / 3.6), mph: by(0.44704), kn: by(0.514444) },
  precipitation: { mm: by(1), cm: by(10), in: by(25.4) },
  'precipitation-rate': { 'mm/h': by(1), 'in/h': by(25.4) },
  length: { m: by(1), mm: by(0.001), cm: by(0.01), km: by(1000), in: by(0.0254), ft: by(0.3048), mi: by(1609.344) },
  power: { W: by(1), kW: by(1000) },
  energy: { kWh: by(1), Wh: by(0.001), MWh: by(1000) },
  voltage: { V: by(1), mV: by(0.001) },
  current: { A: by(1), mA: by(0.001) },
  mass: { kg: by(1), g: by(0.001), lb: by(0.453592), oz: by(0.0283495) },
  volume: { L: by(1), mL: by(0.001), gal: by(3.785411784) },
  duration: { s: by(1), min: by(60), h: by(3600), d: by(86400) },
}

/** The units to offer for a value of `quantity`, its own first; empty when there is no choice to make. */
export function unitsFor(quantity: string | undefined): readonly string[] {
  return quantity === undefined ? [] : Object.keys(UNIT_SCALES[quantity] ?? {})
}

/** `value` of `quantity` from one shown unit to another; `null` when either is not one of its units. */
export function convertShown(value: number, quantity: string | undefined, from: string | null, to: string | null): number | null {
  if (from === to) return value
  const scales = quantity === undefined ? undefined : UNIT_SCALES[quantity]
  const source = from === null ? undefined : scales?.[from]
  const target = to === null ? undefined : scales?.[to]
  if (source === undefined || target === undefined) return null
  return (value * source.factor + source.offset - target.offset) / target.factor
}
