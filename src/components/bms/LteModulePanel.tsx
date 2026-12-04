import { Panel, PanelHeader } from '../ui/Panel';
import { Readout } from '../ui/Metric';
import { Badge } from '../ui/Badge';
import { relativeTime } from '../tableCells';
import { IconComms, IconPower, IconLocation, IconDevice } from '../icons';

/* -----------------------------------------------------------------------------
   LteModulePanel

   The telematics unit's own status, decoded from its "$...*" telemetry and
   device-info packets (stored under telemetry/latest → raw_data.lte and
   raw_data.device_info). This is the module, not the battery: supply voltage
   is what feeds the module, not pack voltage.
   -------------------------------------------------------------------------- */

export interface LteStatus {
  time_utc: string;
  frame: number;
  operator: string | number;
  signal: number;
  gps_fix: number;
  satellites: number;
  lat: number;
  lon: number;
  power: number;
  ignition: number;
  movement: number;
  tamper: number;
  supply_v: number;
  internal_batt_v: number;
}

export interface LteDeviceInfo {
  iccid: string;
  vid: string;
  cell_fw_name: string;
  cell_fw_version: string;
  mcu_app_version: string;
  hw_info: string;
}

const onOff = (v: number, on: string, off: string) => (v ? on : off);

export function LteModulePanel({
  lte,
  info,
  canFrames,
  canReceivedAt = null,
}: {
  lte: LteStatus | null;
  info: LteDeviceInfo | null;
  canFrames: number;
  /** When the last CAN message arrived, so the badge does not look current after CAN stops. */
  canReceivedAt?: string | null;
}) {
  if (!lte && !info) return null;
  const reportedAt = lte ? `${lte.time_utc.replace(' ', 'T')}Z` : null;

  return (
    <Panel className="mb-5">
      <PanelHeader
        title="LTE module"
        icon={IconComms}
        meta={lte ? `frame ${lte.frame} · ${relativeTime(reportedAt)}` : undefined}
        actions={
          canFrames > 0 ? (
            <Badge tone="info" size="xs">
              CAN: {canFrames} frames{canReceivedAt ? ` · ${relativeTime(canReceivedAt)}` : ''}
            </Badge>
          ) : (
            <Badge tone="warn" size="xs">No CAN data yet</Badge>
          )
        }
        divided
      />

      {lte && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-x-6 gap-y-5">
          <Readout
            label="External power"
            icon={IconPower}
            value={onOff(lte.power, 'Connected', 'Disconnected')}
            tone={lte.power ? 'ok' : 'crit'}
            size="sm"
          />
          <Readout label="Supply" value={lte.supply_v.toFixed(1)} unit="V" size="sm" />
          <Readout
            label="Backup battery"
            value={lte.internal_batt_v.toFixed(1)}
            unit="V"
            tone={lte.internal_batt_v < 3.5 ? 'warn' : 'default'}
            size="sm"
          />
          <Readout
            label="Signal"
            value={`${lte.signal}/31`}
            hint={String(lte.operator)}
            tone={lte.signal === 0 ? 'crit' : lte.signal < 10 ? 'warn' : 'default'}
            size="sm"
          />
          <Readout
            label="GPS"
            icon={IconLocation}
            value={lte.gps_fix && lte.satellites ? `${lte.satellites} sats` : 'No fix'}
            hint={`${lte.lat.toFixed(5)}, ${lte.lon.toFixed(5)}${lte.gps_fix && lte.satellites ? '' : ' (last known)'}`}
            tone={lte.gps_fix && lte.satellites ? 'ok' : 'warn'}
            size="sm"
          />
          <Readout
            label="Ignition · motion · tamper"
            value={`${onOff(lte.ignition, 'On', 'Off')} · ${onOff(lte.movement, 'Moving', 'Still')} · ${onOff(lte.tamper, 'Alert', 'OK')}`}
            tone={lte.tamper ? 'crit' : 'default'}
            size="sm"
          />
        </div>
      )}

      {info && (
        <dl className="flex flex-wrap gap-x-6 gap-y-2 mt-5 pt-4 border-t border-line">
          <InfoItem label="SIM ICCID" value={info.iccid} />
          <InfoItem label="Firmware" value={`${info.cell_fw_name} ${info.cell_fw_version.replace(/\s+/g, '')}`} />
          <InfoItem label="Hardware" value={info.hw_info} />
          <InfoItem label="Vendor" value={info.vid} />
        </dl>
      )}
    </Panel>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <IconDevice size={12} className="text-ink-4 shrink-0" />
      <dt className="label-technical">{label}</dt>
      <dd className="data-technical text-[12.5px] text-ink-2 truncate">{value || '—'}</dd>
    </div>
  );
}
