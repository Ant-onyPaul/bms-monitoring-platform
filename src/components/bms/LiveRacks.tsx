import React, { useMemo, useState } from 'react';
import RackSelector, { Rack } from './RackSelector';
import { OperatingStateBadge, OperatingStatePanel } from './OperatingState';
import { FaultInline } from './FaultBanner';
import { Panel, PanelHeader } from '../ui/Panel';
import { Readout } from '../ui/Metric';
import { Badge, LiveDot } from '../ui/Badge';
import PageHeader from '../PageHeader';
import { relativeTime } from '../tableCells';
import { operatingStateLabel } from '../../types/bms.types';
import type { CanRack, CanRackMessage, Extreme } from '../../services/deviceData/canRacks';
import { formatLocation, outOfRangeText } from '../../services/deviceData/canRacks';
import { rackCharts } from '../../services/deviceData/rackHistory';
import type { RackHistoryFrame } from '../../types/database.types';
import { OutOfRangeToggle, RackCharts } from './RackCharts';
import {
  IconRack,
  IconVoltage,
  IconCurrent,
  IconPower,
  IconCharge,
  IconHealth,
  IconCycle,
  IconEnergy,
  IconContactor,
  IconImbalance,
  IconTemperature,
  IconProtection,
  IconComms,
  IconCheckCircle,
  IconWarning,
  IconFault,
} from '../icons';

/* =============================================================================
   LiveRacks

   The live rack screen, laid out like the demo's RackOverview so both read the
   same: rack chips, status and fault panels, the measurements grid, then the
   cell extremes. Everything comes from the rack's own BMS CAN messages
   (services/deviceData/canRacks.ts).

   Where the demo has data the BMS does not send, the slot stays and says so:
   the contactor position and daily kWh are not in IOT_CAN_Msg.xlsx (lifetime
   Ah is shown instead), and there is no per-module data, so the module
   navigator is replaced by the rack's 21 protection flags and the CAN messages
   behind every figure. A value the rack has not sent shows "—"; nothing is
   estimated. A value outside its plausible range is shown as sent, highlighted,
   and raised as an alert (it is still left out of the device totals).
   ========================================================================== */

type RackStatus = 'Normal' | 'Warning' | 'Fault' | 'Not reported';

function rackStatusOf(rack: CanRack): RackStatus {
  if (rack.faults === null) return 'Not reported';
  if (rack.faults.some((f) => f.severity === 'fault')) return 'Fault';
  if (rack.faults.length) return 'Warning';
  return 'Normal';
}

const RACK_STATUS_STYLE: Record<
  RackStatus,
  { icon: typeof IconCheckCircle; text: string; badge: 'ok' | 'warn' | 'crit' | 'neutral'; detail: string }
> = {
  Normal: { icon: IconCheckCircle, text: 'text-ok-ink', badge: 'ok', detail: 'No protection flag set in the latest Rack Faults 1 message.' },
  Warning: { icon: IconWarning, text: 'text-warn-ink', badge: 'warn', detail: 'A communication warning is set; no protection has tripped.' },
  Fault: { icon: IconFault, text: 'text-crit-ink', badge: 'crit', detail: 'One or more protection flags are set in the latest Rack Faults 1 message.' },
  'Not reported': {
    icon: IconWarning,
    text: 'text-ink-3',
    badge: 'neutral',
    detail: 'No Rack Faults 1 message from this rack, so its health is not known.',
  },
};

const fixed = (v: number | null, dp: number) => (v === null ? '—' : v.toFixed(dp));

export interface LiveRacksProps {
  racks: CanRack[];
  deviceLabel?: string;
  /** Stored CAN frames of every rack, for the selected rack's trends. */
  history?: readonly RackHistoryFrame[];
  /** CAN rack ID to show (from the page URL, so alerts can link to a rack). */
  selectedRack?: number | null;
  onSelectRack?: (canId: number) => void;
  formatTime?: (iso: string) => string;
}

const defaultTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function LiveRacks({
  racks,
  deviceLabel,
  history = [],
  selectedRack,
  onSelectRack,
  formatTime = defaultTime,
}: LiveRacksProps) {
  const options: Rack[] = racks.map((r) => ({
    id: String(r.canId),
    name: r.name,
    meta: r.state === null ? 'state not reported' : operatingStateLabel(r.state),
  }));
  const [localId, setLocalId] = useState(options[0]?.id);
  const selectedId = selectedRack !== undefined && selectedRack !== null ? String(selectedRack) : localId;
  const setSelectedId = (id: string) => {
    setLocalId(id);
    onSelectRack?.(Number(id));
  };
  const rack = racks.find((r) => String(r.canId) === selectedId) ?? racks[0];
  const selectedOption = options.find((o) => o.id === selectedId) ?? options[0];
  const [showOutOfRange, setShowOutOfRange] = useState(false);
  const charts = useMemo(
    () => (rack ? rackCharts(history, rack.canId, showOutOfRange, formatTime) : []),
    [history, rack, showOutOfRange, formatTime],
  );

  if (!rack) {
    return (
      <div>
        <PageHeader eyebrow="Rack drill-down" title="Rack overview" description="Rack data from the BMS CAN messages." />
        <Panel className="py-10 text-center">
          <p className="text-[13px] text-ink-3">No BMS CAN message has arrived from this device yet.</p>
        </Panel>
      </div>
    );
  }

  const status = rackStatusOf(rack);
  const statusStyle = RACK_STATUS_STYLE[status];
  const StatusIcon = statusStyle.icon;
  const faults = rack.faults ?? [];
  const lead = faults.find((f) => f.severity === 'fault') ?? faults[0];
  const bad = (key: string) => rack.outOfRange.includes(key);
  const flag = (key: string) => (bad(key) ? { tone: 'warn' as const, hint: 'out of range' } : {});

  return (
    <div>
      <PageHeader
        eyebrow="Rack drill-down"
        title="Rack overview"
        description={`Electrical, protection and cell state for the selected rack${
          deviceLabel ? ` on ${deviceLabel}` : ''
        }, from its BMS CAN messages. Racks are numbered from 1; the BMS's CAN rack ID starts at 0.`}
        actions={<RackSelector racks={options} selectedRack={selectedOption} onSelect={(o) => setSelectedId(o.id)} />}
      />

      {/* ---------------------------------------------- Rack comparison strip */}
      <div role="group" aria-label="Select a rack" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {racks.map((candidate) => (
          <RackChip
            key={candidate.canId}
            rack={candidate}
            selected={candidate.canId === rack.canId}
            onSelect={() => setSelectedId(String(candidate.canId))}
          />
        ))}
      </div>

      {rack.rejected.length > 0 && (
        <Panel tone="warn" className="mb-5">
          <PanelHeader title={`${rack.name} · out-of-range data`} icon={IconWarning} meta={`${rack.rejected.length} of ${rack.messages.length} messages`} divided />
          <p className="text-[12.5px] text-ink-2 leading-relaxed mb-3">
            These values are outside the plausible range for their signal. They are shown below as received and
            highlighted, raised as alerts, and left out of the device totals on the overview.
          </p>
          <ul className="space-y-1">
            {rack.rejected.map((name) => (
              <li key={name} className="text-[12.5px]">
                <span className="font-medium text-warn-ink">{name}</span>
                <span className="text-ink-2"> · {outOfRangeText(name, rack)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* ---------------------------------------------- State & outputs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-5">
        <Panel className="lg:col-span-5 flex flex-col">
          <PanelHeader
            title={`${rack.name} · status`}
            icon={IconRack}
            meta={`CAN rack ID ${rack.canId}${rack.updatedAt ? ` · ${relativeTime(rack.updatedAt)}` : ''}`}
            actions={<Badge tone={statusStyle.badge} size="xs">{status}</Badge>}
            divided
          />

          <div className="flex items-start gap-3 pb-4 mb-4 border-b border-line">
            <StatusIcon size={20} className={`${statusStyle.text} shrink-0 mt-0.5`} />
            <div className="min-w-0">
              <p className="label-technical mb-1">Rack status</p>
              <p className={`text-[19px] leading-none font-semibold tracking-[-0.015em] ${statusStyle.text}`} aria-live="polite">
                {status}
              </p>
              <p className="mt-1.5 text-[12px] text-ink-2 leading-relaxed">{statusStyle.detail}</p>
              {rack.faults !== null && !rack.faultsValid && (
                <p className="mt-1.5 text-[12px] text-warn-ink leading-relaxed">
                  These flags came in a Rack Faults 1 message with out-of-range values, so they are shown but not
                  counted in the device status.
                </p>
              )}
            </div>
          </div>

          {rack.state !== null ? (
            <OperatingStatePanel
              state={rack.state}
              current={rack.current ?? undefined}
              power={rack.powerKw ?? undefined}
              className="mb-5"
            />
          ) : (
            <p className={`mb-5 text-[12.5px] ${rack.stateCode !== null ? 'text-warn-ink' : 'text-ink-3'}`}>
              {rack.stateCode !== null
                ? `Unknown state code ${rack.stateCode} (out of range: 0 idle, 1 charge, 2 discharge).`
                : 'Operating state not reported (no Rack Faults 1 message).'}
            </p>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 mt-auto pt-4 border-t border-line">
            <div>
              <dt className="label-technical mb-1.5">Load voltage</dt>
              <dd className={`data-technical text-[15px] font-medium ${bad('load_voltage') ? 'text-warn-ink' : 'text-ink'}`}>
                {fixed(rack.loadVoltage, 1)}
                <span className="text-[11px] text-ink-4 ml-0.5">V</span>
              </dd>
            </div>
            <div>
              <dt className="label-technical mb-1.5">Contactor</dt>
              <dd className="flex items-center gap-2" title="The BMS CAN messages carry no contactor position.">
                <IconContactor size={15} className="text-ink-4" />
                <span className="text-[13px] font-medium text-ink-3">Not reported</span>
              </dd>
            </div>
          </dl>
        </Panel>

        {/* Fault status — always present so the layout does not shift on clear */}
        <Panel
          tone={lead ? (lead.severity === 'fault' ? 'crit' : 'warn') : 'default'}
          className="lg:col-span-7 flex flex-col"
        >
          <PanelHeader
            title="Fault status"
            icon={IconImbalance}
            actions={
              rack.faults === null ? (
                <Badge tone="neutral" size="xs">Not reported</Badge>
              ) : lead ? (
                <Badge tone={lead.severity === 'fault' ? 'crit' : 'warn'} size="xs">
                  {faults.length} active
                </Badge>
              ) : (
                <Badge tone="ok" size="xs">Clear</Badge>
              )
            }
            divided
          />

          {rack.faults === null ? (
            <div className="flex-1 flex flex-col justify-center py-2">
              <p className="text-[13px] text-ink-3">
                No Rack Faults 1 message from {rack.name}, so its faults are not known.
              </p>
            </div>
          ) : lead ? (
            <>
              <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className={`label-technical !text-[10px] ${lead.severity === 'fault' ? 'text-crit-ink' : 'text-warn-ink'}`}>
                  {lead.severity === 'fault' ? 'Fault' : 'Warning'}
                </span>
                <span className={`text-[17px] font-semibold tracking-[-0.015em] ${lead.severity === 'fault' ? 'text-crit-ink' : 'text-warn-ink'}`}>
                  {lead.name}
                </span>
              </p>
              <p className="mt-2 text-[12.5px] text-ink-2 leading-relaxed">{lead.detail}</p>

              {faults.length > 1 && (
                <ul className="mt-3 space-y-1">
                  {faults
                    .filter((f) => f !== lead)
                    .map((f) => (
                      <li key={f.key} className="text-[12.5px]">
                        <span className={`font-medium ${f.severity === 'fault' ? 'text-crit-ink' : 'text-warn-ink'}`}>{f.name}</span>
                        <span className="text-ink-3"> · {f.detail}</span>
                      </li>
                    ))}
                </ul>
              )}

              <dl className="flex flex-wrap items-center gap-x-8 gap-y-3 mt-auto pt-4 border-t border-black/[0.06]">
                <div>
                  <dt className="label-technical mb-1">Active</dt>
                  <dd className="text-[12.5px] font-medium text-ink">{faults.length} of 21 flags</dd>
                </div>
                <div>
                  <dt className="label-technical mb-1">Code</dt>
                  <dd className="data-technical text-[12.5px] text-ink-2">{lead.key}</dd>
                </div>
                <div>
                  <dt className="label-technical mb-1">Origin</dt>
                  <dd className="data-technical text-[12.5px] text-ink-2">{rack.name} · Rack Faults 1</dd>
                </div>
              </dl>
            </>
          ) : (
            <div className="flex-1 flex flex-col justify-center py-2">
              <FaultInline fault={null} healthyLabel="No active fault on this rack" />
              <p className="mt-2 text-[12px] text-ink-4">All 21 protection flags are clear in the latest Rack Faults 1 message.</p>
            </div>
          )}
        </Panel>
      </div>

      {/* ---------------------------------------------- Primary rack metrics */}
      <Panel flush className="overflow-hidden mb-5">
        <div className="px-5 pt-4">
          <PanelHeader title={`${rack.name} · measurements`} icon={IconVoltage} meta="latest CAN values" divided />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-line">
          <MetricCell label="Rack voltage" value={fixed(rack.voltage, 1)} unit="V" icon={IconVoltage} {...flag('pack_voltage')} />
          <MetricCell
            label="Rack current"
            value={fixed(rack.current, 1)}
            unit="A"
            icon={IconCurrent}
            hint={rack.state === null ? undefined : operatingStateLabel(rack.state)}
          />
          <MetricCell
            label="Rack power"
            value={fixed(rack.powerKw, 2)}
            unit="kW"
            icon={IconPower}
            {...(bad('pack_voltage') ? flag('pack_voltage') : { hint: 'voltage × current' })}
          />
          <MetricCell label="Cycle count" value={rack.cycleCount === null ? '—' : rack.cycleCount} icon={IconCycle} />
          <MetricCell
            label="Rack SOC"
            value={fixed(rack.soc, 1)}
            unit="%"
            icon={IconCharge}
            tone={rack.soc !== null && rack.soc < 20 ? 'warn' : 'default'}
            {...flag('soc')}
          />
          <MetricCell
            label="Rack SOH"
            value={fixed(rack.soh, 1)}
            unit="%"
            icon={IconHealth}
            tone={rack.soh !== null && rack.soh < 80 ? 'warn' : 'default'}
            {...flag('soh')}
          />
          <MetricCell
            label="Lifetime charged"
            value={rack.ahCharged === null ? '—' : rack.ahCharged.toLocaleString()}
            unit="Ah"
            icon={IconEnergy}
            hint="cumulative, Rack Status 9"
            {...flag('ah_charged')}
          />
          <MetricCell
            label="Lifetime discharged"
            value={rack.ahDischarged === null ? '—' : rack.ahDischarged.toLocaleString()}
            unit="Ah"
            icon={IconEnergy}
            hint="cumulative, Rack Status 9"
            {...flag('ah_discharged')}
          />
        </div>
      </Panel>

      {/* ---------------------------------------------- Cell extremes */}
      <LiveRackExtremes rack={rack} className="mb-5" />

      {/* ---------------------------------------------- Trends: this rack's stored CAN messages */}
      <div className="mb-5">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div>
            <p className="label-technical">{rack.name} · trends</p>
            <p className="mt-1 text-[12px] text-ink-3">
              Every stored CAN message from this rack, oldest to newest. Gaps are times the rack sent nothing.
            </p>
          </div>
          <OutOfRangeToggle checked={showOutOfRange} onChange={setShowOutOfRange} />
        </div>
        <RackCharts charts={charts} emptyMessage={`${rack.name} has not sent this measure yet.`} />
      </div>

      {/* ---------------------------------------------- Protection flags */}
      <ProtectionFlags rack={rack} className="mb-5" />

      {/* ---------------------------------------------- Source messages */}
      <MessagesPanel rack={rack} />
    </div>
  );
}

/* -----------------------------------------------------------------------------
   RackChip — one rack in the comparison strip.
   -------------------------------------------------------------------------- */

function RackChip({ rack, selected, onSelect }: { rack: CanRack; selected: boolean; onSelect: () => void }) {
  const status = rackStatusOf(rack);
  const tone = status === 'Fault' ? 'crit' : status === 'Warning' ? 'warn' : status === 'Normal' ? 'ok' : 'idle';
  const border = selected ? 'border-ink-4 shadow-[var(--shadow-e2)]' : 'border-line hover:border-line-2';

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`relative text-left bg-surface border rounded-[10px] px-4 py-3.5 cursor-pointer
        transition-[border-color,box-shadow] duration-150 [transition-timing-function:var(--ease-precise)]
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand
        ${border}`}
    >
      {selected && <span aria-hidden="true" className="absolute left-0 top-3 bottom-3 w-[2.5px] rounded-r-full bg-brand" />}

      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="data-technical text-[13px] font-semibold text-ink">{rack.name}</span>
        <LiveDot tone={tone} size={6} live={status === 'Normal'} />
      </div>

      <div className="flex items-baseline gap-1 mb-2">
        <span className="data-technical text-[17px] font-medium text-ink leading-none">{fixed(rack.soc, 1)}</span>
        <span className="text-[11px] text-ink-4">% SOC</span>
      </div>

      {rack.state !== null ? (
        <OperatingStateBadge state={rack.state} size="xs" />
      ) : (
        <Badge tone={rack.rejected.length ? 'warn' : 'neutral'} size="xs">{rack.rejected.length ? 'out of range' : 'no state'}</Badge>
      )}
    </button>
  );
}

function MetricCell({
  label,
  value,
  unit,
  icon,
  tone = 'default',
  hint,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  tone?: 'default' | 'ok' | 'warn' | 'crit' | 'info';
  hint?: string;
}) {
  return (
    <div className="bg-surface px-5 py-4">
      <Readout label={label} value={value} unit={unit} icon={icon} tone={tone} hint={hint} />
    </div>
  );
}

/* -----------------------------------------------------------------------------
   LiveRackExtremes — the demo's cell-extremes matrix for the CAN min/max pairs.
   Addresses are BMU · cell (or NTC probe) exactly as the BMS numbers them.
   -------------------------------------------------------------------------- */

interface ExtremeRow {
  key: string;
  measure: string;
  source: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  data: Extreme | null;
  unit: string;
  dp: number;
  /** Displayed value = reported value × scale (cell SOC/SOH arrive as 0–1). */
  scale: number;
  where: 'Cell' | 'NTC';
}

function LiveRackExtremes({ rack, className = '' }: { rack: CanRack; className?: string }) {
  const rows: ExtremeRow[] = [
    { key: 'v', measure: 'Cell voltage', source: 'Rack Status 4', icon: IconVoltage, data: rack.cellVoltage, unit: 'mV', dp: 0, scale: 1000, where: 'Cell' },
    { key: 'soc', measure: 'Cell SOC', source: 'Rack Status 6', icon: IconCharge, data: rack.cellSoc, unit: '%', dp: 1, scale: 100, where: 'Cell' },
    { key: 'soh', measure: 'Cell SOH', source: 'Rack Status 7', icon: IconHealth, data: rack.cellSoh, unit: '%', dp: 1, scale: 100, where: 'Cell' },
    { key: 't', measure: 'Temperature', source: 'Rack Status 5', icon: IconTemperature, data: rack.temperature, unit: '°C', dp: 1, scale: 1, where: 'NTC' },
  ];
  const reported = rows.filter((r) => r.data).length;

  return (
    <Panel flush className={`overflow-hidden ${className}`}>
      <div className="px-5 pt-4">
        <PanelHeader
          title={`${rack.name} · cell extremes`}
          icon={IconImbalance}
          meta={`${reported} of 4 reported${rows.some((r) => r.data?.outOfRange) ? ' · out-of-range values highlighted' : ''}`}
          divided
        />
      </div>

      <div className="overflow-x-auto scrollbar-fine">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Measure</span></th>
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Minimum</span></th>
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Maximum</span></th>
              <th scope="col" className="text-right px-5 py-2"><span className="label-technical">Spread</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const Icon = row.icon;
              const d = row.data;
              return (
                <tr key={row.key} className="border-b border-line last:border-b-0">
                  <th scope="row" className="text-left px-5 py-3.5 align-middle">
                    <span className="inline-flex items-center gap-2">
                      <Icon size={13} className="text-ink-4 shrink-0" />
                      <span className="text-[13px] font-medium text-ink whitespace-nowrap">{row.measure}</span>
                    </span>
                    <span className="block data-technical text-[10.5px] text-ink-4 mt-1 ml-[21px]">{row.source}</span>
                  </th>
                  <td className="px-5 py-3.5 align-middle">
                    {d ? <ExtremeValue value={d.min * row.scale} at={formatLocation(d.minAt, row.where)} unit={row.unit} dp={row.dp} bad={d.outOfRange} /> : <NotReported />}
                  </td>
                  <td className="px-5 py-3.5 align-middle">
                    {d ? <ExtremeValue value={d.max * row.scale} at={formatLocation(d.maxAt, row.where)} unit={row.unit} dp={row.dp} bad={d.outOfRange} /> : <NotReported />}
                  </td>
                  <td className="px-5 py-3.5 align-middle text-right">
                    {d ? (
                      <span className="data-technical text-[14px] font-medium text-ink-2">
                        {((d.max - d.min) * row.scale).toFixed(row.dp)}
                        <span className="text-[11px] text-ink-4 ml-0.5">{row.unit === '°C' ? 'K' : row.unit === '%' ? 'pt' : row.unit}</span>
                      </span>
                    ) : (
                      <span className="text-ink-4">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="px-5 py-3 border-t border-line text-[11.5px] text-ink-4 leading-relaxed">
        Addresses are BMU · cell (or NTC probe for temperature), as the BMS numbers them: the index's high byte is the
        BMU, the low byte the cell. The BMS sends only the minimum and maximum of each measure, not every cell.
      </p>
    </Panel>
  );
}

function ExtremeValue({ value, at, unit, dp, bad }: { value: number; at: string; unit: string; dp: number; bad: boolean }) {
  return (
    <span className="flex flex-col gap-1">
      <span className={`data-technical text-[15px] font-medium leading-none ${bad ? 'text-warn-ink' : 'text-ink'}`}>
        {value.toFixed(dp)}
        <span className="text-[11px] text-ink-4 ml-0.5">{unit}</span>
      </span>
      <span className="data-technical text-[11px] text-ink-4">{bad ? 'out of range' : at}</span>
    </span>
  );
}

const NotReported = () => <span className="text-[12.5px] text-ink-4">Not reported</span>;

/* -----------------------------------------------------------------------------
   ProtectionFlags — all 21 bits of Rack Faults 1, on or off.
   -------------------------------------------------------------------------- */

function ProtectionFlags({ rack, className = '' }: { rack: CanRack; className?: string }) {
  const active = rack.flags?.filter((f) => f.active).length ?? 0;
  return (
    <Panel flush className={`overflow-hidden ${className}`}>
      <div className="px-5 pt-4">
        <PanelHeader
          title={`${rack.name} · protection flags`}
          icon={IconProtection}
          meta={rack.flags === null ? 'not reported' : `${active} of 21 set · Rack Faults 1`}
          divided
        />
      </div>
      {rack.flags === null ? (
        <p className="px-5 pb-4 text-[12.5px] text-ink-3">
          No Rack Faults 1 message from this rack, so its protection state is not known.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-line">
          {rack.flags.map((f) => (
            <div key={f.key} title={f.detail} className="bg-surface flex items-center justify-between gap-3 px-5 py-2.5 text-[12.5px]">
              <span className={f.active ? 'text-ink font-medium' : 'text-ink-3'}>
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
    </Panel>
  );
}

/* -----------------------------------------------------------------------------
   MessagesPanel — the CAN messages behind every figure on this screen.
   -------------------------------------------------------------------------- */

function MessagesPanel({ rack }: { rack: CanRack }) {
  const messages: CanRackMessage[] = rack.messages;
  return (
    <Panel flush className="overflow-hidden">
      <div className="px-5 pt-4">
        <PanelHeader title={`${rack.name} · CAN messages`} icon={IconComms} meta={`${messages.length} of 7 received`} divided />
      </div>
      <div className="overflow-x-auto scrollbar-fine">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Message</span></th>
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">CAN ID</span></th>
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Values</span></th>
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Raw data</span></th>
              <th scope="col" className="text-left px-5 py-2"><span className="label-technical">Received</span></th>
              <th scope="col" className="text-right px-5 py-2"><span className="label-technical">Check</span></th>
            </tr>
          </thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.name} className="border-b border-line last:border-b-0">
                <td className="px-5 py-2.5 whitespace-nowrap text-ink">{m.name}</td>
                <td className="px-5 py-2.5 data-technical whitespace-nowrap text-ink-2">{m.canId}</td>
                <td className="px-5 py-2.5 text-ink-2 min-w-[260px]">
                  {Object.entries(m.signals)
                    .filter(([k, v]) => !k.endsWith('_index') && v !== false)
                    .map(([k, v], i) => (
                      <span key={k} className={m.invalid.includes(k) ? 'text-warn-ink font-medium' : undefined}>
                        {i > 0 && ' · '}
                        {k.replace(/_/g, ' ')}
                        {v === true ? '' : ` ${v}`}
                      </span>
                    ))}
                </td>
                <td className="px-5 py-2.5 data-technical whitespace-nowrap text-ink-2">{m.data.toUpperCase().match(/../g)?.join(' ')}</td>
                <td className="px-5 py-2.5 whitespace-nowrap text-ink-3">{m.receivedAt ? relativeTime(m.receivedAt) : '—'}</td>
                <td className="px-5 py-2.5 text-right">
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
      {rack.rejected.length > 0 && (
        <p className="px-5 py-3 border-t border-line text-[11.5px] text-ink-4 leading-relaxed">
          Highlighted values are outside the plausible range for their signal. They are shown as received and raised
          as alerts, but not used in the device totals.
        </p>
      )}
    </Panel>
  );
}
