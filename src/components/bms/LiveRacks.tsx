import { Panel, PanelHeader } from '../ui/Panel';
import { Badge } from '../ui/Badge';
import { Readout } from '../ui/Metric';
import PageHeader from '../PageHeader';
import { relativeTime } from '../tableCells';
import { OperatingStateBadge } from './OperatingState';
import { IconRack } from '../icons';
import type { CanRack, CanRackMessage, Extreme } from '../../services/deviceData/canRacks';
import { formatLocation } from '../../services/deviceData/canRacks';

/* =============================================================================
   LiveRacks

   One panel per rack from the BMS CAN messages: the rack's own readings, state
   and faults, then the four min/max cell measures with where each extreme sits.
   A value the rack has not sent (or sent outside the range checks) shows "—";
   nothing is estimated. The BMS sends only min and max per measure, so there is
   no per-module or per-cell breakdown here.
   ========================================================================== */

const fixed = (v: number | null, dp: number) => (v === null ? '—' : v.toFixed(dp));

interface ExtremeRow {
  label: string;
  data: Extreme | null;
  unit: string;
  dp: number;
  scale: number;
  where: 'Cell' | 'NTC';
}

function ExtremesTable({ rows }: { rows: ExtremeRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-ink-3">
            <th className="py-2 pr-3 font-medium">Measure</th>
            <th className="py-2 pr-3 font-medium">Min</th>
            <th className="py-2 pr-3 font-medium">Where</th>
            <th className="py-2 pr-3 font-medium">Max</th>
            <th className="py-2 pr-3 font-medium">Where</th>
            <th className="py-2 font-medium">Spread</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line">
              <td className="py-2 pr-3 text-ink-2">{r.label}</td>
              <td className="py-2 pr-3 tabular-nums text-ink">
                {r.data ? `${fixed(r.data.min * r.scale, r.dp)} ${r.unit}` : '—'}
              </td>
              <td className="py-2 pr-3 text-ink-3 whitespace-nowrap">{r.data ? formatLocation(r.data.minAt, r.where) : '—'}</td>
              <td className="py-2 pr-3 tabular-nums text-ink">
                {r.data ? `${fixed(r.data.max * r.scale, r.dp)} ${r.unit}` : '—'}
              </td>
              <td className="py-2 pr-3 text-ink-3 whitespace-nowrap">{r.data ? formatLocation(r.data.maxAt, r.where) : '—'}</td>
              <td className="py-2 tabular-nums text-ink-2">
                {r.data ? `${fixed((r.data.max - r.data.min) * r.scale, r.dp)} ${r.unit}` : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** All 21 protection bits of Rack Faults 1, on or off, so a clear bit is visibly clear. */
function FlagsGrid({ flags }: { flags: CanRack['flags'] }) {
  return (
    <div className="mt-5">
      <p className="label-technical mb-2">Protection flags · Rack Faults 1</p>
      {flags === null ? (
        <p className="text-[12.5px] text-ink-3">No usable Rack Faults 1 message from this rack, so its protection state is not known.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6">
          {flags.map((f) => (
            <div key={f.key} title={f.detail} className="flex items-center justify-between gap-3 py-1.5 border-t border-line text-[12.5px]">
              <span className={f.active ? 'text-ink' : 'text-ink-3'}>
                <span className="data-technical text-ink-4 mr-2">b{f.bit}</span>
                {f.name}
              </span>
              {f.active ? (
                <Badge tone={f.severity === 'fault' ? 'crit' : 'warn'} size="xs" dot>
                  {f.severity === 'fault' ? 'Fault' : 'Warning'}
                </Badge>
              ) : (
                <Badge tone="ok" size="xs">OK</Badge>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Each CAN message this rack sent: ID, raw bytes, when it arrived and whether it passed the range checks. */
function MessagesTable({ messages }: { messages: CanRackMessage[] }) {
  if (!messages.length) return null;
  return (
    <div className="mt-5">
      <p className="label-technical mb-2">CAN messages received</p>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-ink-3">
              <th className="py-1.5 pr-4 font-medium">Message</th>
              <th className="py-1.5 pr-4 font-medium">CAN ID</th>
              <th className="py-1.5 pr-4 font-medium">Raw data</th>
              <th className="py-1.5 pr-4 font-medium">Received</th>
              <th className="py-1.5 font-medium">Check</th>
            </tr>
          </thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.name} className="border-t border-line align-top">
                <td className="py-2 pr-4 whitespace-nowrap text-ink-1">{m.name}</td>
                <td className="py-2 pr-4 data-technical whitespace-nowrap">{m.canId}</td>
                <td className="py-2 pr-4 data-technical whitespace-nowrap">{m.data.toUpperCase().match(/../g)?.join(' ')}</td>
                <td className="py-2 pr-4 whitespace-nowrap text-ink-3">{m.receivedAt ? relativeTime(m.receivedAt) : '—'}</td>
                <td className="py-2">
                  {m.valid ? (
                    <Badge tone="ok" size="xs">valid</Badge>
                  ) : (
                    <span title={`Outside plausible range: ${m.invalid.join(', ').replace(/_/g, ' ')}`}>
                      <Badge tone="warn" size="xs">out of range</Badge>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RackPanel({ rack }: { rack: CanRack }) {
  const faulted = rack.faults?.some((f) => f.severity === 'fault');
  const health =
    rack.faults === null ? (
      <Badge tone="neutral" size="xs">Health not reported</Badge>
    ) : rack.faults.length ? (
      <Badge tone={faulted ? 'crit' : 'warn'} size="xs" dot>
        {rack.faults.length} active {faulted ? 'fault' : 'warning'}{rack.faults.length === 1 ? '' : 's'}
      </Badge>
    ) : (
      <Badge tone="ok" size="xs" dot>No faults</Badge>
    );

  return (
    <Panel tone={faulted ? 'crit' : 'default'}>
      <PanelHeader
        title={rack.name}
        icon={IconRack}
        meta={`CAN rack ID ${rack.canId}${rack.updatedAt ? ` · updated ${relativeTime(rack.updatedAt)}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {rack.state !== null && <OperatingStateBadge state={rack.state} size="sm" />}
            {health}
          </div>
        }
        divided
      />

      {rack.faults && rack.faults.length > 0 && (
        <ul className="mb-4 space-y-1.5">
          {rack.faults.map((f) => (
            <li key={f.key} className="text-[13px]">
              <span className={f.severity === 'fault' ? 'font-semibold text-crit-ink' : 'font-semibold text-warn-ink'}>
                {f.name}
              </span>
              <span className="text-ink-3"> · {f.detail}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 mb-5">
        <Readout label="Rack voltage" value={fixed(rack.voltage, 1)} unit="V" />
        <Readout label="Rack current" value={fixed(rack.current, 2)} unit="A" />
        <Readout label="Rack power" value={fixed(rack.powerKw, 2)} unit="kW" />
        <Readout label="Load voltage" value={fixed(rack.loadVoltage, 1)} unit="V" />
        <Readout label="State of charge" value={fixed(rack.soc, 0)} unit="%" />
        <Readout label="State of health" value={fixed(rack.soh, 0)} unit="%" />
        <Readout label="Cycle count" value={rack.cycleCount === null ? '—' : String(rack.cycleCount)} />
        <Readout label="Lifetime Ah charged" value={rack.ahCharged === null ? '—' : rack.ahCharged.toLocaleString()} unit="Ah" />
        <Readout label="Lifetime Ah discharged" value={rack.ahDischarged === null ? '—' : rack.ahDischarged.toLocaleString()} unit="Ah" />
      </div>

      <ExtremesTable
        rows={[
          { label: 'Cell voltage', data: rack.cellVoltage, unit: 'V', dp: 3, scale: 1, where: 'Cell' },
          { label: 'Temperature', data: rack.temperature, unit: '°C', dp: 1, scale: 1, where: 'NTC' },
          { label: 'Cell SOC', data: rack.cellSoc, unit: '%', dp: 1, scale: 100, where: 'Cell' },
          { label: 'Cell SOH', data: rack.cellSoh, unit: '%', dp: 1, scale: 100, where: 'Cell' },
        ]}
      />

      {rack.rejected.length > 0 && (
        <p className="mt-3 text-[12.5px] text-ink-3">
          Not shown: {rack.rejected.join(', ')}. The latest frame failed the range checks (often a test pattern).
        </p>
      )}

      <FlagsGrid flags={rack.flags} />
      <MessagesTable messages={rack.messages} />
    </Panel>
  );
}

export function LiveRacks({ racks, deviceLabel }: { racks: CanRack[]; deviceLabel?: string }) {
  return (
    <div>
      <PageHeader
        eyebrow="BMS CAN data"
        title="Racks"
        description={`Each rack's latest CAN messages for ${deviceLabel ?? 'this device'}. Racks are numbered from 1; the BMS's own rack ID (from 0) is shown beside each. Cell and NTC positions are as the BMS reports them.`}
      />
      {racks.length ? (
        <div className="flex flex-col gap-5">
          {racks.map((rack) => (
            <RackPanel key={rack.canId} rack={rack} />
          ))}
        </div>
      ) : (
        <Panel className="py-10 text-center">
          <p className="text-[13px] text-ink-3">No BMS CAN message has arrived from this device yet.</p>
        </Panel>
      )}
    </div>
  );
}
