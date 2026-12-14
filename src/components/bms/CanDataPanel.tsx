import { Panel, PanelHeader } from '../ui/Panel';
import { Badge } from '../ui/Badge';
import { relativeTime } from '../tableCells';
import { IconComms } from '../icons';

/* -----------------------------------------------------------------------------
   CanDataPanel

   The BMS's own CAN messages as the LTE module forwarded them, decoded with
   IOT_CAN_Msg.xlsx (raw_data.can: rack → message → latest frame). Frames whose
   values fall outside plausible ranges are shown as received and flagged; they
   raise an alert, and the backend leaves them out of the device totals.
   -------------------------------------------------------------------------- */

export interface CanFrameState {
  can_id: string;
  data: string;
  time_utc: string;
  valid: boolean;
  signals: Record<string, number | boolean>;
  invalid: string[];
}

type CanState = Record<string, Record<string, CanFrameState>>;

const MESSAGE_ORDER = ['Rack Status 1', 'Rack Faults 1', 'Rack Status 4', 'Rack Status 5', 'Rack Status 6', 'Rack Status 7', 'Rack Status 9'];
const UNITS: Record<string, string> = {
  pack_voltage: 'V', load_voltage: 'V', rack_current: 'A', soc: '%', soh: '%',
  min_cell_voltage: 'V', max_cell_voltage: 'V', min_cell_temp: '°C', max_cell_temp: '°C',
  ah_charged: 'Ah', ah_discharged: 'Ah',
};
const STATES = ['Idle', 'Charging', 'Discharging'];
const label = (name: string) => name.replace(/_/g, ' ').replace(/\b(soc|soh)\b/g, (m) => m.toUpperCase());
const utcIso = (t: string) => `${t.replace(' ', 'T')}Z`;

function formatSignals(message: string, signals: Record<string, number | boolean>) {
  if (message === 'Rack Faults 1') {
    const active = Object.entries(signals).filter(([, v]) => v === true).map(([k]) => label(k));
    const state = typeof signals.state === 'number' ? STATES[signals.state] ?? `state ${signals.state}` : '—';
    return [`${state}`, `cycles ${signals.cycle_count ?? '—'}`, active.length ? `faults: ${active.join(', ')}` : 'no faults'];
  }
  return Object.entries(signals)
    .filter(([k]) => !k.endsWith('_index'))
    .map(([k, v]) => `${label(k)} ${typeof v === 'number' ? v : String(v)}${UNITS[k] ? ` ${UNITS[k]}` : ''}`);
}

export function CanDataPanel({ can, receivedAt }: { can: CanState | null; receivedAt: string | null }) {
  const racks = can ? Object.keys(can).sort((a, b) => Number(a) - Number(b)) : [];
  if (!racks.length) return null;

  return (
    <Panel className="mb-5">
      <PanelHeader
        title="BMS CAN data"
        icon={IconComms}
        meta={receivedAt ? `last CAN message ${relativeTime(receivedAt)}` : undefined}
        divided
      />
      <div className="flex flex-col gap-5">
        {racks.map((rack) => (
          <div key={rack}>
            <p className="label-technical mb-2">Rack {Number(rack) + 1} · CAN rack ID {rack}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="text-left text-ink-3">
                    <th className="py-1.5 pr-4 font-medium">Message</th>
                    <th className="py-1.5 pr-4 font-medium">CAN ID</th>
                    <th className="py-1.5 pr-4 font-medium">Values</th>
                    <th className="py-1.5 pr-4 font-medium">Raw data</th>
                    <th className="py-1.5 font-medium">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {MESSAGE_ORDER.filter((m) => can![rack][m]).map((m) => {
                    const f = can![rack][m];
                    return (
                      <tr key={m} className="border-t border-line align-top">
                        <td className="py-2 pr-4 whitespace-nowrap">
                          <span className="text-ink-1">{m}</span>{' '}
                          {f.valid ? (
                            <Badge tone="ok" size="xs">valid</Badge>
                          ) : (
                            <Badge tone="warn" size="xs">out of range</Badge>
                          )}
                        </td>
                        <td className="py-2 pr-4 data-technical whitespace-nowrap">{f.can_id}</td>
                        <td className="py-2 pr-4 text-ink-1">
                          {formatSignals(m, f.signals).join(' · ')}
                          {!f.valid && f.invalid.length > 0 && (
                            <span className="block text-warn-ink">
                              Out of range: {[...new Set(f.invalid)].map(label).join(', ')}. Shown as received and raised as an
                              alert; not used in the device totals.
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-4 data-technical whitespace-nowrap">{f.data.toUpperCase().match(/../g)?.join(' ')}</td>
                        <td className="py-2 whitespace-nowrap text-ink-3">{relativeTime(utcIso(f.time_utc))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
