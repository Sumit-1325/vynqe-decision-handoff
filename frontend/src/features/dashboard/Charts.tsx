import { useId } from 'react';
import type { TenantTotals } from '@/api/dashboard.api';
type Props = { totals: TenantTotals; range: string };

function Volume({ totals, range }: Props) {
  const gradient = useId();
  const daily = totals.daily.map((day) => day.count);
  const step = Math.max(1, Math.ceil(Math.max(...daily) / 3));
  const scale = 45 / step;
  const period = totals.daily[0]!.date + ' to ' + totals.daily.at(-1)!.date;
  const points = daily.map(
    (value, i) =>
      [daily.length === 1 ? 50 : (100 * i) / (daily.length - 1), 135 - scale * value] as const,
  );
  const line = points.map((p) => p.join(',')).join(' ');
  return (
    <section className="surface p-5 max-[801px]:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Recommendations received</h2>
        <small>{range === 'All time' ? 'Last 7 days · UTC' : range}</small>
      </div>
      <figure
        role="img"
        aria-label={'Daily recommendations, ' + period + ' UTC, in order: ' + daily.join(', ')}
        className="relative mt-7 mr-4 mb-6 ml-7 h-[135px] text-xs text-muted-foreground"
      >
        {[3 * step, 2 * step, step, 0].map((tick) => (
          <div
            key={tick}
            style={{ bottom: scale * tick }}
            className="absolute w-full border-t border-dashed"
          >
            <span className="absolute -left-8 -translate-y-1/2">{tick}</span>
          </div>
        ))}
        <svg
          className="absolute size-full overflow-visible text-[var(--chart)]"
          viewBox="0 0 100 135"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={gradient} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity="0.3" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {daily.length > 1 && (
            <polygon points={'0,135 ' + line + ' 100,135'} fill={`url(#${gradient})`} />
          )}
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {points.map(([x, y], i) => (
          <div key={x}>
            <span
              className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-[var(--chart)] bg-card"
              title={totals.daily[i]!.date + ' · ' + daily[i]}
              style={{ left: x + '%', top: y }}
            />
            {(daily.length <= 7 || i % Math.ceil((daily.length - 1) / 5) === 0) && (
              <span
                style={{ left: x + '%' }}
                className="absolute top-[calc(100%+12px)] -translate-x-1/2 whitespace-nowrap"
              >
                {totals.daily[i]!.date.slice(-2)}
                <span className="desktop-only">
                  {' ' +
                    new Date(totals.daily[i]!.date).toLocaleString('en-GB', {
                      month: 'short',
                      timeZone: 'UTC',
                    })}
                </span>
              </span>
            )}
          </div>
        ))}
      </figure>
      <details className="mt-10 text-sm">
        <summary className="cursor-pointer font-semibold text-link">Daily counts (UTC)</summary>
        <dl className="mt-2 max-h-48 overflow-auto">
          {totals.daily.map((day) => (
            <div key={day.date} className="flex justify-between border-t py-2">
              <dt>{day.date}</dt>
              <dd>{day.count}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

function Breakdown({ totals, range }: Props) {
  const breakdown = [
    { label: 'Approved', value: totals.approved, color: '#13aa87' },
    { label: 'Pending', value: totals.pending, color: '#f8b449' },
    { label: 'Rejected', value: totals.rejected, color: '#fb7285' },
  ];
  const total = breakdown.reduce((sum, row) => sum + row.value, 0);
  const segments = breakdown.filter((row) => row.value > 0);
  let percentage = 0;
  const stops = segments.map(({ value, color }) => {
    percentage += (value / total) * 100;
    const gap = segments.length > 1 ? Math.min(0.45, (value / total) * 25) : 0;
    return color + ' 0 ' + (percentage - gap) + '%, var(--card) 0 ' + percentage + '%';
  });

  return (
    <section className="surface p-5 max-[801px]:p-4">
      <h2>Decision breakdown</h2>
      <div
        className="mt-8 mb-3 flex items-center justify-evenly gap-5 max-[360px]:gap-2"
        role="group"
        aria-label={'Decision totals · ' + range}
      >
        <div
          className="aspect-square w-[40%] max-w-44 rounded-full p-4 max-[360px]:p-2"
          style={{
            background: total ? 'conic-gradient(' + stops.join(',') + ')' : 'var(--border)',
          }}
        >
          <div className="flex size-full flex-col items-center justify-center rounded-full bg-card">
            <b className="text-[27px] leading-tight">{total}</b>
            <small>Total</small>
          </div>
        </div>
        <dl className="max-w-56 flex-1 space-y-5 text-sm">
          {breakdown.map(({ label, value, color }) => (
            <div className="flex justify-between gap-1" key={label}>
              <dt className="flex items-center gap-2">
                <span className="size-2 rounded-full" style={{ background: color }} />
                {label}
              </dt>
              <dd className="font-bold">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

export function Charts({ totals, range }: Props) {
  return (
    <div className="charts">
      <Volume totals={totals} range={range} />
      <Breakdown totals={totals} range={range} />
    </div>
  );
}
