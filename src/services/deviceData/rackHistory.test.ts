import test from 'node:test';
import assert from 'node:assert/strict';
import type { RackHistoryFrame } from '../../types/database.types';
import { historyCharts, racksIn, rackCharts } from './rackHistory.ts';

const frame = (
  at: string,
  rack: number,
  message: string,
  signals: Record<string, number | boolean>,
  valid = true,
): RackHistoryFrame => ({ received_at: at, time_utc: null, rack, message, can_id: '0x0', valid, signals });

const T1 = '2026-12-09T09:20:56Z';
const T2 = '2026-12-09T09:21:13Z';
const T3 = '2026-12-09T09:21:43Z';
const fmt = (iso: string) => iso.slice(11, 19);

const FRAMES: RackHistoryFrame[] = [
  frame(T1, 0, 'Rack Status 1', { pack_voltage: 1489, rack_current: 28, soc: 100, soh: 100, load_voltage: 1492 }),
  frame(T1, 0, 'Rack Status 5', { min_cell_temp: 27.8, max_cell_temp: 30 }),
  frame(T2, 0, 'Rack Status 1', { pack_voltage: 1490, rack_current: -10, soc: 99, soh: 100, load_voltage: 1492 }),
  // Rack 1 (shown as Rack 2): a test pattern at T2, a real frame at T3.
  frame(T2, 1, 'Rack Status 1', { pack_voltage: 2338.8, rack_current: -150.18, soc: 103, soh: 120, load_voltage: 3519.2 }, false),
  frame(T3, 1, 'Rack Status 1', { pack_voltage: 1480, rack_current: 5, soc: 95, soh: 98, load_voltage: 1481 }),
];

test('racks are listed by CAN rack ID', () => {
  assert.deepEqual(racksIn(FRAMES), [0, 1]);
});

test("one rack's charts follow its own messages, oldest first, with power derived", () => {
  const charts = rackCharts(FRAMES, 0, false, fmt);
  const soc = charts.find((c) => c.id === 'soc')!;
  assert.deepEqual(soc.labels, ['09:20:56', '09:21:13']);
  assert.deepEqual(soc.series[0].data, [100, 99]);
  const power = charts.find((c) => c.id === 'power')!;
  assert.deepEqual(power.series[0].data, [41.69, -14.9]);
  const temp = charts.find((c) => c.id === 'cell_temp')!;
  assert.deepEqual(temp.series.map((s) => s.data), [[27.8], [30]]);
  assert.equal(charts.find((c) => c.id === 'cell_soc')!.labels.length, 0, 'not sent: no points');
});

test('out-of-range frames are left out and counted unless asked for', () => {
  const hidden = rackCharts(FRAMES, 1, false, fmt).find((c) => c.id === 'soc')!;
  assert.deepEqual(hidden.series[0].data, [95]);
  assert.equal(hidden.hiddenOutOfRange, 1);
  const shown = rackCharts(FRAMES, 1, true, fmt).find((c) => c.id === 'soc')!;
  assert.deepEqual(shown.series[0].data, [103, 95]);
});

test('history puts every rack on one chart per measure, with gaps where a rack sent nothing', () => {
  const charts = historyCharts(FRAMES, false, fmt);
  assert.equal(charts.length, 11, 'one chart per measure, same as a rack view');
  assert.equal(new Set(charts.map((c) => c.title)).size, charts.length, 'no measure twice');
  const soc = charts.find((c) => c.id === 'soc')!;
  assert.deepEqual(soc.series.map((s) => s.name), ['Rack 1', 'Rack 2']);
  assert.deepEqual(soc.labels, ['09:20:56', '09:21:13', '09:21:43']);
  assert.deepEqual(soc.series[0].data, [100, 99, null]);
  assert.deepEqual(soc.series[1].data, [null, null, 95]);
  const temp = charts.find((c) => c.id === 'cell_temp')!;
  assert.deepEqual(temp.series.map((s) => s.name), ['Rack 1 · min cell', 'Rack 1 · max cell', 'Rack 2 · min cell', 'Rack 2 · max cell']);
});
