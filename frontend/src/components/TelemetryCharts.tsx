import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type { BatchSummary, OverviewResponse, TelemetrySeriesResponse } from '../types';

interface Props {
  overview: OverviewResponse;
  batches: BatchSummary[];
}

export function TelemetryCharts({ overview, batches }: Props) {
  const defaultBatchId =
    overview.activeBatch?.id ?? batches.find((b) => b.status === 'completed')?.id ?? batches[0]?.id;

  const [range, setRange] = useState<'24h' | 'batch'>('batch');
  const [selectedBatchId, setSelectedBatchId] = useState<number | undefined>(defaultBatchId);
  const [series, setSeries] = useState<TelemetrySeriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedBatchId && defaultBatchId) {
      setSelectedBatchId(defaultBatchId);
    }
  }, [defaultBatchId, selectedBatchId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getTelemetry(range, selectedBatchId)
      .then((res) => {
        if (active) setSeries(res);
      })
      .catch((err: any) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range, selectedBatchId]);

  const stage = overview.activeBatch?.currentStage;
  const chartData = (series?.points || []).map((p) => ({
    ...p,
    label: new Date(p.bucket).toLocaleString('th-TH', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  }));

  const noteBuckets = (series?.notes || []).map((n) => ({
    ...n,
    label: new Date(n.created_at).toLocaleString('th-TH', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  }));

  return (
    <section className="rounded-lg border border-rule bg-surface p-5 space-y-5">
      <div className="flex flex-col gap-3 border-b border-rule pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-ink">กราฟสภาพแวดล้อมย้อนหลัง</h3>
          <p className="text-xs text-muted tabular-nums">
            สัดส่วนเวลาที่อยู่ในช่วงเหมาะสม (% Time in Range):{' '}
            <strong className="text-ink">
              {series?.percentTimeInRange !== null && series?.percentTimeInRange !== undefined
                ? `${series.percentTimeInRange}%`
                : 'ไม่มีข้อมูล'}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="เลือกรอบการปลูก"
            value={selectedBatchId ?? ''}
            onChange={(e) => setSelectedBatchId(e.target.value ? Number(e.target.value) : undefined)}
            className="h-9 rounded border border-rule bg-paper px-3 text-xs tabular-nums"
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                รอบที่ #{b.batch_number} ({b.status === 'active' ? 'กำลังปลูก' : b.status === 'completed' ? 'เก็บเกี่ยวแล้ว' : 'ยกเลิก'})
              </option>
            ))}
          </select>

          <div className="inline-flex rounded border border-rule bg-paper p-0.5">
            <button
              type="button"
              onClick={() => setRange('24h')}
              className={`h-8 rounded px-3 text-xs font-medium transition-colors ${
                range === '24h' ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'
              }`}
            >
              24 ชั่วโมง
            </button>
            <button
              type="button"
              onClick={() => setRange('batch')}
              className={`h-8 rounded px-3 text-xs font-medium transition-colors ${
                range === 'batch' ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'
              }`}
            >
              ทั้งรอบ
            </button>
          </div>
        </div>
      </div>

      {loading && (
        <div className="h-64 animate-pulse rounded bg-surface-muted p-4 text-sm text-muted">
          กำลังโหลดข้อมูลกราฟจาก TimescaleDB...
        </div>
      )}

      {error && (
        <div className="rounded bg-danger-soft p-4 text-sm text-danger">
          โหลดกราฟไม่สำเร็จ: {error}
        </div>
      )}

      {!loading && !error && chartData.length === 0 && (
        <div className="rounded bg-surface-muted p-6 text-center text-sm text-muted">
          ยังไม่มีข้อมูลเซนเซอร์ในช่วงเวลาที่เลือก
        </div>
      )}

      {!loading && !error && chartData.length > 0 && (
        <div className="grid grid-cols-1 gap-6">
          {/* Chart 1: Temperature */}
          <div>
            <h4 className="mb-2 text-sm font-medium text-ink">อุณหภูมิอากาศเฉลี่ย (°C)</h4>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} minTickGap={36} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} width={40} />
                  <Tooltip />
                  {stage && (
                    <ReferenceArea
                      y1={stage.tempMinC}
                      y2={stage.tempMaxC}
                      fill="var(--color-ok-soft)"
                      fillOpacity={0.6}
                    />
                  )}
                  {noteBuckets.map((n) => (
                    <ReferenceLine key={n.id} x={n.label} stroke="var(--color-warn)" strokeWidth={1.5} />
                  ))}
                  <Line
                    type="monotone"
                    dataKey="tAvg"
                    name="อุณหภูมิ (°C)"
                    stroke="var(--color-accent)"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Relative Humidity */}
          <div>
            <h4 className="mb-2 text-sm font-medium text-ink">ความชื้นสัมพัทธ์ (%RH)</h4>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} minTickGap={36} />
                  <YAxis domain={[30, 100]} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} width={40} />
                  <Tooltip />
                  {stage && (
                    <ReferenceArea
                      y1={stage.rhMinPct}
                      y2={stage.rhMaxPct}
                      fill="var(--color-ok-soft)"
                      fillOpacity={0.6}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="hAvg"
                    name="ความชื้น (%RH)"
                    stroke="var(--color-warn)"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 3: VPD */}
          <div>
            <h4 className="mb-2 text-sm font-medium text-ink">ค่า VPD (kPa)</h4>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} minTickGap={36} />
                  <YAxis domain={[0, 'auto']} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} width={40} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="vpdAvg"
                    name="VPD (kPa)"
                    stroke="var(--color-ink)"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
