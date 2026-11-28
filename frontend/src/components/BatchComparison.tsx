import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BatchSummary } from '../types';

interface Props {
  batches: BatchSummary[];
  loading: boolean;
}

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-paper-2)',
  border: '1px solid var(--color-rule-2)',
  borderRadius: '12px',
  color: 'var(--color-ink)',
  fontSize: '12px',
};

export function BatchComparison({ batches, loading }: Props) {
  if (loading) {
    return (
      <div className="surface-elevated h-56 animate-pulse rounded-xl p-6 text-sm text-muted">
        กำลังโหลดประวัติรอบการปลูก…
      </div>
    );
  }

  if (batches.length === 0) {
    return (
      <div className="surface-elevated rounded-xl p-6 text-center text-sm text-muted">
        ยังไม่มีประวัติรอบการปลูกในระบบ
      </div>
    );
  }

  const completedRows = batches.filter((b) => b.status === 'completed' && b.yield_ratio !== null);
  const cancelledCount = batches.filter((b) => b.status === 'cancelled').length;

  const bestRatio =
    completedRows.length > 0
      ? Math.max(...completedRows.map((b) => b.yield_ratio ?? 0))
      : null;

  const avgRatio =
    completedRows.length > 0
      ? completedRows.reduce((sum, b) => sum + (b.yield_ratio ?? 0), 0) / completedRows.length
      : null;

  const inRangeRows = batches.filter((b) => b.percent_time_in_range !== null);
  const avgInRange =
    inRangeRows.length > 0
      ? inRangeRows.reduce((sum, b) => sum + (b.percent_time_in_range ?? 0), 0) /
        inRangeRows.length
      : null;

  const completed = completedRows
    .slice()
    .reverse()
    .map((b) => ({
      name: `รอบที่ #${b.batch_number}`,
      yieldRatio: b.yield_ratio,
      pctInRange: b.percent_time_in_range ?? 0,
    }));

  return (
    <div className="space-y-6">
      {/* Top 4-Column KMUTT Benchmark Strip */}
      <section
        aria-label="สรุปผลผลิตเฉลี่ยทุกรอบ"
        className="surface-elevated grid grid-cols-1 divide-y divide-rule rounded-2xl md:grid-cols-4 md:divide-x md:divide-y-0"
      >
        <div className="p-5">
          <p className="text-xs text-muted">อัตราส่วนผลผลิตสูงสุด</p>
          <p className="mt-1 font-display text-3xl font-bold text-accent tabular-nums">
            {bestRatio !== null ? `${bestRatio.toFixed(2)}x` : '--'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-muted">อัตราส่วนผลผลิตเฉลี่ย</p>
          <p className="mt-1 font-display text-3xl font-bold text-ink tabular-nums">
            {avgRatio !== null ? `${avgRatio.toFixed(2)}x` : '--'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-muted">% เวลาในช่วงเหมาะสมเฉลี่ย</p>
          <p className="mt-1 font-display text-3xl font-bold text-ok tabular-nums">
            {avgInRange !== null ? `${avgInRange.toFixed(1)}%` : '--'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-muted">จำนวนรอบเก็บเกี่ยว / ยกเลิก</p>
          <p className="mt-1 font-display text-3xl font-bold text-ink tabular-nums">
            {completedRows.length} / {cancelledCount}
          </p>
        </div>
      </section>

      <section className="surface-elevated rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              เปรียบเทียบอัตราส่วนผลผลิต (Yield Ratio)
            </h2>
            <p className="text-xs text-muted">
              เทียบน้ำหนักผลผลิตสดต่อเมล็ดแห้งเริ่มต้น (ค่ามาตรฐานต้นอ่อนทานตะวัน 3.5 ถึง 4.5 เท่า)
            </p>
          </div>
          <span className="rounded-pill bg-ok-soft px-3 py-1 font-mono text-xs font-medium text-ok tabular-nums">
            มาตรฐาน: 3.5x ถึง 4.5x
          </span>
        </div>

        {completed.length > 0 ? (
          <div className="h-60 w-full rounded-xl bg-paper p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={completed} barSize={24}>
                <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 12, fill: 'var(--color-muted)' }}
                />
                <YAxis
                  domain={[0, 'auto']}
                  tick={{ fontSize: 12, fill: 'var(--color-muted)' }}
                  width={40}
                />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <ReferenceArea
                  y1={3.5}
                  y2={4.5}
                  fill="var(--color-ok-soft)"
                  fillOpacity={0.75}
                />
                <Bar
                  dataKey="yieldRatio"
                  name="Yield Ratio (เท่า)"
                  fill="var(--color-kmutt-orange)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="text-sm text-muted">ยังไม่มีรอบที่เก็บเกี่ยวเสร็จสมบูรณ์</p>
        )}
      </section>

      <section className="surface-elevated overflow-x-auto rounded-2xl p-5 sm:p-6">
        <h3 className="mb-3 font-display text-base font-bold text-ink">
          ตารางประวัติรอบการปลูกทั้งหมด
        </h3>
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-rule text-xs font-medium text-muted">
              <th className="whitespace-nowrap py-2.5 pr-4">รอบที่</th>
              <th className="whitespace-nowrap py-2.5 pr-4">สถานะ</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">เมล็ดแห้ง (g)</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">ผลผลิต (kg)</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">อัตราส่วน (เท่า)</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">อุณหภูมิเฉลี่ย</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">ความชื้นเฉลี่ย</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">% ในช่วงเหมาะสม</th>
              <th className="whitespace-nowrap py-2.5 pr-4 text-right">รดน้ำ (ครั้ง)</th>
              <th className="whitespace-nowrap py-2.5">บันทึก / เหตุผลยกเลิก</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule tabular-nums">
            {batches.map((b) => (
              <tr key={b.id} className="align-top">
                <td className="py-3 pr-4 font-mono font-bold text-ink">#{b.batch_number}</td>
                <td className="py-3 pr-4">
                  <span
                    className={`inline-block whitespace-nowrap rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                      b.status === 'completed'
                        ? 'bg-ok-soft text-ok'
                        : b.status === 'cancelled'
                        ? 'bg-danger-soft text-danger'
                        : 'bg-accent-soft text-accent'
                    }`}
                  >
                    {b.status === 'completed'
                      ? 'เก็บเกี่ยวแล้ว'
                      : b.status === 'cancelled'
                      ? 'ยกเลิก'
                      : 'กำลังปลูก'}
                  </span>
                </td>
                <td className="py-3 pr-4 text-right font-mono">{b.seed_weight_g.toFixed(0)}</td>
                <td className="py-3 pr-4 text-right font-mono">
                  {b.yield_kg !== null ? b.yield_kg.toFixed(3) : '--'}
                </td>
                <td className="py-3 pr-4 text-right font-mono font-bold text-ink">
                  {b.yield_ratio !== null ? `${b.yield_ratio.toFixed(2)}x` : '--'}
                </td>
                <td className="py-3 pr-4 text-right font-mono">
                  {b.avg_temp_c !== null ? `${b.avg_temp_c.toFixed(1)} °C` : '--'}
                </td>
                <td className="py-3 pr-4 text-right font-mono">
                  {b.avg_rh_pct !== null ? `${b.avg_rh_pct.toFixed(1)} %` : '--'}
                </td>
                <td className="py-3 pr-4 text-right font-mono">
                  {b.percent_time_in_range !== null
                    ? `${b.percent_time_in_range.toFixed(1)}%`
                    : '--'}
                </td>
                <td className="py-3 pr-4 text-right font-mono">{b.watering_pulses}</td>
                <td className="py-3 text-xs text-muted">
                  {b.status === 'cancelled' ? b.cancel_reason : b.harvest_notes || '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
