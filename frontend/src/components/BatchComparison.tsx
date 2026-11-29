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
  borderRadius: '6px',
  color: 'var(--color-ink)',
  fontSize: '12px',
};

const AXIS_TICK = { fontSize: 12, fill: 'var(--color-muted)', fontFamily: 'var(--font-outlier)' };

export function BatchComparison({ batches, loading }: Props) {
  if (loading) {
    return (
      <div className="panel h-56 p-6 text-sm text-muted" aria-busy="true">
        กำลังโหลดประวัติรอบการปลูก…
      </div>
    );
  }

  if (batches.length === 0) {
    return (
      <div className="panel p-6 text-center text-sm text-muted">ยังไม่มีประวัติรอบการปลูกในระบบ</div>
    );
  }

  const completedRows = batches.filter((b) => b.status === 'completed' && b.yield_ratio !== null);
  const cancelledCount = batches.filter((b) => b.status === 'cancelled').length;

  const bestRatio =
    completedRows.length > 0 ? Math.max(...completedRows.map((b) => b.yield_ratio ?? 0)) : null;

  const avgRatio =
    completedRows.length > 0
      ? completedRows.reduce((sum, b) => sum + (b.yield_ratio ?? 0), 0) / completedRows.length
      : null;

  const inRangeRows = batches.filter((b) => b.percent_time_in_range !== null);
  const avgInRange =
    inRangeRows.length > 0
      ? inRangeRows.reduce((sum, b) => sum + (b.percent_time_in_range ?? 0), 0) / inRangeRows.length
      : null;

  const completed = completedRows
    .slice()
    .reverse()
    .map((b) => ({
      name: `รอบที่ #${b.batch_number}`,
      yieldRatio: b.yield_ratio,
      pctInRange: b.percent_time_in_range ?? 0,
    }));

  const stats: Array<{ label: string; value: string; unit: string }> = [
    { label: 'อัตราส่วนผลผลิตสูงสุด', value: bestRatio !== null ? bestRatio.toFixed(2) : '--', unit: 'x' },
    { label: 'อัตราส่วนผลผลิตเฉลี่ย', value: avgRatio !== null ? avgRatio.toFixed(2) : '--', unit: 'x' },
    { label: '% เวลาในช่วงเหมาะสมเฉลี่ย', value: avgInRange !== null ? avgInRange.toFixed(1) : '--', unit: '%' },
    { label: 'จำนวนรอบเก็บเกี่ยว / ยกเลิก', value: `${completedRows.length} / ${cancelledCount}`, unit: '' },
  ];

  return (
    <div className="space-y-8">
      <section aria-label="สรุปผลผลิตเฉลี่ยทุกรอบ" className="panels grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((st) => (
          <div key={st.label} className="space-y-3 p-5 xl:p-6">
            <h3 className="label">{st.label}</h3>
            <p className="reading">
              {st.value}
              {st.unit && <span className="reading-unit">{st.unit}</span>}
            </p>
          </div>
        ))}
      </section>

      <section aria-labelledby="yield-head" className="panel">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-5 sm:px-6">
          <div className="space-y-1">
            <h2 id="yield-head" className="text-lg text-ink">
              เปรียบเทียบอัตราส่วนผลผลิต (Yield Ratio)
            </h2>
            <p className="text-xs text-muted">
              เทียบน้ำหนักผลผลิตสดต่อเมล็ดแห้งเริ่มต้น (ค่ามาตรฐานต้นอ่อนทานตะวัน 3.5 ถึง 4.5 เท่า)
            </p>
          </div>
          <span className="chip chip-ok">
            มาตรฐาน <span className="measured">3.5x</span> ถึง <span className="measured">4.5x</span>
          </span>
        </div>

        <div className="px-5 py-5 sm:px-6">
          {completed.length > 0 ? (
            <div className="well h-64 w-full p-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={completed} barSize={24}>
                  <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                  <XAxis dataKey="name" tick={AXIS_TICK} stroke="var(--color-rule-2)" />
                  <YAxis domain={[0, 'auto']} tick={AXIS_TICK} width={40} stroke="var(--color-rule-2)" />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} cursor={{ fill: 'var(--color-paper-2)' }} />
                  <ReferenceArea y1={3.5} y2={4.5} fill="var(--color-ok)" fillOpacity={0.12} />
                  <Bar dataKey="yieldRatio" name="Yield Ratio (เท่า)" fill="var(--color-cool)" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-muted">ยังไม่มีรอบที่เก็บเกี่ยวเสร็จสมบูรณ์</p>
          )}
        </div>
      </section>

      <section aria-labelledby="history-head" className="panel">
        <h2 id="history-head" className="border-b border-rule px-5 py-5 text-lg text-ink sm:px-6">
          ตารางประวัติรอบการปลูกทั้งหมด
        </h2>
        <div className="overflow-x-auto px-5 pb-3 sm:px-6">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-rule text-xs font-medium text-muted">
                <th className="whitespace-nowrap py-3 pr-4 font-medium">รอบที่</th>
                <th className="whitespace-nowrap py-3 pr-4 font-medium">สถานะ</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">เมล็ดแห้ง (g)</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">ผลผลิต (kg)</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">อัตราส่วน (เท่า)</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">อุณหภูมิเฉลี่ย</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">ความชื้นเฉลี่ย</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">% ในช่วงเหมาะสม</th>
                <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">รดน้ำ (ครั้ง)</th>
                <th className="whitespace-nowrap py-3 font-medium">บันทึก / เหตุผลยกเลิก</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {batches.map((b) => (
                <tr key={b.id} className="align-top">
                  <td className="measured py-3 pr-4 text-ink">#{b.batch_number}</td>
                  <td className="py-3 pr-4">
                    <span
                      className={`chip ${
                        b.status === 'completed' ? 'chip-ok' : b.status === 'cancelled' ? 'chip-bad' : 'chip-person'
                      }`}
                    >
                      {b.status === 'completed' ? 'เก็บเกี่ยวแล้ว' : b.status === 'cancelled' ? 'ยกเลิก' : 'กำลังปลูก'}
                    </span>
                  </td>
                  <td className="measured py-3 pr-4 text-right text-ink-2">{b.seed_weight_g.toFixed(0)}</td>
                  <td className="measured py-3 pr-4 text-right text-ink-2">
                    {b.yield_kg !== null ? b.yield_kg.toFixed(3) : '--'}
                  </td>
                  <td className="measured py-3 pr-4 text-right text-ink">
                    {b.yield_ratio !== null ? `${b.yield_ratio.toFixed(2)}x` : '--'}
                  </td>
                  <td className="measured py-3 pr-4 text-right text-ink-2">
                    {b.avg_temp_c !== null ? `${b.avg_temp_c.toFixed(1)} °C` : '--'}
                  </td>
                  <td className="measured py-3 pr-4 text-right text-ink-2">
                    {b.avg_rh_pct !== null ? `${b.avg_rh_pct.toFixed(1)} %` : '--'}
                  </td>
                  <td className="measured py-3 pr-4 text-right text-ink-2">
                    {b.percent_time_in_range !== null ? `${b.percent_time_in_range.toFixed(1)}%` : '--'}
                  </td>
                  <td className="measured py-3 pr-4 text-right text-ink-2">{b.watering_pulses}</td>
                  <td className="max-w-[28ch] py-3 text-xs text-muted">
                    {b.status === 'cancelled' ? b.cancel_reason : b.harvest_notes || '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
