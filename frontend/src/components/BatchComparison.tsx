import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { BatchSummary } from '../types';

interface Props {
  batches: BatchSummary[];
  loading: boolean;
}

export function BatchComparison({ batches, loading }: Props) {
  if (loading) {
    return (
      <div className="h-56 animate-pulse rounded-lg border border-rule bg-surface p-6 text-sm text-muted">
        กำลังโหลดประวัติรอบการปลูก...
      </div>
    );
  }

  if (batches.length === 0) {
    return (
      <div className="rounded-lg border border-rule bg-surface p-6 text-center text-sm text-muted">
        ยังไม่มีประวัติรอบการปลูกในระบบ
      </div>
    );
  }

  const completed = batches
    .filter((b) => b.status === 'completed' && b.yield_ratio !== null)
    .slice()
    .reverse()
    .map((b) => ({
      name: `รอบที่ #${b.batch_number}`,
      yieldRatio: b.yield_ratio,
      pctInRange: b.percent_time_in_range ?? 0,
    }));

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-rule bg-surface p-5">
        <h3 className="text-base font-semibold text-ink">เปรียบเทียบอัตราส่วนผลผลิต (Yield Ratio)</h3>
        <p className="mb-4 text-xs text-muted">
          เทียบน้ำหนักผลผลิตสดต่อเมล็ดแห้งเริ่มต้น (ค่ามาตรฐานต้นอ่อนทานตะวัน 3.5–4.5 เท่า)
        </p>

        {completed.length > 0 ? (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={completed} barSize={24}>
                <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--color-muted)' }} />
                <YAxis domain={[0, 'auto']} tick={{ fontSize: 12, fill: 'var(--color-muted)' }} width={40} />
                <Tooltip />
                <Bar dataKey="yieldRatio" name="Yield Ratio (เท่า)" fill="var(--color-accent)" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="text-sm text-muted">ยังไม่มีรอบที่เก็บเกี่ยวเสร็จสมบูรณ์</p>
        )}
      </section>

      <section className="overflow-x-auto rounded-lg border border-rule bg-surface p-5">
        <h3 className="mb-3 text-base font-semibold text-ink">ตารางประวัติรอบการปลูกทั้งหมด</h3>
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-rule text-xs font-medium text-muted">
              <th className="py-2.5 pr-4">รอบที่</th>
              <th className="py-2.5 pr-4">สถานะ</th>
              <th className="py-2.5 pr-4 text-right">เมล็ดแห้ง (g)</th>
              <th className="py-2.5 pr-4 text-right">ผลผลิต (kg)</th>
              <th className="py-2.5 pr-4 text-right">อัตราส่วน (เท่า)</th>
              <th className="py-2.5 pr-4 text-right">อุณหภูมิเฉลี่ย</th>
              <th className="py-2.5 pr-4 text-right">ความชื้นเฉลี่ย</th>
              <th className="py-2.5 pr-4 text-right">% ในช่วงเหมาะสม</th>
              <th className="py-2.5 pr-4 text-right">รดน้ำ (ครั้ง)</th>
              <th className="py-2.5">บันทึก / เหตุผลยกเลิก</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule tabular-nums">
            {batches.map((b) => (
              <tr key={b.id} className="align-top">
                <td className="py-3 pr-4 font-semibold text-ink">#{b.batch_number}</td>
                <td className="py-3 pr-4">
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
                      b.status === 'completed'
                        ? 'bg-ok-soft text-ok'
                        : b.status === 'cancelled'
                        ? 'bg-danger-soft text-danger'
                        : 'bg-accent-soft text-accent'
                    }`}
                  >
                    {b.status === 'completed' ? 'เก็บเกี่ยวแล้ว' : b.status === 'cancelled' ? 'ยกเลิก' : 'กำลังปลูก'}
                  </span>
                </td>
                <td className="py-3 pr-4 text-right">{b.seed_weight_g.toFixed(0)}</td>
                <td className="py-3 pr-4 text-right">
                  {b.yield_kg !== null ? b.yield_kg.toFixed(3) : '--'}
                </td>
                <td className="py-3 pr-4 text-right font-semibold text-ink">
                  {b.yield_ratio !== null ? `${b.yield_ratio.toFixed(2)}x` : '--'}
                </td>
                <td className="py-3 pr-4 text-right">
                  {b.avg_temp_c !== null ? `${b.avg_temp_c.toFixed(1)} °C` : '--'}
                </td>
                <td className="py-3 pr-4 text-right">
                  {b.avg_rh_pct !== null ? `${b.avg_rh_pct.toFixed(1)} %` : '--'}
                </td>
                <td className="py-3 pr-4 text-right">
                  {b.percent_time_in_range !== null ? `${b.percent_time_in_range.toFixed(1)}%` : '--'}
                </td>
                <td className="py-3 pr-4 text-right">{b.watering_pulses}</td>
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
