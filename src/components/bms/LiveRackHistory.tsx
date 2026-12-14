import { useMemo, useState } from 'react';
import PageHeader from '../PageHeader';
import { Panel } from '../ui/Panel';
import { historyCharts, racksIn } from '../../services/deviceData/rackHistory';
import { rackName } from '../../services/deviceData/canRacks';
import type { RackHistoryFrame } from '../../types/database.types';
import { OutOfRangeToggle, RackCharts } from './RackCharts';

/* -----------------------------------------------------------------------------
   LiveRackHistory — the History tab for live devices.

   Every BMS value is per rack, so each chart is one measure with one line per
   rack, over the stored CAN messages. The same measures appear one rack at a
   time on the Racks tab.
   -------------------------------------------------------------------------- */

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function LiveRackHistory({
  frames,
  deviceLabel,
}: {
  frames: readonly RackHistoryFrame[];
  deviceLabel?: string;
}) {
  const [showOutOfRange, setShowOutOfRange] = useState(false);
  const charts = useMemo(() => historyCharts(frames, showOutOfRange, timeLabel), [frames, showOutOfRange]);
  const racks = racksIn(frames);
  const messages = new Set(frames.map((f) => f.received_at)).size;
  const first = frames[0]?.received_at;
  const last = frames[frames.length - 1]?.received_at;

  return (
    <div>
      <PageHeader
        eyebrow="Stored BMS CAN messages"
        title="History"
        description={`Each measure over time for every rack of ${deviceLabel ?? 'this device'}, one line per rack. ${
          messages
            ? `${messages} stored message${messages === 1 ? '' : 's'}, ${timeLabel(first!)} to ${timeLabel(last!)}.`
            : ''
        }`}
        actions={<OutOfRangeToggle checked={showOutOfRange} onChange={setShowOutOfRange} />}
      />
      {racks.length ? (
        <>
          <p className="mb-4 text-[12px] text-ink-3">
            Racks: {racks.map(rackName).join(', ')}. The BMS sends no system-level values, so nothing here is combined
            across racks.
          </p>
          <RackCharts charts={charts} emptyMessage="No rack has sent this measure yet." />
        </>
      ) : (
        <Panel className="py-10 text-center">
          <p className="text-[13px] text-ink-3">No BMS CAN message has been stored for this device yet.</p>
        </Panel>
      )}
    </div>
  );
}
