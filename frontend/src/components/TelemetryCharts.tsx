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

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-paper-2)',
  border: '1px solid var(--color-rule-2)',
  borderRadius: '6px',
  color: 'var(--color-ink)',
  fontSize: '12px',
};

const AXIS_TICK = { fontSize: 11, fill: 'var(--color-muted)', fontFamily: 'var(--font-outlier)' };

/** One reading, one small chart: the measured line in cool, the target band behind it, notes in amber. */
function ChartFrame({ title, range, children, tall = false }: { title: string; range: React.ReactNode; children: React.ReactElement; tall?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-ink">{title}</h3>
        <span className="text-xs text-muted">{range}</span>
      </div>
      <div className={`well w-full p-3 ${tall ? 'h-64' : 'h-56'}`}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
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

  const hasReadings = chartData.some((p) => p.tAvg !== null || p.hAvg !== null || p.vpdAvg !== null);

  const noteBuckets = (series?.notes || []).map((n) => ({
    ...n,
    label: new Date(n.created_at).toLocaleString('th-TH', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  }));

  const notesLayer = noteBuckets.map((n) => (
    <ReferenceLine key={n.id} x={n.label} stroke="var(--color-accent)" strokeWidth={1.5} />
  ));

  return (
    <section aria-labelledby="charts-head" className="panel">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-5 sm:px-6">
        <div className="space-y-1">
          <h2 id="charts-head" className="text-lg text-ink">
            กราฟสภาพแวดล้อมย้อนหลัง (TimescaleDB)
          </h2>
          <p className="text-xs text-muted">
            สัดส่วนเวลาที่อยู่ในช่วงเหมาะสม (% Time in Range){' '}
            <strong className="measured font-medium text-ink">
              {series?.percentTimeInRange !== null && series?.percentTimeInRange !== undefined
                ? `${series.percentTimeInRange}%`
                : 'ไม่มีข้อมูล'}
            </strong>
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto">
          <select
            aria-label="เลือกรอบการปลูก"
            value={selectedBatchId ?? ''}
            onChange={(e) => setSelectedBatchId(e.target.value ? Number(e.target.value) : undefined)}
            className="min-h-11 w-full rounded-pill px-3 text-base sm:h-9 sm:min-h-0 sm:w-auto sm:px-2.5 sm:text-sm"
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                รอบที่ #{b.batch_number} (
                {b.status === 'active'
                  ? 'กำลังปลูก'
                  : b.status === 'completed'
                  ? 'เก็บเกี่ยวแล้ว'
                  : 'ยกเลิก'}
                )
              </option>
            ))}
          </select>

          <div className="flex gap-4 border-b border-rule" role="group" aria-label="ช่วงเวลาของกราฟ">
            <button
              type="button"
              onClick={() => setRange('24h')}
              aria-pressed={range === '24h'}
              aria-current={range === '24h' ? 'page' : undefined}
              className="tab !min-h-10 sm:!min-h-9"
            >
              24 ชั่วโมง
            </button>
            <button
              type="button"
              onClick={() => setRange('batch')}
              aria-pressed={range === 'batch'}
              aria-current={range === 'batch' ? 'page' : undefined}
              className="tab !min-h-10 sm:!min-h-9"
            >
              ทั้งรอบ
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-6 px-5 py-5 sm:px-6">
        {loading && (
          <div className="well h-64 p-4 text-sm text-muted" aria-busy="true">
            กำลังโหลดข้อมูลกราฟจาก TimescaleDB…
          </div>
        )}

        {error && (
          <div role="alert" className="panel border-bad bg-bad-soft p-4 text-sm text-bad">
            โหลดกราฟไม่สำเร็จ: {error}
          </div>
        )}

        {!loading && !error && !hasReadings && (
          <div className="well space-y-1 p-6 text-center">
            <p className="text-sm text-ink-2">ยังไม่มีข้อมูลเซนเซอร์ในช่วงเวลาที่เลือก</p>
            <p className="text-xs text-muted">
              ฐานข้อมูลยังไม่มีค่าที่บันทึกไว้ในช่วงนี้ ลองเลือกช่วง "ทั้งรอบ" หรือรอบการปลูกอื่น
            </p>
          </div>
        )}

        {!loading && !error && hasReadings && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="lg:col-span-2">
              <ChartFrame
                tall
                title="อุณหภูมิอากาศเฉลี่ย (°C)"
                range={
                  stage && (
                    <>
                      ช่วงเหมาะสม <span className="measured">{stage.tempMinC}</span> ถึง{' '}
                      <span className="measured">{stage.tempMaxC}</span> °C
                    </>
                  )
                }
              >
                <LineChart data={chartData}>
                  <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} minTickGap={36} stroke="var(--color-rule-2)" />
                  <YAxis domain={['auto', 'auto']} tick={AXIS_TICK} width={40} stroke="var(--color-rule-2)" />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  {stage && (
                    <ReferenceArea y1={stage.tempMinC} y2={stage.tempMaxC} fill="var(--color-ok)" fillOpacity={0.08} />
                  )}
                  {notesLayer}
                  <Line type="monotone" dataKey="tAvg" name="อุณหภูมิ (°C)" stroke="var(--color-cool)" strokeWidth={2} dot={false} connectNulls />
                </LineChart>
              </ChartFrame>
            </div>

            <ChartFrame
              title="ความชื้นสัมพัทธ์ (%RH)"
              range={
                stage && (
                  <>
                    ช่วงเหมาะสม <span className="measured">{stage.rhMinPct}</span> ถึง{' '}
                    <span className="measured">{stage.rhMaxPct}</span>%
                  </>
                )
              }
            >
              <LineChart data={chartData}>
                <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} minTickGap={36} stroke="var(--color-rule-2)" />
                <YAxis domain={[30, 100]} tick={AXIS_TICK} width={40} stroke="var(--color-rule-2)" />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                {stage && (
                  <ReferenceArea y1={stage.rhMinPct} y2={stage.rhMaxPct} fill="var(--color-ok)" fillOpacity={0.08} />
                )}
                {notesLayer}
                <Line type="monotone" dataKey="hAvg" name="ความชื้น (%RH)" stroke="var(--color-cool)" strokeWidth={2} dot={false} connectNulls />
              </LineChart>
            </ChartFrame>

            <ChartFrame
              title="ค่า VPD (kPa)"
              range={
                <>
                  เป้าหมาย <span className="measured">0.4</span> ถึง <span className="measured">1.2</span> kPa
                </>
              }
            >
              <LineChart data={chartData}>
                <CartesianGrid stroke="var(--color-rule)" vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} minTickGap={36} stroke="var(--color-rule-2)" />
                <YAxis domain={[0, 'auto']} tick={AXIS_TICK} width={40} stroke="var(--color-rule-2)" />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <ReferenceArea y1={0.4} y2={1.2} fill="var(--color-ok)" fillOpacity={0.08} />
                {notesLayer}
                <Line type="monotone" dataKey="vpdAvg" name="VPD (kPa)" stroke="var(--color-cool)" strokeWidth={2} dot={false} connectNulls />
              </LineChart>
            </ChartFrame>
          </div>
        )}

        {!loading && !error && hasReadings && noteBuckets.length > 0 && (
          <p className="flex items-center gap-2 text-xs text-muted">
            <svg width="14" height="12" aria-hidden="true">
              <line x1="7" x2="7" y1="0" y2="12" stroke="var(--color-accent)" strokeWidth="1.5" />
            </svg>
            เส้นสีอำพัน: เวลาที่มีบันทึกการสังเกตการณ์
          </p>
        )}
      </div>
    </section>
  );
}
