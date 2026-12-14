import type { RackHistoryFrame } from '../../types/database.types';
import { rackName } from './canRacks.ts';

/* =============================================================================
   Rack history

   Pure mappings from the stored BMS CAN frames (GET /racks/history: one row per
   frame, with its rack, message and decoded values) to chart series.

   Every value is per rack: the BMS sends no system-level message. So the Racks
   tab plots one rack's measures over time, and the History tab plots the same
   charts with every rack's lines together (e.g. Rack 1 min, Rack 1 max,
   Rack 2 min, Rack 2 max on one cell-voltage chart).

   Points are the stored CAN messages (one per arrival, ~30 s apart while the
   dongle is sending). A rack that sent nothing at a point leaves a gap; nothing
   is interpolated. Frames that failed the range checks are left out unless the
   caller asks for them, because one test-pattern value (2338.8 V, 1.7 billion
   Ah) flattens every real value on the same axis.
   ========================================================================== */

export interface SeriesSpec {
  name: string;
  message: string;
  signal: string;
  /** Displayed = sent × scale (cell SOC/SOH arrive as 0–1). */
  scale?: number;
  /** Rack power: voltage × current from the same Rack Status 1 frame, in kW. */
  derived?: 'power';
}

export interface ChartSpec {
  id: string;
  title: string;
  unit: string;
  series: SeriesSpec[];
  zeroLine?: boolean;
}

export interface BuiltSeries {
  key: string;
  name: string;
  color: string;
  /** null where the rack sent nothing usable at that point (a gap). */
  data: (number | null)[];
}

export interface BuiltChart {
  id: string;
  title: string;
  unit: string;
  zeroLine: boolean;
  labels: string[];
  series: BuiltSeries[];
  /** Points left out because their frame failed the range checks. */
  hiddenOutOfRange: number;
}

const S1 = 'Rack Status 1';
const F1 = 'Rack Faults 1';
const S4 = 'Rack Status 4';
const S5 = 'Rack Status 5';
const S6 = 'Rack Status 6';
const S7 = 'Rack Status 7';
const S9 = 'Rack Status 9';

/** One rack's measures over time (Racks tab). Min and max of a measure share a chart. */
export const RACK_CHARTS: ChartSpec[] = [
  { id: 'soc', title: 'State of charge', unit: '%', series: [{ name: 'SOC', message: S1, signal: 'soc' }] },
  { id: 'soh', title: 'State of health', unit: '%', series: [{ name: 'SOH', message: S1, signal: 'soh' }] },
  {
    id: 'voltage',
    title: 'Rack voltage',
    unit: 'V',
    series: [
      { name: 'Pack voltage', message: S1, signal: 'pack_voltage' },
      { name: 'Load voltage', message: S1, signal: 'load_voltage' },
    ],
  },
  { id: 'current', title: 'Rack current', unit: 'A', zeroLine: true, series: [{ name: 'Current', message: S1, signal: 'rack_current' }] },
  { id: 'power', title: 'Rack power', unit: 'kW', zeroLine: true, series: [{ name: 'Power', message: S1, signal: 'power', derived: 'power' }] },
  {
    id: 'cell_voltage',
    title: 'Cell voltage, min / max',
    unit: 'V',
    series: [
      { name: 'Min cell', message: S4, signal: 'min_cell_voltage' },
      { name: 'Max cell', message: S4, signal: 'max_cell_voltage' },
    ],
  },
  {
    id: 'cell_temp',
    title: 'Cell temperature, min / max',
    unit: '°C',
    series: [
      { name: 'Min cell', message: S5, signal: 'min_cell_temp' },
      { name: 'Max cell', message: S5, signal: 'max_cell_temp' },
    ],
  },
  {
    id: 'cell_soc',
    title: 'Cell SOC, min / max',
    unit: '%',
    series: [
      { name: 'Min cell', message: S6, signal: 'min_cell_soc', scale: 100 },
      { name: 'Max cell', message: S6, signal: 'max_cell_soc', scale: 100 },
    ],
  },
  {
    id: 'cell_soh',
    title: 'Cell SOH, min / max',
    unit: '%',
    series: [
      { name: 'Min cell', message: S7, signal: 'min_cell_soh', scale: 100 },
      { name: 'Max cell', message: S7, signal: 'max_cell_soh', scale: 100 },
    ],
  },
  { id: 'cycles', title: 'Cycle count', unit: 'cycles', series: [{ name: 'Cycles', message: F1, signal: 'cycle_count' }] },
  {
    id: 'ah',
    title: 'Lifetime Ah',
    unit: 'Ah',
    series: [
      { name: 'Charged', message: S9, signal: 'ah_charged' },
      { name: 'Discharged', message: S9, signal: 'ah_discharged' },
    ],
  },
];

/** Line colours in an order where each next line sits opposite the last on the
    palette (green / violet, then amber / blue), so two racks, or a rack's min and
    max, never share a similar colour. Red comes last: it reads as a fault. */
export const SERIES_COLORS = [
  'var(--color-chart-ok)',
  'var(--color-chart-violet)',
  'var(--color-chart-warn)',
  'var(--color-chart-info)',
  'var(--color-chart-ink)',
  'var(--color-chart-crit)',
];

interface Index {
  /** Stored CAN message times, oldest first. */
  times: string[];
  /** time -> "rack|message" -> frame */
  at: Map<string, Map<string, RackHistoryFrame>>;
}

export function indexFrames(frames: readonly RackHistoryFrame[]): Index {
  const at = new Map<string, Map<string, RackHistoryFrame>>();
  for (const f of frames) {
    if (!Number.isFinite(Date.parse(f.received_at))) continue;
    let row = at.get(f.received_at);
    if (!row) at.set(f.received_at, (row = new Map()));
    row.set(`${f.rack}|${f.message}`, f);
  }
  const times = [...at.keys()].sort((a, b) => Date.parse(a) - Date.parse(b));
  return { times, at };
}

/** CAN rack IDs present in the history, lowest first. */
export function racksIn(frames: readonly RackHistoryFrame[]): number[] {
  return [...new Set(frames.map((f) => f.rack))].filter((r) => Number.isInteger(r)).sort((a, b) => a - b);
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A series' value in one stored message: number, null (nothing sent), or 'hidden' (out of range, excluded). */
function valueAt(
  row: Map<string, RackHistoryFrame>,
  rack: number,
  spec: SeriesSpec,
  includeOutOfRange: boolean,
): number | null | 'hidden' {
  const frame = row.get(`${rack}|${spec.message}`);
  if (!frame) return null;
  if (!frame.valid && !includeOutOfRange) return 'hidden';
  if (spec.derived === 'power') {
    const v = num(frame.signals.pack_voltage);
    const i = num(frame.signals.rack_current);
    return v === null || i === null ? null : Math.round(((v * i) / 1000) * 100) / 100;
  }
  const value = num(frame.signals[spec.signal]);
  if (value === null) return null;
  return spec.scale ? Math.round(value * spec.scale * 1000) / 1000 : value;
}

function build(
  idx: Index,
  spec: ChartSpec,
  lines: { key: string; name: string; rack: number; series: SeriesSpec }[],
  includeOutOfRange: boolean,
  formatTime: (iso: string) => string,
): BuiltChart {
  let hidden = 0;
  const labels: string[] = [];
  const data: (number | null)[][] = lines.map(() => []);
  for (const t of idx.times) {
    const row = idx.at.get(t)!;
    const values = lines.map((l) => valueAt(row, l.rack, l.series, includeOutOfRange));
    hidden += values.filter((v) => v === 'hidden').length;
    if (values.every((v) => v === null || v === 'hidden')) continue;
    labels.push(formatTime(t));
    values.forEach((v, i) => data[i].push(v === 'hidden' ? null : v));
  }
  return {
    id: spec.id,
    title: spec.title,
    unit: spec.unit,
    zeroLine: Boolean(spec.zeroLine),
    labels,
    series: lines.map((l, i) => ({ key: l.key, name: l.name, color: SERIES_COLORS[i % SERIES_COLORS.length], data: data[i] })),
    hiddenOutOfRange: hidden,
  };
}

/** One rack's charts (Racks tab). */
export function rackCharts(
  frames: readonly RackHistoryFrame[],
  rack: number,
  includeOutOfRange: boolean,
  formatTime: (iso: string) => string,
): BuiltChart[] {
  const idx = indexFrames(frames.filter((f) => f.rack === rack));
  return RACK_CHARTS.map((spec) =>
    build(
      idx,
      spec,
      spec.series.map((s, i) => ({ key: `s${i}`, name: s.name, rack, series: s })),
      includeOutOfRange,
      formatTime,
    ),
  );
}

/** The Racks-tab charts with every rack's lines on the same chart (History tab). */
export function historyCharts(
  frames: readonly RackHistoryFrame[],
  includeOutOfRange: boolean,
  formatTime: (iso: string) => string,
): BuiltChart[] {
  const idx = indexFrames(frames);
  const racks = racksIn(frames);
  return RACK_CHARTS.map((spec) =>
    build(
      idx,
      spec,
      racks.flatMap((rack) =>
        spec.series.map((s, i) => ({
          key: `r${rack}s${i}`,
          name: spec.series.length > 1 ? `${rackName(rack)} · ${s.name.toLowerCase()}` : rackName(rack),
          rack,
          series: s,
        })),
      ),
      includeOutOfRange,
      formatTime,
    ),
  );
}
