import { useState, type ReactNode } from 'react';
import { api } from '../api';
import {
  BLACKOUT_DEFAULT_HOURS,
  BLACKOUT_MAX_HOURS,
  BLACKOUT_MIN_HOURS,
  SOAK_MAX_HOURS,
  SOAK_MIN_HOURS,
  TRACE_MAX_POINTS,
} from '../types';
import type { BatchStageLog, OverviewResponse, PlantProfile, TracePoint } from '../types';
import { BatchTimelineRail } from './BatchTimelineRail';

interface Props {
  overview: OverviewResponse;
  profiles: PlantProfile[];
  trace: TracePoint[];
  stageLogs: BatchStageLog[];
  onRefresh: () => Promise<void>;
  onGoToBatchTab: () => void;
  controls: ReactNode;
}

/** Target VPD band for sunflower microgreens, as drawn on the batch charts. */
const VPD_TARGET: [number, number] = [0.4, 1.2];

function formatThaiDateTime(iso: string | null): string {
  if (!iso) return 'ไม่มีข้อมูล';
  return new Date(iso).toLocaleString('th-TH', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function formatThaiTime(iso: string | null): string {
  if (!iso) return '--:--';
  return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function getRangeBadge(
  value: number | null,
  min: number | undefined,
  max: number | undefined
): { label: string; cls: string } {
  if (value === null || min === undefined || max === undefined) {
    return { label: 'รอข้อมูล', cls: '' };
  }
  if (value < min) return { label: 'ต่ำไป', cls: 'chip-bad' };
  if (value > max) return { label: 'สูงไป', cls: 'chip-bad' };
  return { label: 'อยู่ในช่วง', cls: 'chip-ok' };
}

function fmt(v: number | null | undefined, digits: number): string | null {
  return v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(digits) : null;
}

/* ------------------------------------------------------------------ */
/* Live strip-chart trace: the last ~5 minutes of the 2 s stream,      */
/* newest sample on the right edge, the target band behind it.        */
/* ------------------------------------------------------------------ */

const TRACE_W = 300;
const TRACE_H = 72;

function LiveTrace({
  series,
  band,
  emptyText,
  label,
}: {
  series: Array<number | null>;
  band: [number, number] | null;
  emptyText: string;
  label: string;
}) {
  const pts = series
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => p.v !== null && Number.isFinite(p.v));

  if (pts.length < 2) {
    return (
      <div className="well flex h-[72px] items-center px-3 text-xs text-muted">{emptyText}</div>
    );
  }

  const values = pts.map((p) => p.v);
  let lo = Math.min(...values, band ? band[0] : Infinity);
  let hi = Math.max(...values, band ? band[1] : -Infinity);
  const pad = Math.max((hi - lo) * 0.12, 0.05);
  lo -= pad;
  hi += pad;

  const step = TRACE_W / (TRACE_MAX_POINTS - 1);
  const n = series.length;
  const x = (i: number) => TRACE_W - (n - 1 - i) * step;
  const y = (v: number) => TRACE_H - ((v - lo) / (hi - lo)) * TRACE_H;

  const line = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts[pts.length - 1].i).toFixed(1)},${TRACE_H} L${x(pts[0].i).toFixed(1)},${TRACE_H} Z`;

  return (
    <div className="well overflow-hidden">
      <svg
        viewBox={`0 0 ${TRACE_W} ${TRACE_H}`}
        preserveAspectRatio="none"
        className="h-[72px] w-full"
        role="img"
        aria-label={label}
      >
        {band && (
          <>
            <rect
              className="trace-band"
              x={0}
              width={TRACE_W}
              y={y(band[1])}
              height={Math.max(0, y(band[0]) - y(band[1]))}
            />
            <line className="trace-band-edge" x1={0} x2={TRACE_W} y1={y(band[1])} y2={y(band[1])} />
            <line className="trace-band-edge" x1={0} x2={TRACE_W} y1={y(band[0])} y2={y(band[0])} />
          </>
        )}
        <path className="trace-fill" d={area} />
        <path className="trace-line" d={line} />
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Reading({
  label,
  value,
  unit,
  chip,
  children,
}: {
  label: string;
  value: string | null;
  unit: string;
  chip: { label: string; cls: string };
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 p-5 xl:p-6">
      <div className="flex items-start justify-between gap-2">
        <h3 className="label">{label}</h3>
        <span className={`chip ${chip.cls}`}>{chip.label}</span>
      </div>
      <p className="reading">
        {value ?? '--'}
        <span className="reading-unit">{unit}</span>
      </p>
      {children}
    </div>
  );
}

export function LiveOverview({ overview, profiles, trace, stageLogs, onRefresh, onGoToBatchTab, controls }: Props) {
  const [seedWeightG, setSeedWeightG] = useState('140');
  const [soakHours, setSoakHours] = useState(String(SOAK_MIN_HOURS));
  const [blackoutHours, setBlackoutHours] = useState(String(BLACKOUT_DEFAULT_HOURS));
  const [startingBatch, setStartingBatch] = useState(false);
  const [refilling, setRefilling] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const tel = overview.telemetry;
  const stage = overview.activeBatch?.currentStage ?? null;
  const online = overview.actuators.esp32Online;
  const waterPresent = overview.water.waterPresent;

  const tempBadge = getRangeBadge(tel?.tAvg ?? null, stage?.tempMinC, stage?.tempMaxC);
  const rhBadge = getRangeBadge(tel?.hAvg ?? null, stage?.rhMinPct, stage?.rhMaxPct);

  async function handleStartBatch(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    const weight = Number(seedWeightG);
    if (!Number.isFinite(weight) || weight <= 0) {
      setErrMsg('กรุณากรอกน้ำหนักเมล็ดแห้งเริ่มต้น (กรัม) ให้ถูกต้อง');
      return;
    }
    const soak = Number(soakHours);
    if (!Number.isFinite(soak) || soak < SOAK_MIN_HOURS || soak > SOAK_MAX_HOURS) {
      setErrMsg(`กรุณากรอกเวลาแช่เมล็ด ${SOAK_MIN_HOURS} ถึง ${SOAK_MAX_HOURS} ชั่วโมง`);
      return;
    }
    const blackout = Number(blackoutHours);
    if (!Number.isFinite(blackout) || blackout < BLACKOUT_MIN_HOURS || blackout > BLACKOUT_MAX_HOURS) {
      setErrMsg(`กรุณากรอกเวลาบ่มมืด ${BLACKOUT_MIN_HOURS} ถึง ${BLACKOUT_MAX_HOURS} ชั่วโมง`);
      return;
    }
    setStartingBatch(true);
    try {
      await api.createBatch(profiles[0]?.id || 'sunflower-microgreen', weight, soak, blackout);
      await onRefresh();
    } catch (err: any) {
      setErrMsg(err.message);
    } finally {
      setStartingBatch(false);
    }
  }

  async function handleRefill() {
    setErrMsg(null);
    setRefilling(true);
    try {
      await api.refillWaterTank();
      await onRefresh();
    } catch (err: any) {
      setErrMsg(err.message || 'ไม่สามารถบันทึกการเติมน้ำได้');
    } finally {
      setRefilling(false);
    }
  }

  async function handleMarkRead(id: number) {
    try {
      await api.markAlertRead(id);
      await onRefresh();
    } catch (err: any) {
      setErrMsg(err.message);
    }
  }

  async function handleMarkAllRead() {
    try {
      await api.markAllAlertsRead();
      await onRefresh();
    } catch (err: any) {
      setErrMsg(err.message);
    }
  }

  const moldLabel =
    tel?.moldRisk === 'high'
      ? { label: 'เสี่ยงเชื้อราสูง', cls: 'chip-bad' }
      : tel?.moldRisk === 'medium'
      ? { label: 'เฝ้าระวังความชื้น', cls: 'chip-bad' }
      : { label: 'ความเสี่ยงต่ำ', cls: 'chip-ok' };

  const traceEmpty = online
    ? 'กำลังรอค่าสดจาก ESP32…'
    : `ไม่มีค่าสดจาก ESP32 ตั้งแต่ ${formatThaiTime(overview.actuators.lastSeenAt)}`;

  /* Conditions that need someone now, loudest thing on the page. */
  const alarms: Array<{ title: string; detail: string }> = [];
  if (!online) {
    alarms.push({
      title: 'ESP32 ออฟไลน์',
      detail: `ไม่มีข้อมูลใหม่จากชั้นวางตั้งแต่ ${formatThaiDateTime(overview.actuators.lastSeenAt)} ค่าที่แสดงอยู่เป็นค่าล่าสุดที่ได้รับ`,
    });
  }
  if (!waterPresent) {
    alarms.push({
      title: 'ถังน้ำสำรองหมด',
      detail: 'ระบบตัดปั๊มอัตโนมัติ ปั๊มทั้ง 2 ตัวจะไม่ทำงานจนกว่าจะเติมน้ำ',
    });
  }
  if (tel && (!tel.dht1Ok || !tel.dht2Ok)) {
    alarms.push({
      title: `DHT22 ${!tel.dht1Ok && !tel.dht2Ok ? 'ทั้ง 2 จุด' : !tel.dht1Ok ? '#1 ถาดเพาะ' : '#2 ด้านบน'} อ่านค่าไม่ได้`,
      detail: 'ค่าเฉลี่ยคำนวณจากเซนเซอร์ที่ยังอ่านได้เท่านั้น',
    });
  }

  return (
    <div className="space-y-8">
      {alarms.length > 0 && (
        <section
          aria-label="สิ่งที่ต้องแก้ไขตอนนี้"
          role="status"
          className="panels border-bad bg-bad"
          style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, 20rem), 1fr))` }}
        >
          {alarms.map((a) => (
            <div key={a.title} className="!bg-bad-soft px-5 py-4">
              <p className="text-lg font-medium text-bad">{a.title}</p>
              <p className="mt-1 text-sm text-ink-2">{a.detail}</p>
            </div>
          ))}
        </section>
      )}

      {errMsg && (
        <div role="alert" className="panel border-bad bg-bad-soft px-4 py-3 text-sm font-medium text-bad">
          {errMsg}
        </div>
      )}

      {/* The lead: four live readings, each with its trace */}
      <section aria-labelledby="readings-head" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="readings-head" className="text-xl text-ink">
            สภาพอากาศในชั้นวาง
          </h2>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <svg width="18" height="6" aria-hidden="true">
                <line x1="0" x2="18" y1="3" y2="3" stroke="var(--color-cool)" strokeWidth="2" />
              </svg>
              ค่าสด 5 นาทีล่าสุด
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-4 rounded-sm"
                style={{
                  background: 'var(--color-ok-soft)',
                  border: '1px solid color-mix(in oklab, var(--color-ok) 45%, transparent)',
                }}
                aria-hidden="true"
              />
              ช่วงเหมาะสมของขั้นตอนนี้
            </span>
          </p>
        </div>

        <div className="panels grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          <Reading label="อุณหภูมิเฉลี่ย" value={fmt(tel?.tAvg, 1)} unit="°C" chip={tempBadge}>
            <LiveTrace
              series={trace.map((p) => p.tAvg)}
              band={stage ? [stage.tempMinC, stage.tempMaxC] : null}
              emptyText={traceEmpty}
              label="กราฟอุณหภูมิสด 5 นาทีล่าสุด"
            />
            <p className="text-xs text-muted">
              ถาดเพาะ #1 <span className="measured text-ink-2">{fmt(tel?.t1, 1) ?? 'ERR'}°</span>
              <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
              ด้านบน #2 <span className="measured text-ink-2">{fmt(tel?.t2, 1) ?? 'ERR'}°</span>
            </p>
          </Reading>

          <Reading label="ความชื้นสัมพัทธ์" value={fmt(tel?.hAvg, 1)} unit="%" chip={rhBadge}>
            <LiveTrace
              series={trace.map((p) => p.hAvg)}
              band={stage ? [stage.rhMinPct, stage.rhMaxPct] : null}
              emptyText={traceEmpty}
              label="กราฟความชื้นสด 5 นาทีล่าสุด"
            />
            <p className="text-xs text-muted">
              ถาดเพาะ #1 <span className="measured text-ink-2">{fmt(tel?.h1, 1) ?? 'ERR'}%</span>
              <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
              ด้านบน #2 <span className="measured text-ink-2">{fmt(tel?.h2, 1) ?? 'ERR'}%</span>
            </p>
          </Reading>

          <Reading label="VPD และเชื้อรา" value={fmt(tel?.vpdKpa, 2)} unit="kPa" chip={moldLabel}>
            <LiveTrace
              series={trace.map((p) => p.vpdKpa)}
              band={VPD_TARGET}
              emptyText={traceEmpty}
              label="กราฟ VPD สด 5 นาทีล่าสุด"
            />
            <p className="text-xs text-muted">
              จุดน้ำค้าง <span className="measured text-ink-2">{fmt(tel?.dewPointC, 1) ?? '--'} °C</span>
            </p>
          </Reading>

          {/* Water: the XKC-Y25-V reports only water / no water, so it is shown as that */}
          <div className="flex flex-col gap-4 p-5 xl:p-6">
            <div className="flex items-start justify-between gap-2">
              <h3 className="label">ถังน้ำสำรอง</h3>
              <span className={`chip ${waterPresent ? 'chip-ok' : 'chip-bad'}`}>
                {waterPresent ? 'พร้อมรดน้ำ' : 'ตัดปั๊มอัตโนมัติ'}
              </span>
            </div>
            <p
              className={`font-display text-[length:var(--text-reading)] font-medium leading-none tracking-[-0.03em] ${
                waterPresent ? 'text-ink' : 'text-bad'
              }`}
            >
              {waterPresent ? 'มีน้ำ' : 'น้ำหมด'}
            </p>
            <div className="well flex h-[72px] flex-col justify-center gap-0.5 px-3 text-xs">
              <span className="text-muted">เซนเซอร์ระดับน้ำ XKC-Y25-V</span>
              <span className="text-ink-2">
                {waterPresent ? 'ตรวจพบน้ำในถัง' : 'ไม่พบน้ำในถัง'}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">
                รดน้ำล่าสุด{' '}
                <span className="measured text-ink-2">
                  {formatThaiTime(overview.todayStats.lastWateredAt)}
                </span>
              </p>
              <button
                type="button"
                disabled={refilling}
                onClick={handleRefill}
                className="btn btn-sm min-h-10 sm:min-h-8"
              >
                {refilling ? 'กำลังบันทึก…' : 'บันทึกว่าเติมน้ำแล้ว'}
              </button>
            </div>
          </div>
        </div>
      </section>

          {overview.activeBatch ? (
            <BatchTimelineRail overview={overview} stageLogs={stageLogs} onGoToBatchTab={onGoToBatchTab} />
          ) : (
            <section className="panel p-6">
              <form onSubmit={handleStartBatch} className="space-y-5">
                <div className="space-y-1.5">
                  <h2 className="text-xl text-ink">พร้อมเริ่มรอบการปลูกต้นอ่อนทานตะวันใหม่</h2>
                  <p className="text-sm text-muted">
                    กรอกน้ำหนักเมล็ดแห้งเริ่มต้น (แนะนำ 120 ถึง 150 กรัมต่อถาด 50 ซม.) และเวลาแช่เมล็ด เพื่อเปิดไทม์ไลน์ 6 ขั้นตอนอัตโนมัติ
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
                  <label className="block">
                    <span className="label mb-1.5 block">น้ำหนักเมล็ดแห้ง (กรัม)</span>
                    <input
                      type="number"
                      name="seedWeightG"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      required
                      value={seedWeightG}
                      onChange={(e) => setSeedWeightG(e.target.value)}
                      className="measured min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:w-36 sm:text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="label mb-1.5 block">
                      เวลาแช่เมล็ด ({SOAK_MIN_HOURS} ถึง {SOAK_MAX_HOURS} ชม.)
                    </span>
                    <input
                      type="number"
                      name="soakHours"
                      inputMode="decimal"
                      min={SOAK_MIN_HOURS}
                      max={SOAK_MAX_HOURS}
                      step={0.5}
                      required
                      value={soakHours}
                      onChange={(e) => setSoakHours(e.target.value)}
                      className="measured min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:w-36 sm:text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="label mb-1.5 block">
                      เวลาบ่มมืด ({BLACKOUT_MIN_HOURS} ถึง {BLACKOUT_MAX_HOURS} ชม.)
                    </span>
                    <input
                      type="number"
                      name="blackoutHours"
                      inputMode="decimal"
                      min={BLACKOUT_MIN_HOURS}
                      max={BLACKOUT_MAX_HOURS}
                      step={0.5}
                      required
                      value={blackoutHours}
                      onChange={(e) => setBlackoutHours(e.target.value)}
                      className="measured min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:w-36 sm:text-sm"
                    />
                  </label>
                  <button type="submit" disabled={startingBatch} className="btn btn-primary min-h-11 w-full sm:min-h-10 sm:w-auto">
                    {startingBatch ? 'กำลังเริ่มรอบ…' : 'เริ่มรอบต้นอ่อนทานตะวัน'}
                  </button>
                </div>
              </form>
            </section>
          )}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">{controls}</div>
        <div className="min-w-0 xl:col-span-4">
          <section aria-labelledby="alerts-head" className="panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-4">
              <h2 id="alerts-head" className="text-lg text-ink">
                การแจ้งเตือนที่ยังไม่อ่าน{' '}
                <span className="measured text-muted">({overview.unreadAlerts.length})</span>
              </h2>
              {overview.unreadAlerts.length > 0 && (
                <button type="button" onClick={handleMarkAllRead} className="btn btn-sm min-h-10 sm:min-h-8">
                  อ่านทั้งหมดแล้ว
                </button>
              )}
            </div>

            {overview.unreadAlerts.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted">
                ไม่มีการแจ้งเตือนค้างอยู่ สภาพแวดล้อมและอุปกรณ์ทำงานปกติ
              </p>
            ) : (
              <ul className="divide-y divide-rule">
                {overview.unreadAlerts.map((a) => (
                  <li key={a.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:px-5">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={`chip ${
                            a.severity === 'critical' || a.severity === 'warning' ? 'chip-bad' : ''
                          }`}
                        >
                          {a.severity === 'critical'
                            ? 'วิกฤต'
                            : a.severity === 'warning'
                            ? 'เตือน'
                            : 'แจ้งข้อมูล'}
                        </span>
                        <span className="measured text-xs text-muted">
                          {formatThaiDateTime(a.created_at)}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-ink">{a.title}</p>
                      <p className="text-sm text-muted">{a.message}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleMarkRead(a.id)}
                      className="btn btn-sm min-h-10 w-full shrink-0 sm:min-h-8 sm:w-auto"
                    >
                      รับทราบ
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
