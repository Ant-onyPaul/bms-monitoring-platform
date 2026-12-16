import { useEffect, useState } from 'react';
import type { Device, RackHistoryFrame, TelemetryPoint } from '../../types/database.types';
import { useDeviceRealtime } from '../../hooks/useDeviceRealtime';
import { getDevice, getRackHistory, getTelemetryHistory } from './apiSource';

const HISTORY_REFRESH_MS = 5000;
/** Rack history is heavier (every frame of every rack), and BMS messages arrive ~30 s apart. */
const RACK_HISTORY_REFRESH_MS = 15000;

/** Device record, latest telemetry (polled by useDeviceRealtime), recent history and per-rack CAN history. */
export function useDeviceWorkspace(id: string) {
  const [device, setDevice] = useState<Device | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [rackHistory, setRackHistory] = useState<RackHistoryFrame[]>([]);
  const { data: live } = useDeviceRealtime(id);

  useEffect(() => {
    getDevice(id)
      .then(setDevice)
      .catch((e) => setDeviceError(e instanceof Error ? e.message : 'Could not load device'));
  }, [id]);

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      getTelemetryHistory(id)
        // Only a real list replaces what is shown; a failed refresh keeps the last good data.
        .then((rows) => { if (alive && Array.isArray(rows)) setHistory(rows); })
        .catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, HISTORY_REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [id]);

  useEffect(() => {
    let alive = true;
    // One download at a time: on a slow link a refresh must not start while the last is still arriving.
    let pending = false;
    const refresh = () => {
      if (pending) return;
      pending = true;
      getRackHistory(id)
        .then((rows) => { if (alive && Array.isArray(rows)) setRackHistory(rows); })
        .catch(() => {})
        .finally(() => { pending = false; });
    };
    refresh();
    const timer = window.setInterval(refresh, RACK_HISTORY_REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [id]);

  return { device, deviceError, live, history, rackHistory };
}
