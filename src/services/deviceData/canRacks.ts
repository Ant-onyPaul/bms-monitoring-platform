import type { AlertItem } from '../../components/AlertCard';
import type { DeviceCurrentData } from '../../types/database.types';
import type { BmsFault, OperatingStateCode } from '../../types/bms.types';

/* =============================================================================
   CAN racks

   Pure mappings from the decoded BMS CAN state the backend keeps in
   device_current_data.raw_data.can (CAN rack ID -> message name -> latest
   frame, see capture/can_signals.py) to the rack and alert views.

   Rack naming: the BMS numbers racks from 0 in the CAN ID. People count from 1,
   so CAN rack 0 is shown as "Rack 1"; the CAN ID stays visible beside it.
   Only frames that passed the backend's range checks are used; a message that
   failed them is listed by name so its absence is explained, never filled in.
   ========================================================================== */

interface CanFrame {
  can_id: string;
  data: string;
  time_utc: string;
  valid: boolean;
  signals: Record<string, number | boolean>;
  invalid: string[];
}

type CanState = Record<string, Record<string, CanFrame>>;

/** The 21 fault bits of Rack Faults 1, in bit order, with what each means. */
export const FAULT_INFO: Record<string, { name: string; detail: string }> = {
  over_voltage: { name: 'Over-voltage', detail: 'A cell or the rack went above its maximum voltage. Charging is stopped.' },
  under_voltage: { name: 'Under-voltage', detail: 'A cell or the rack fell below its minimum voltage. Discharging is stopped.' },
  charge_over_temp: { name: 'Charge over-temperature', detail: 'Too hot to charge safely.' },
  discharge_over_temp: { name: 'Discharge over-temperature', detail: 'Too hot to discharge safely.' },
  charge_under_temp: { name: 'Charge under-temperature', detail: 'Too cold to charge without damaging the cells.' },
  discharge_under_temp: { name: 'Discharge under-temperature', detail: 'Too cold to discharge.' },
  discharge_over_current_slow: { name: 'Discharge over-current (slow)', detail: 'Discharge current above its limit for a sustained time.' },
  discharge_over_current_fast: { name: 'Discharge over-current (fast)', detail: 'A large discharge current spike, such as a short circuit.' },
  charge_over_current_slow: { name: 'Charge over-current (slow)', detail: 'Charge current above its limit for a sustained time.' },
  charge_over_current_fast: { name: 'Charge over-current (fast)', detail: 'A large charge current spike.' },
  positive_contactor_weld: { name: 'Positive contactor welded', detail: 'The positive main contactor is stuck closed and cannot disconnect the rack.' },
  negative_contactor_weld: { name: 'Negative contactor welded', detail: 'The negative main contactor is stuck closed and cannot disconnect the rack.' },
  fuse: { name: 'Fuse', detail: 'The rack fuse is blown or open.' },
  manual_rotary_switch: { name: 'Manual rotary switch', detail: 'The manual isolation switch is off or in the wrong position.' },
  precharge: { name: 'Precharge failure', detail: 'The output did not charge up in time while the contactors were closing.' },
  insulation_negative: { name: 'Insulation fault (negative)', detail: 'Leakage between the negative pole and earth. A safety hazard.' },
  insulation_positive: { name: 'Insulation fault (positive)', detail: 'Leakage between the positive pole and earth. A safety hazard.' },
  bmu_comm_fault: { name: 'BMU communication fault', detail: 'The rack controller lost contact with a battery module unit.' },
  bmu_comm_warning: { name: 'BMU communication warning', detail: 'Battery module unit messages are delayed or partly missing.' },
  csm_comm_fault: { name: 'CSM communication fault', detail: 'The rack controller lost contact with the current sensor module.' },
  csm_comm_warning: { name: 'CSM communication warning', detail: 'Current sensor messages are delayed or partly missing.' },
};

const WARNINGS = new Set(['bmu_comm_warning', 'csm_comm_warning']);

/** Where a min or max sits: the index's high byte is the BMU, the low byte the cell or NTC probe. */
export interface CellLocation {
  bmu: number;
  position: number;
}

export interface Extreme {
  min: number;
  max: number;
  minAt: CellLocation | null;
  maxAt: CellLocation | null;
  /** The message failed the range checks for this measure (shown as sent, flagged). */
  outOfRange: boolean;
}

export interface CanRackFault {
  key: string;
  name: string;
  detail: string;
  severity: 'fault' | 'warning';
}

export interface CanRack {
  /** CAN rack ID (0-based, as in the CAN ID). */
  canId: number;
  /** Display name, counted from 1. */
  name: string;
  /** Newest frame time of this rack, ISO UTC. */
  updatedAt: string | null;
  voltage: number | null;
  current: number | null;
  powerKw: number | null;
  soc: number | null;
  soh: number | null;
  loadVoltage: number | null;
  state: OperatingStateCode | null;
  /** The state code as sent, including codes outside 0-2. */
  stateCode: number | null;
  cycleCount: number | null;
  /** Null when no Rack Faults 1 frame arrived: health unknown, not healthy. */
  faults: CanRackFault[] | null;
  /** False when the Rack Faults 1 frame failed the range checks: its flags are shown
      but not counted in the device's own fault status. */
  faultsValid: boolean;
  /** Signal keys whose latest value is outside the plausible range. Values are
      still shown as sent; these are flagged and raise an alert. */
  outOfRange: string[];
  cellVoltage: Extreme | null;
  temperature: Extreme | null;
  cellSoc: Extreme | null;
  cellSoh: Extreme | null;
  ahCharged: number | null;
  ahDischarged: number | null;
  /** All 21 Rack Faults 1 bits, on or off, in bit order. Null when no usable frame arrived. */
  flags: (CanRackFault & { active: boolean; bit: number })[] | null;
  /** Every CAN message this rack sent, as last received, in the sheet's order. */
  messages: CanRackMessage[];
  /** Messages whose latest frame failed the range checks. */
  rejected: string[];
}

export interface CanRackMessage {
  name: string;
  canId: string;
  /** Raw data bytes, hex. */
  data: string;
  receivedAt: string | null;
  valid: boolean;
  /** Signals that failed the range checks. */
  invalid: string[];
  /** Decoded values, as sent. */
  signals: Record<string, number | boolean>;
}

/** The 7 rack messages of IOT_CAN_Msg.xlsx, in its order. */
export const RACK_MESSAGES = [
  'Rack Status 1',
  'Rack Faults 1',
  'Rack Status 4',
  'Rack Status 5',
  'Rack Status 6',
  'Rack Status 7',
  'Rack Status 9',
];

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const utcIso = (t: string) => `${t.replace(' ', 'T')}Z`;
const location = (v: unknown): CellLocation | null => {
  const n = num(v);
  return n === null ? null : { bmu: n >> 8, position: n & 0xff };
};

export const rackName = (canId: number | string) => `Rack ${Number(canId) + 1}`;

export function formatLocation(at: CellLocation | null, unit: 'Cell' | 'NTC'): string {
  return at ? `BMU ${at.bmu} · ${unit} ${at.position}` : '—';
}

function canState(live: DeviceCurrentData | null): CanState {
  const can = live?.raw_data?.can;
  return can && typeof can === 'object' ? (can as CanState) : {};
}

/* Every value is shown as the BMS sent it. A frame that failed the backend's
   range checks still supplies its values; they are flagged (outOfRange) and
   raise an alert instead of being hidden. */

function extreme(frame: CanFrame | undefined, key: string): Extreme | null {
  if (!frame) return null;
  const s = frame.signals;
  const min = num(s[`min_${key}`]);
  const max = num(s[`max_${key}`]);
  if (min === null || max === null) return null;
  const bad = frame.valid ? [] : frame.invalid ?? [];
  return {
    min,
    max,
    minAt: location(s[`min_${key}_index`]),
    maxAt: location(s[`max_${key}_index`]),
    outOfRange: bad.includes(`min_${key}`) || bad.includes(`max_${key}`),
  };
}

function faultsOf(frame: CanFrame | undefined): CanRackFault[] | null {
  if (!frame) return null;
  return Object.keys(FAULT_INFO)
    .filter((key) => frame.signals[key] === true)
    .map((key) => ({ key, ...FAULT_INFO[key], severity: WARNINGS.has(key) ? 'warning' : 'fault' }));
}

const UNITS: Record<string, string> = {
  pack_voltage: 'V', load_voltage: 'V', rack_current: 'A', soc: '%', soh: '%',
  min_cell_voltage: 'V', max_cell_voltage: 'V', min_cell_temp: '°C', max_cell_temp: '°C',
  ah_charged: 'Ah', ah_discharged: 'Ah',
};

/** "pack voltage 2338.8 V, soc 103 %" for a frame's out-of-range signals. */
export function outOfRangeText(name: string, rack: CanRack): string {
  const frame = rack.messages.find((m) => m.name === name);
  if (!frame) return '';
  return frame.invalid
    .map((k) => `${k.replace(/_/g, ' ')} ${frame.signals[k] ?? '—'}${UNITS[k] ? ` ${UNITS[k]}` : ''}`)
    .join(', ');
}

function flagsOf(frame: CanFrame | undefined): CanRack['flags'] {
  if (!frame) return null;
  return Object.keys(FAULT_INFO).map((key, bit) => ({
    key,
    bit,
    ...FAULT_INFO[key],
    severity: WARNINGS.has(key) ? 'warning' : 'fault',
    active: frame.signals[key] === true,
  }));
}

function messagesOf(m: Record<string, CanFrame | undefined>): CanRackMessage[] {
  const names = [...RACK_MESSAGES, ...Object.keys(m).filter((n) => !RACK_MESSAGES.includes(n))];
  return names
    .filter((name) => m[name])
    .map((name) => {
      const f = m[name]!;
      return {
        name,
        canId: f.can_id,
        data: f.data,
        receivedAt: f.time_utc ? utcIso(f.time_utc) : null,
        valid: Boolean(f.valid),
        invalid: Array.isArray(f.invalid) ? [...new Set(f.invalid)] : [],
        signals: f.signals ?? {},
      };
    });
}

/** Every rack the BMS has sent, lowest CAN ID first. */
export function canRacksFrom(live: DeviceCurrentData | null): CanRack[] {
  const can = canState(live);
  return Object.keys(can)
    .filter((id) => /^\d+$/.test(id))
    .sort((a, b) => Number(a) - Number(b))
    .map((id) => {
      const m = can[id] ?? {};
      const s1 = m['Rack Status 1']?.signals ?? {};
      const f1 = m['Rack Faults 1'];
      const s9 = m['Rack Status 9']?.signals ?? {};
      const voltage = num(s1.pack_voltage);
      const current = num(s1.rack_current);
      const state = num(f1?.signals.state);
      const times = Object.values(m).map((f) => f?.time_utc).filter(Boolean).sort();
      const outOfRange = [
        ...new Set(Object.values(m).flatMap((f) => (f && !f.valid && Array.isArray(f.invalid) ? f.invalid : []))),
      ];
      return {
        canId: Number(id),
        name: rackName(id),
        updatedAt: times.length ? utcIso(times[times.length - 1]) : null,
        voltage,
        current,
        powerKw: voltage !== null && current !== null ? (voltage * current) / 1000 : null,
        soc: num(s1.soc),
        soh: num(s1.soh),
        loadVoltage: num(s1.load_voltage),
        state: state === 0 || state === 1 || state === 2 ? state : null,
        stateCode: state,
        cycleCount: num(f1?.signals.cycle_count),
        faults: faultsOf(f1),
        faultsValid: Boolean(f1?.valid),
        outOfRange,
        cellVoltage: extreme(m['Rack Status 4'], 'cell_voltage'),
        temperature: extreme(m['Rack Status 5'], 'cell_temp'),
        cellSoc: extreme(m['Rack Status 6'], 'cell_soc'),
        cellSoh: extreme(m['Rack Status 7'], 'cell_soh'),
        ahCharged: num(s9.ah_charged),
        ahDischarged: num(s9.ah_discharged),
        flags: flagsOf(f1),
        messages: messagesOf(m),
        rejected: Object.entries(m)
          .filter(([, f]) => f && !f.valid)
          .map(([name]) => name),
      };
    });
}

/** Active BMS faults on every rack as alert-log entries, faults before warnings. */
export function canAlertsFrom(
  live: DeviceCurrentData | null,
  formatTime: (iso: string) => string,
  /** Link to the rack's view, from its CAN rack ID; omitted when not given. */
  rackHref?: (canId: number) => string,
): AlertItem[] {
  const alerts: AlertItem[] = [];
  for (const rack of canRacksFrom(live)) {
    const link = rackHref ? { href: rackHref(rack.canId), hrefLabel: `Open ${rack.name}` } : {};
    for (const f of rack.faults ?? []) {
      alerts.push({
        type: f.severity,
        message: f.name,
        time: rack.updatedAt ? formatTime(rack.updatedAt) : '—',
        source: `${rack.name} (CAN rack ID ${rack.canId})`,
        code: f.key,
        ...link,
        detail: rack.faultsValid
          ? `${f.detail} Active in the rack's latest Rack Faults 1 CAN message.`
          : `${f.detail} Set in a Rack Faults 1 message that also carried out-of-range values, so it is not counted in the device status.`,
      });
    }
    // Out-of-range data is shown as sent and raised here, one alert per message.
    for (const m of rack.messages.filter((x) => !x.valid)) {
      alerts.push({
        type: 'warning',
        message: `Out-of-range data in ${m.name}`,
        time: m.receivedAt ? formatTime(m.receivedAt) : '—',
        source: `${rack.name} (CAN rack ID ${rack.canId})`,
        code: m.canId,
        ...link,
        detail: `${outOfRangeText(m.name, rack)}. Outside the plausible range for this signal; shown as received, not used in the device totals.`,
      });
    }
  }
  const rank = { fault: 0, warning: 1, info: 2 } as Record<string, number>;
  return alerts.sort((a, b) => rank[a.type] - rank[b.type]);
}

/** The overview's single fault: the first active one across racks, naming how many more there are.
    undefined when no rack sent a usable Rack Faults 1 frame (health not reported). */
export function systemFaultFrom(live: DeviceCurrentData | null): BmsFault | null | undefined {
  // Only in-range Rack Faults 1 frames count toward the device's own fault status.
  const racks = canRacksFrom(live).filter((r) => r.faults !== null && r.faultsValid);
  if (!racks.length) return undefined;
  const active = racks.flatMap((r) => (r.faults ?? []).map((f) => ({ rack: r, f })));
  if (!active.length) return null;
  const first = active.find((a) => a.f.severity === 'fault') ?? active[0];
  const others = active.length - 1;
  return {
    code: first.f.key,
    name: others ? `${first.f.name} and ${others} more` : first.f.name,
    source: first.rack.name,
    severity: active.some((a) => a.f.severity === 'fault') ? 'fault' : 'warning',
    raisedAt: first.rack.updatedAt ?? '',
    detail: first.f.detail,
  };
}
