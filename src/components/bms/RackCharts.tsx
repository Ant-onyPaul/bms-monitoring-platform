import ChartCard from '../ChartCard';
import { DataUnavailable } from './DataUnavailable';
import { IconTrend } from '../icons';
import type { BuiltChart } from '../../services/deviceData/rackHistory';

/* -----------------------------------------------------------------------------
   RackCharts

   A grid of rack history charts (services/deviceData/rackHistory.ts), drawn
   with the dashboard's ChartCard. A measure with no stored points keeps its
   slot and says so, so the grid reads the same for every rack.
   -------------------------------------------------------------------------- */

export function RackCharts({ charts, emptyMessage }: { charts: BuiltChart[]; emptyMessage: string }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {charts.map((chart) =>
        chart.labels.length ? (
          <ChartCard
            key={chart.id}
            title={chart.title}
            type="line"
            unit={chart.unit}
            labels={chart.labels}
            /* null is a gap: the rack sent nothing usable at that point. */
            series={chart.series.map((s) => ({ ...s, data: s.data as number[], type: 'line' as const }))}
            zeroLine={chart.zeroLine}
            xLabel="Time (local)"
            caption={
              chart.hiddenOutOfRange
                ? `${chart.hiddenOutOfRange} out-of-range value${chart.hiddenOutOfRange === 1 ? '' : 's'} not plotted.`
                : undefined
            }
            height={200}
          />
        ) : (
          <DataUnavailable
            key={chart.id}
            compact
            title={chart.title}
            icon={IconTrend}
            message={
              chart.hiddenOutOfRange
                ? `Only out-of-range values stored (${chart.hiddenOutOfRange}). Turn on "Show out-of-range values" to plot them.`
                : emptyMessage
            }
          />
        ),
      )}
    </div>
  );
}

/** The switch that adds frames which failed the range checks to the charts. */
export function OutOfRangeToggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 text-[12.5px] text-ink-2 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-[var(--color-brand)] w-3.5 h-3.5 cursor-pointer"
      />
      Show out-of-range values
    </label>
  );
}
