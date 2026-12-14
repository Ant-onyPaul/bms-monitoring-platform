import test from 'node:test';
import assert from 'node:assert/strict';
import type { DeviceCurrentData } from '../../types/database.types';
import { canAlertsFrom, canRacksFrom, rackName, systemFaultFrom } from './canRacks.ts';

const frame = (signals: Record<string, number | boolean>, valid = true, time = '2026-12-09 09:25:12') => ({
  can_id: '0x00000000',
  data: '',
  time_utc: time,
  valid,
  signals,
  invalid: valid ? [] : ['soc'],
});

const noFaults = { over_voltage: false, under_voltage: false, state: 1, cycle_count: 120 };

const live = (can: unknown): DeviceCurrentData =>
  ({ id: 'r', device_id: 'd', received_at: '2026-12-09T09:25:12Z', raw_data: { can } }) as unknown as DeviceCurrentData;

// Rack 0 as the live server last stored it (9 Dec): healthy status, UV + COT + positive weld.
const CAN = {
  '0': {
    'Rack Status 1': frame({ pack_voltage: 1489, rack_current: 28, soc: 100, soh: 100, load_voltage: 1492 }),
    'Rack Faults 1': frame({ ...noFaults, under_voltage: true, charge_over_temp: true, positive_contactor_weld: true, state: 0, cycle_count: 678 }),
    'Rack Status 4': frame({ min_cell_voltage: 2.567, max_cell_voltage: 3.45, min_cell_voltage_index: 0x0200, max_cell_voltage_index: 0x0400 }),
    'Rack Status 5': frame({ min_cell_temp: 27.8, max_cell_temp: 30, min_cell_temp_index: 0x0800, max_cell_temp_index: 0x0100 }),
    'Rack Status 9': frame({ ah_discharged: 4567, ah_charged: 2340 }),
  },
  '1': {
    'Rack Status 1': frame({ soc: 128 }, false),
    'Rack Faults 1': frame(noFaults),
  },
};

test('racks are listed from 1 with their CAN ID kept', () => {
  const racks = canRacksFrom(live(CAN));
  assert.deepEqual(racks.map((r) => [r.name, r.canId]), [['Rack 1', 0], ['Rack 2', 1]]);
  assert.equal(rackName('0'), 'Rack 1');
});

test('a rack carries its readings, state, extremes with locations, and lifetime Ah', () => {
  const [r0] = canRacksFrom(live(CAN));
  assert.equal(r0.voltage, 1489);
  assert.equal(r0.powerKw, (1489 * 28) / 1000);
  assert.equal(r0.state, 0);
  assert.equal(r0.cycleCount, 678);
  assert.deepEqual(r0.cellVoltage, { min: 2.567, max: 3.45, minAt: { bmu: 2, position: 0 }, maxAt: { bmu: 4, position: 0 }, outOfRange: false });
  assert.deepEqual(r0.temperature?.minAt, { bmu: 8, position: 0 });
  assert.equal(r0.cellSoc, null); // not sent
  assert.deepEqual([r0.ahCharged, r0.ahDischarged], [2340, 4567]);
  assert.deepEqual(r0.faults?.map((f) => f.key), ['under_voltage', 'charge_over_temp', 'positive_contactor_weld']);
});

test('a rack lists all 21 protection flags, on or off, and every message it sent', () => {
  const [r0, r1] = canRacksFrom(live(CAN));
  assert.equal(r0.flags?.length, 21);
  assert.deepEqual(r0.flags?.filter((f) => f.active).map((f) => [f.bit, f.key]), [
    [1, 'under_voltage'],
    [2, 'charge_over_temp'],
    [10, 'positive_contactor_weld'],
  ]);
  assert.deepEqual(r0.messages.map((m) => m.name), ['Rack Status 1', 'Rack Faults 1', 'Rack Status 4', 'Rack Status 5', 'Rack Status 9']);
  assert.equal(r0.messages[0].receivedAt, '2026-12-09T09:25:12Z');
  assert.deepEqual(r1.messages.map((m) => [m.name, m.valid, m.invalid]), [['Rack Status 1', false, ['soc']], ['Rack Faults 1', true, []]]);
  assert.equal(canRacksFrom(live({ '2': { 'Rack Status 1': frame({ soc: 50 }) } }))[0].flags, null);
});

test('an out-of-range message is shown as sent and flagged, not hidden', () => {
  const r1 = canRacksFrom(live(CAN))[1];
  assert.equal(r1.soc, 128);
  assert.deepEqual(r1.outOfRange, ['soc']);
  assert.deepEqual(r1.rejected, ['Rack Status 1']);
  assert.deepEqual(r1.faults, []);
  assert.equal(r1.faultsValid, true);
});

test('flags from an out-of-range Rack Faults 1 are shown but do not count toward the device fault', () => {
  const can = { '0': { 'Rack Faults 1': { ...frame({ ...noFaults, fuse: true, state: 6 }, false), invalid: ['state'] } } };
  const [r] = canRacksFrom(live(can));
  assert.deepEqual(r.faults?.map((f) => f.key), ['fuse']);
  assert.equal(r.faultsValid, false);
  assert.equal(r.state, null);
  assert.equal(r.stateCode, 6);
  assert.equal(systemFaultFrom(live(can)), undefined);
});

test('alerts list every active fault per rack, faults before info', () => {
  const alerts = canAlertsFrom(live(CAN), (iso) => `t:${iso}`);
  assert.deepEqual(alerts.map((a) => [a.type, a.message]), [
    ['fault', 'Under-voltage'],
    ['fault', 'Charge over-temperature'],
    ['fault', 'Positive contactor welded'],
    ['warning', 'Out-of-range data in Rack Status 1'],
  ]);
  assert.equal(alerts[3].source, 'Rack 2 (CAN rack ID 1)');
  assert.match(alerts[3].detail ?? '', /^soc 128 %/);
  assert.equal(alerts[0].source, 'Rack 1 (CAN rack ID 0)');
  assert.equal(alerts[0].time, 't:2026-12-09T09:25:12Z');
});

test('the overview fault names the first fault and how many more', () => {
  const f = systemFaultFrom(live(CAN));
  assert.equal(f?.name, 'Under-voltage and 2 more');
  assert.equal(f?.source, 'Rack 1');
  assert.equal(f?.severity, 'fault');
});

test('healthy when every reporting rack is clear; unknown when no fault frame arrived', () => {
  assert.equal(systemFaultFrom(live({ '0': { 'Rack Faults 1': frame(noFaults) } })), null);
  assert.equal(systemFaultFrom(live({ '0': { 'Rack Faults 1': frame(noFaults, false) } })), undefined);
  assert.equal(systemFaultFrom(live(null)), undefined);
  assert.deepEqual(canRacksFrom(null), []);
});
