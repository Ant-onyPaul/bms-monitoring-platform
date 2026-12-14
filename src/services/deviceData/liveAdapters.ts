import type { DeviceCurrentData, TelemetryPoint } from '../../types/database.types';
import type { SeriesPoint } from '../../types/bms.types';
import type { DataSourceRow, HistoryData, OverviewData, SectionId } from './types.ts';
import { rackName, systemFaultFrom } from './canRacks.ts';

/* =============================================================================
   Live adapters

   Pure mappings from the REST API's responses to the workspace shapes. They
   never fill a gap: a reading the device did not send stays null, a section the
   API does not serve is reported as unavailable. Network calls live in
   apiSource.ts; keeping these pure lets them be unit-tested without a backend.
   ========================================================================== */

/** A device is online if it reported within this window. The LTE module reports
    every ~12-13 minutes, so the window spans one missed report. Matches the
    backend's ONLINE_WINDOW. */
export const ONLINE_WINDOW_MS = 20 * 60 * 1000;

/** A device that has not reported for this long is shown as not streaming. */
export const STALE_MS = ONLINE_WINDOW_MS;

/** How often the page polls telemetry/latest (see useDeviceRealtime). */
export const LIVE_SAMPLE_LABEL = 'polled every 3 s';

/** telemetry/latest and /history report power in watts; the views show kW. */
export function toKw(watts: number | null | undefined): number | null {
  const value = finite(watts);
  return value === null ? null : value / 1000;
}

function finite(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function isStreaming(live: DeviceCurrentData | null, now: number): boolean {
  if (!live) return false;
  const at = Date.parse(live.received_at);
  return Number.isFinite(at) && now - at < STALE_MS;
}

/** Oldest first, dropping rows without a parseable timestamp. */
export function sortHistory(rows: readonly TelemetryPoint[]): TelemetryPoint[] {
  return rows
    .filter((r) => Number.isFinite(Date.parse(r.received_at)))
    .slice()
    .sort((a, b) => Date.parse(a.received_at) - Date.parse(b.received_at));
}

type Reading = Exclude<keyof TelemetryPoint, 'received_at'>;

/** One reading as a chart series. Rows where the device sent no value are skipped, not zeroed. */
export function seriesFrom(
  rows: readonly TelemetryPoint[],
  key: Reading,
  formatTime: (iso: string) => string,
  transform: (value: number) => number = (v) => v,
): SeriesPoint[] {
  const points: SeriesPoint[] = [];
  for (const row of rows) {
    const value = finite(row[key]);
    if (value === null) continue;
    points.push({ t: Date.parse(row.received_at), label: formatTime(row.received_at), value: transform(value) });
  }
  return points;
}

/** Cell temperature spread from the decoded CAN state (raw_data.can: rack →
    message → latest frame). Uses every rack's latest Rack Status 5 that passed
    the backend's range checks; out-of-range frames are ignored. The BMS sends
    only min and max, so there is no mean. */
export function cellTemperaturesFrom(live: DeviceCurrentData | null): OverviewData['cellTemperatures'] {
  const racks: Record<string, Record<string, { valid?: boolean; signals?: Record<string, unknown> }>> =
    live?.raw_data?.can ?? {};
  let result: { min: number; max: number; hottestRack: string } | null = null;
  for (const rack of Object.keys(racks).sort((a, b) => Number(a) - Number(b))) {
    const frame = racks[rack]?.['Rack Status 5'];
    if (!frame?.valid) continue;
    const min = finite(frame.signals?.min_cell_temp as number);
    const max = finite(frame.signals?.max_cell_temp as number);
    if (min === null || max === null) continue;
    if (!result) result = { min, max, hottestRack: rack };
    else {
      result.min = Math.min(result.min, min);
      if (max > result.max) result = { ...result, max, hottestRack: rack };
    }
  }
  if (!result) return null;
  return { min: result.min, max: result.max, avg: null, hottestSource: rackName(result.hottestRack) };
}

const TRAILING = 8;
const tail = (series: SeriesPoint[]) => series.slice(-TRAILING).map((p) => p.value);

export interface LiveOverviewInput {
  live: DeviceCurrentData | null;
  history: readonly TelemetryPoint[];
  now: number;
  formatAge: (iso: string | null) => string;
  formatTime: (iso: string) => string;
}

export function buildLiveOverview({ live, history, now, formatAge, formatTime }: LiveOverviewInput): OverviewData {
  const rows = sortHistory(history);
  const soc = seriesFrom(rows, 'soc', formatTime);
  const temperature = seriesFrom(rows, 'temperature', formatTime);
  const voltage = seriesFrom(rows, 'voltage', formatTime);
  const current = seriesFrom(rows, 'current', formatTime);
  const powerKw = seriesFrom(rows, 'power', formatTime, (w) => w / 1000);
  // Device-level figures are combined from every reporting rack by the backend
  // (capture/can_signals.py system_readings): mean voltage/SOC/SOH, summed
  // current and power, hottest rack's temperature, any rack's fault.
  const raw = live?.raw_data ?? {};
  const bmsState = raw.bms_state;
  const reporting: string[] = Array.isArray(raw.racks_reporting) ? raw.racks_reporting : [];

  return {
    provenance: 'live',
    readings: {
      voltage: finite(live?.voltage),
      current: finite(live?.current),
      powerKw: toKw(live?.power),
      soc: finite(live?.soc),
      soh: finite(live?.soh),
      energyKwh: null,
      ratedKwh: null,
      cycleCount: finite(raw.bms_cycle_count),
      packTemperature: finite(live?.temperature),
    },
    state: bmsState === 0 || bmsState === 1 || bmsState === 2 ? bmsState : null,
    fault: systemFaultFrom(live),
    facts: [
      { label: 'Last message', value: formatAge(live?.received_at ?? null) },
      ...(reporting.length
        ? [{ label: 'Racks reporting', value: reporting.map(rackName).join(', ') }]
        : []),
      ...(reporting.length > 1 && bmsState === null ? [{ label: 'Rack states', value: 'Mixed' }] : []),
      { label: 'Stored samples', value: String(rows.length) },
    ],
    sampleInterval: LIVE_SAMPLE_LABEL,
    streaming: isStreaming(live, now),
    cellTemperatures: cellTemperaturesFrom(live),
    energyToday: null,
    protection: null,
    trends: {
      soc,
      temperature,
      temperatureKind: 'max-cell',
      voltage: tail(voltage),
      current: tail(current),
      powerKw: tail(powerKw),
    },
    dailyEnergy: null,
    events: null,
    system: {
      systemVoltage: finite(live?.voltage),
      configuration: null,
      ratedKwh: null,
      siting: null,
      dataSources: LIVE_DATA_SOURCES,
    },
  };
}

export function buildLiveHistory(
  history: readonly TelemetryPoint[],
  formatTime: (iso: string) => string,
): HistoryData {
  const rows = sortHistory(history);
  return {
    provenance: 'live',
    socSamples: rows
      .filter((r) => finite(r.soc) !== null)
      .map((r) => ({ timestamp: r.received_at, value: r.soc as number })),
    system: {
      current: seriesFrom(rows, 'current', formatTime),
      voltage: seriesFrom(rows, 'voltage', formatTime),
      powerKw: seriesFrom(rows, 'power', formatTime, (w) => w / 1000),
    },
    racks: null,
    currentCaption:
      'Battery current as reported in each telemetry message. The charge/discharge sign follows the BMS firmware.',
  };
}

/* -----------------------------------------------------------------------------
   What the API serves today
   -------------------------------------------------------------------------- */

/** Sections with any live data. The rest render an empty state until the API adds them. */
export const LIVE_SECTIONS: Record<SectionId, boolean> = {
  overview: true,
  history: true,
  racks: true,
  modules: false,
  cells: false,
  alerts: true,
};

/** What each unavailable section needs from the backend. Endpoint names are proposals. */
export const BACKEND_REQUIREMENTS: Record<'racks' | 'modules' | 'cells' | 'alerts', { endpoint: string; fields: string }> = {
  racks: {
    endpoint: 'GET /api/devices/:id/racks',
    fields:
      'Per rack: voltage, current, power, SOC, SOH, cycle count, daily charged/discharged energy, output voltage, BMS state code, contactor position, active fault, and min/max cell voltage, SOC, SOH and temperature with their module and cell positions.',
  },
  modules: {
    endpoint: 'GET /api/devices/:id/racks (modules[] per rack)',
    fields: 'Per module: position and name, so the module navigator can list them and open their cells.',
  },
  cells: {
    endpoint: 'GET /api/devices/:id/racks/:rack/modules/:module/cells',
    fields: 'Per cell: voltage (mV) and balancing state. Per module: NTC probe temperatures.',
  },
  alerts: {
    endpoint: 'GET /api/devices/:id/alerts',
    fields: 'Per event: type (fault, warning, info), name, code, source, raised-at time and detail.',
  },
};

export const LIVE_DATA_SOURCES: DataSourceRow[] = [
  {
    label: 'Voltage, current, power',
    status: 'live',
    source: 'telemetry/latest',
    note: 'All reporting racks: mean voltage, summed current and power.',
  },
  { label: 'State of charge, state of health', status: 'live', source: 'telemetry/latest', note: 'Mean of the reporting racks.' },
  { label: 'Max cell temperature', status: 'live', source: 'telemetry/latest', note: 'Hottest rack.' },
  { label: 'Trends and stored intervals', status: 'live', source: 'GET /api/devices/:id/telemetry/history' },
  { label: 'Name, IMEI, customer, location text', status: 'live', source: 'GET /api/devices/:id' },
  { label: 'Battery energy, rated capacity', status: 'unavailable', source: 'telemetry/latest: energy_kwh, rated_kwh' },
  { label: 'Cycle count', status: 'live', source: 'raw_data.bms_cycle_count (highest rack)' },
  { label: 'Operating state', status: 'live', source: 'raw_data.bms_state (Rack Faults 1)' },
  { label: 'BMS faults, per rack', status: 'live', source: 'raw_data.can, Rack Faults 1' },
  { label: 'Cell temperature spread (min / max)', status: 'live', source: 'telemetry/latest: raw_data.can, Rack Status 5' },
  { label: 'Daily charged / discharged energy', status: 'unavailable', source: 'GET /api/devices/:id/energy/daily' },
  { label: 'Protection and contactor state', status: 'unavailable', source: BACKEND_REQUIREMENTS.racks.endpoint },
  { label: 'Racks: readings, state, faults, cell extremes', status: 'live', source: 'raw_data.can (all 7 CAN messages)' },
  { label: 'Modules, individual cells', status: 'unavailable', source: 'Not in the BMS CAN messages' },
  { label: 'Alerts: active BMS faults', status: 'live', source: 'raw_data.can, Rack Faults 1' },
  { label: 'Alert history (raised / cleared times)', status: 'unavailable', source: BACKEND_REQUIREMENTS.alerts.endpoint },
  {
    label: 'Coordinates and geofence',
    status: 'unavailable',
    source: 'devices.latitude, devices.longitude, geofence',
  },
];
