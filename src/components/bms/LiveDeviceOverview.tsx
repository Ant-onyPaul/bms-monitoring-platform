import { Panel, PanelHeader } from '../ui/Panel';
import { Badge } from '../ui/Badge';
import { relativeTime } from '../tableCells';
import { OperatingStateBadge } from './OperatingState';
import { IconDevice, IconRack, IconChevronRight } from '../icons';
import type { Device } from '../../types/database.types';
import type { CanRack } from '../../services/deviceData/canRacks';

/* -----------------------------------------------------------------------------
   LiveDeviceOverview — the Overview tab for live devices.

   The BMS sends no system-level values: SOC, SOH, voltage, current and
   temperature all arrive per rack. So the overview holds what belongs to the
   device itself (its record and the LTE module, rendered above this by the
   page) and each rack's SOC and SOH, with a way into that rack. Everything
   else about a rack lives on the Racks and History tabs.
   -------------------------------------------------------------------------- */

const fmt = (v: number | null, dp = 1) => (v === null ? '—' : v.toFixed(dp));

export function LiveDeviceOverview({
  device,
  racks,
  lastSeen,
  streaming,
  onOpenRack,
}: {
  device: Device;
  racks: CanRack[];
  lastSeen: string | null;
  streaming: boolean;
  onOpenRack: (canId: number) => void;
}) {
  const details: [string, string][] = [
    ['Name', device.name],
    ['IMEI', device.imei ?? device.device_identifier ?? '—'],
    ['Customer', device.customer_name ?? '—'],
    ['Type', device.device_type ?? '—'],
    ['Location', device.location ?? '—'],
    ['Account status', device.status],
    ['Registered', new Date(device.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })],
    ['Last message', lastSeen ? relativeTime(lastSeen) : 'Never'],
    ['Telemetry', streaming ? 'Streaming' : lastSeen ? 'Not reporting' : 'Waiting for first message'],
  ];

  return (
    <div className="flex flex-col gap-5">
      <Panel>
        <PanelHeader title="Device details" icon={IconDevice} divided />
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="label-technical mb-1">{label}</dt>
              <dd className="data-technical text-[13px] text-ink truncate">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel flush className="overflow-hidden">
        <div className="px-5 pt-4">
          <PanelHeader
            title="Racks · state of charge and health"
            icon={IconRack}
            meta={racks.length ? `${racks.length} rack${racks.length === 1 ? '' : 's'} reported` : 'no BMS data yet'}
            divided
          />
        </div>
        {racks.length === 0 ? (
          <p className="px-5 pb-5 text-[12.5px] text-ink-3">No BMS CAN message has arrived from this device yet.</p>
        ) : (
          <div className="overflow-x-auto scrollbar-fine">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  {['Rack', 'SOC', 'SOH', 'State', 'Health', 'Updated', ''].map((h) => (
                    <th key={h} scope="col" className="text-left px-5 py-2">
                      <span className="label-technical">{h}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {racks.map((r) => {
                  const socBad = r.outOfRange.includes('soc');
                  const sohBad = r.outOfRange.includes('soh');
                  const faultCount = r.faults?.length ?? 0;
                  return (
                    <tr
                      key={r.canId}
                      onClick={() => onOpenRack(r.canId)}
                      className="border-b border-line last:border-b-0 cursor-pointer hover:bg-surface-2 transition-colors"
                    >
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className="font-semibold text-ink">{r.name}</span>
                        <span className="block data-technical text-[11px] text-ink-4">CAN rack ID {r.canId}</span>
                      </td>
                      <td className={`px-5 py-3 data-technical text-[15px] font-medium ${socBad ? 'text-warn-ink' : 'text-ink'}`}>
                        {fmt(r.soc)}
                        <span className="text-[11px] text-ink-4 ml-0.5">%</span>
                        {socBad && <span className="block text-[10.5px]">out of range</span>}
                      </td>
                      <td className={`px-5 py-3 data-technical text-[15px] font-medium ${sohBad ? 'text-warn-ink' : 'text-ink'}`}>
                        {fmt(r.soh)}
                        <span className="text-[11px] text-ink-4 ml-0.5">%</span>
                        {sohBad && <span className="block text-[10.5px]">out of range</span>}
                      </td>
                      <td className="px-5 py-3">
                        {r.state !== null ? (
                          <OperatingStateBadge state={r.state} size="xs" />
                        ) : (
                          <Badge tone={r.stateCode !== null ? 'warn' : 'neutral'} size="xs">
                            {r.stateCode !== null ? `code ${r.stateCode}` : 'not reported'}
                          </Badge>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {r.faults === null ? (
                          <Badge tone="neutral" size="xs">not reported</Badge>
                        ) : faultCount ? (
                          <Badge tone={r.faultsValid ? 'crit' : 'warn'} size="xs" dot>
                            {faultCount} fault{faultCount === 1 ? '' : 's'}
                          </Badge>
                        ) : (
                          <Badge tone="ok" size="xs">clear</Badge>
                        )}
                      </td>
                      <td className="px-5 py-3 text-ink-3 whitespace-nowrap">{r.updatedAt ? relativeTime(r.updatedAt) : '—'}</td>
                      <td className="px-5 py-3 text-right">
                        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-brand">
                          View rack <IconChevronRight size={12} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="px-5 py-3 border-t border-line text-[11.5px] text-ink-4 leading-relaxed">
          SOC and SOH come from each rack's latest Rack Status 1 message. The BMS sends no system-wide figure, so none is
          shown. Open a rack for its full readings, protection flags and trends.
        </p>
      </Panel>
    </div>
  );
}
