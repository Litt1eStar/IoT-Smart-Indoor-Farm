import { useEffect, useMemo, useState } from 'react';
import { BLACKOUT_STAGE_KEY } from '../types';
import type { BatchStageLog, OverviewResponse, PlantStageConfig } from '../types';

interface Props {
  overview: OverviewResponse;
  stageLogs: BatchStageLog[];
  onGoToBatchTab: () => void;
}

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

type SegState = 'done' | 'active' | 'next';

interface Segment {
  stage: PlantStageConfig;
  start: number;
  /** when the recipe says the stage ends */
  plannedEnd: number;
  /** what the program draws: the planned end, or now when the stage runs over */
  end: number;
  state: SegState;
  overdue: boolean;
}

/**
 * Lay the six stages on real clock time: finished stages from their logged
 * starts, the current one from when it began, the rest at their recipe length.
 */
function buildProgram(
  batch: NonNullable<OverviewResponse['activeBatch']>,
  stageLogs: BatchStageLog[],
  now: number
): Segment[] {
  const stages = [...batch.allStages].sort((a, b) => a.stageOrder - b.stageOrder);
  const logged = new Map<number, number>();
  for (const log of stageLogs) {
    if (log.action !== 'started') continue;
    const at = new Date(log.occurred_at).getTime();
    const prev = logged.get(log.stage_order);
    if (Number.isFinite(at) && (prev === undefined || at < prev)) logged.set(log.stage_order, at);
  }

  const startedAt = new Date(batch.startedAt).getTime();
  const stageStartedAt = new Date(batch.stageStartedAt).getTime();
  const cur = batch.currentStageOrder;

  // starts of finished stages and the current one
  const starts: number[] = [];
  stages.forEach((s, i) => {
    if (s.stageOrder === cur) starts[i] = stageStartedAt;
    else if (s.stageOrder < cur) {
      const fromLog = logged.get(s.stageOrder);
      starts[i] =
        fromLog ?? (i === 0 ? startedAt : starts[i - 1] + stages[i - 1].durationHours * HOUR);
    }
  });

  const segs: Segment[] = [];
  stages.forEach((s, i) => {
    if (s.stageOrder < cur) {
      const start = starts[i];
      const end = starts[i + 1] ?? start + s.durationHours * HOUR;
      segs.push({ stage: s, start, plannedEnd: start + s.durationHours * HOUR, end, state: 'done', overdue: false });
    } else if (s.stageOrder === cur) {
      const start = starts[i];
      const plannedEnd = start + (s.durationHours + batch.stageExtendedHours) * HOUR;
      const overdue = now > plannedEnd;
      segs.push({ stage: s, start, plannedEnd, end: overdue ? now : plannedEnd, state: 'active', overdue });
    } else {
      const start = segs.length ? segs[segs.length - 1].end : startedAt;
      const hours =
        s.stageKey === BLACKOUT_STAGE_KEY &&
        batch.plannedBlackoutHours !== null &&
        batch.plannedBlackoutHours !== undefined
          ? batch.plannedBlackoutHours
          : s.durationHours;
      const end = start + hours * HOUR;
      segs.push({ stage: s, start, plannedEnd: end, end, state: 'next', overdue: false });
    }
  });
  return segs;
}

function isLit(stage: PlantStageConfig, hour: number): boolean {
  if (stage.lightHoursPerDay <= 0) return false;
  return (hour - stage.lightOnHour + 24) % 24 < stage.lightHoursPerDay;
}

function isWatering(seg: Segment, hour: number, t: number): boolean {
  const s = seg.stage;
  if (s.stageType !== 'auto' || !s.wateringHours.includes(hour)) return false;
  // the recipe stops watering for the last hours before harvest
  if (s.preHarvestDryHours > 0 && t >= seg.end - s.preHarvestDryHours * HOUR) return false;
  return true;
}

const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;

function fmtDateTime(ms: number): string {
  return new Date(ms).toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function BatchTimelineRail({ overview, stageLogs, onGoToBatchTab }: Props) {
  const batch = overview.activeBatch;
  const [selectedOrder, setSelectedOrder] = useState<number>(batch?.currentStageOrder ?? 1);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (batch?.currentStageOrder) setSelectedOrder(batch.currentStageOrder);
  }, [batch?.currentStageOrder]);

  // the "now" hour moves on its own; a minute is fine enough for an hour grid
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => window.clearInterval(t);
  }, []);

  const segs = useMemo(
    () => (batch ? buildProgram(batch, stageLogs, now) : []),
    [batch, stageLogs, now]
  );

  if (!batch || segs.length === 0) return null;

  const startedAt = new Date(batch.startedAt).getTime();
  const daysSinceStart = Math.max(1, Math.floor((now - startedAt) / DAY) + 1);
  const programEnd = segs[segs.length - 1].end;
  const expectedHarvestDate = new Date(programEnd).toLocaleDateString('th-TH', { dateStyle: 'medium' });

  const day0 = new Date(startedAt);
  day0.setHours(0, 0, 0, 0);
  const nDays = Math.max(1, Math.ceil((programEnd - day0.getTime()) / DAY));

  const segAt = (t: number) => segs.find((s) => t >= s.start && t < s.end) ?? null;

  const active = segs.find((s) => s.state === 'active') ?? null;
  const selected = segs.find((s) => s.stage.stageOrder === selectedOrder) ?? active ?? segs[0];
  const sel = selected.stage;

  const targetHours = active ? active.stage.durationHours + batch.stageExtendedHours : 0;
  const elapsedHours = active ? Math.max(0, (now - active.start) / HOUR) : 0;
  const activeStagePct =
    targetHours > 0 ? Math.min(100, Math.round((elapsedHours / targetHours) * 100)) : 100;

  const stateChip = (seg: Segment) =>
    seg.state === 'active' ? (
      <span className={`chip ${seg.overdue ? 'chip-bad' : 'chip-person'}`}>
        {seg.overdue ? 'เลยเวลาแล้ว' : `กำลังทำ ${activeStagePct}%`}
      </span>
    ) : seg.state === 'done' ? (
      <span className="chip chip-ok">สำเร็จแล้ว</span>
    ) : (
      <span className={`chip ${seg.stage.stageType === 'human' ? 'chip-person' : 'chip-instrument'}`}>
        {seg.stage.stageType === 'human' ? 'คนทำ' : 'อัตโนมัติ'}
      </span>
    );

  return (
    <section aria-labelledby="batch-trail-head" className="panel">
      {/* Batch header */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-5 sm:px-6">
        <div className="space-y-1.5">
          <h2 id="batch-trail-head" className="text-2xl text-ink">
            โปรแกรมการปลูก รอบที่ <span className="measured">#{batch.batchNumber}</span>
          </h2>
          <p className="text-sm text-muted">
            วันที่ <span className="measured text-ink-2">{daysSinceStart}</span> ของรอบ
            <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
            เมล็ดแห้ง <span className="measured text-ink-2">{batch.seedWeightG}</span> กรัม
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="label">คาดว่าจะเก็บเกี่ยว</p>
          <p className="text-base text-ink">{expectedHarvestDate}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[17rem_minmax(0,1fr)_20rem]">
        {/* 1. The six stages */}
        <ol
          className="grid grid-cols-1 gap-1 border-b border-rule p-3 sm:grid-cols-2 lg:grid-cols-3 xl:block xl:border-b-0 xl:border-r"
          aria-label="ขั้นตอนทั้ง 6 ของรอบ"
        >
          {segs.map((seg) => {
            const s = seg.stage;
            const isSel = s.stageOrder === sel.stageOrder;
            return (
              <li key={s.stageOrder}>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(s.stageOrder)}
                  aria-pressed={isSel}
                  className={`grid min-h-11 w-full grid-cols-[2rem_minmax(0,1fr)] items-start gap-3 rounded-pill px-2 py-2.5 text-left transition-colors ${
                    isSel ? 'bg-paper' : 'hover:bg-paper'
                  }`}
                >
                  <span
                    className={`measured flex h-7 w-7 items-center justify-center rounded-pill border text-xs ${
                      seg.state === 'active'
                        ? 'border-accent bg-accent text-accent-ink'
                        : seg.state === 'done'
                        ? 'border-rule-2 bg-paper-3 text-ok'
                        : 'border-rule-2 bg-paper-2 text-muted'
                    }`}
                  >
                    {seg.state === 'done' ? (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-label="เสร็จแล้ว">
                        <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : (
                      s.stageOrder
                    )}
                  </span>
                  <span className="min-w-0 space-y-1">
                    <span
                      className={`block text-sm leading-snug ${
                        seg.state === 'active' ? 'font-medium text-ink' : seg.state === 'done' ? 'text-ink-2' : 'text-muted'
                      }`}
                    >
                      {s.nameTh}
                    </span>
                    <span className="flex items-center gap-2">
                      {stateChip(seg)}
                      <span className="text-xs text-muted">
                        <span className="measured">
                          {seg.state === 'active'
                            ? s.durationHours + batch.stageExtendedHours
                            : s.stageKey === BLACKOUT_STAGE_KEY &&
                              batch.plannedBlackoutHours !== null &&
                              batch.plannedBlackoutHours !== undefined
                            ? batch.plannedBlackoutHours
                            : s.durationHours}
                        </span>{' '}
                        ชม.
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {/* 2. The program: every hour of the batch, day by day */}
        <div className="min-w-0 border-b border-rule p-4 sm:p-5 xl:border-b-0 xl:border-r">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base text-ink">ตารางแสงและการรดน้ำรายชั่วโมง</h3>
            <p className="text-xs text-muted">คลิกขั้นตอนเพื่อดูช่วงเวลาของขั้นตอนนั้น</p>
          </div>

          <div className="-mx-1 overflow-x-auto px-1 pb-1">
            <div
              className="program grid min-w-[30rem] gap-[3px] sm:min-w-0"
              style={{ gridTemplateColumns: '4.75rem repeat(24, minmax(0, 1fr))' }}
              role="img"
              aria-label={`ตารางโปรแกรม ${nDays} วัน: ช่วงมืด ช่วงเปิดไฟ เวลารดน้ำ และเวลาปัจจุบัน`}
            >
              {/* hour ruler */}
              <span />
              {Array.from({ length: 24 }, (_, h) => (
                <span key={`h${h}`} className="measured text-[10px] leading-4 text-muted">
                  {h % 6 === 0 ? String(h).padStart(2, '0') : ''}
                </span>
              ))}

              {Array.from({ length: nDays }, (_, d) => {
                const dayStart = day0.getTime() + d * DAY;
                const isToday = now >= dayStart && now < dayStart + DAY;
                return [
                  <span
                    key={`d${d}`}
                    className={`flex items-center gap-1.5 pr-1 text-xs leading-none ${isToday ? 'font-medium text-ink' : 'text-muted'}`}
                  >
                    <span>
                      วันที่ <span className="measured">{d + 1}</span>
                    </span>
                  </span>,
                  ...Array.from({ length: 24 }, (_, h) => {
                    const t = dayStart + h * HOUR;
                    const seg = segAt(t + HOUR / 2);
                    if (!seg) return <span key={`c${d}-${h}`} className="program-cell program-cell--out" />;
                    const lit = isLit(seg.stage, h);
                    const water = isWatering(seg, h, t);
                    const isNow = now >= t && now < t + HOUR;
                    const stageStart = seg.start >= t && seg.start < t + HOUR;
                    const late = seg.overdue && t + HOUR / 2 >= seg.plannedEnd;
                    const dim = seg.stage.stageOrder !== sel.stageOrder;
                    return (
                      <span
                        key={`c${d}-${h}`}
                        onClick={() => setSelectedOrder(seg.stage.stageOrder)}
                        className={[
                          'program-cell',
                          lit ? 'program-cell--lit' : 'program-cell--dark',
                          dim ? 'program-cell--dim' : '',
                          isNow ? 'program-cell--now' : '',
                          late ? 'program-cell--late' : '',
                          stageStart
                            ? seg.stage.stageType === 'human'
                              ? 'program-cell--start-person'
                              : 'program-cell--start-instrument'
                            : '',
                        ].join(' ')}
                      >
                        {water && <span className="program-water" />}
                      </span>
                    );
                  }),
                ];
              })}
            </div>
          </div>

          {/* legend */}
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
            <li className="flex items-center gap-1.5">
              <span className="program-cell program-cell--dark inline-block h-3 w-4" aria-hidden="true" /> มืด
            </li>
            <li className="flex items-center gap-1.5">
              <span className="program-cell program-cell--lit inline-block h-3 w-4" aria-hidden="true" /> ไฟปลูกพืชเปิด
            </li>
            <li className="flex items-center gap-1.5">
              <span className="program-cell program-cell--dark relative inline-block h-3 w-4" aria-hidden="true">
                <span className="program-water" />
              </span>
              รดน้ำ
            </li>
            <li className="flex items-center gap-1.5">
              <span className="program-cell program-cell--dark program-cell--now inline-block h-3 w-4" aria-hidden="true" /> ตอนนี้
            </li>
            <li className="flex items-center gap-1.5">
              <span className="program-cell program-cell--dark program-cell--late inline-block h-3 w-4" aria-hidden="true" /> เลยเวลาที่กำหนด
            </li>
            <li className="flex items-center gap-1.5">
              <span className="program-cell program-cell--dark program-cell--start-person inline-block h-3 w-4" aria-hidden="true" />
              <span className="program-cell program-cell--dark program-cell--start-instrument inline-block h-3 w-4" aria-hidden="true" />
              เริ่มขั้นตอน คนทำ / อัตโนมัติ
            </li>
          </ul>
        </div>

        {/* 3. The selected stage */}
        <div className="space-y-4 p-5">
          <div className="space-y-2">
            <h3 className="text-xl text-ink">
              <span className="measured text-muted">{sel.stageOrder}.</span> {sel.nameTh}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {stateChip(selected)}
              <span className="text-xs text-muted">
                {sel.stageType === 'human' ? 'งานที่ผู้ใช้ต้องยืนยัน' : 'ระบบควบคุมอัตโนมัติ'}
              </span>
            </div>
          </div>

          <p className="text-xs text-muted">
            {selected.state === 'next' ? 'เริ่มประมาณ' : 'เริ่ม'}{' '}
            <span className="text-ink-2">{fmtDateTime(selected.start)}</span>
            <br />
            {selected.state === 'done' ? 'สิ้นสุด' : 'กำหนดสิ้นสุด'}{' '}
            <span className="text-ink-2">
              {fmtDateTime(selected.state === 'done' ? selected.end : selected.plannedEnd)}
            </span>
          </p>

          {sel.instructions_th && <p className="text-sm text-ink-2">{sel.instructions_th}</p>}

          <dl className="panels grid-cols-2">
            <div className="px-3 py-2.5">
              <dt className="text-xs text-muted">อุณหภูมิ</dt>
              <dd className="text-sm text-ink">
                <span className="measured">{sel.tempMinC}</span> ถึง <span className="measured">{sel.tempMaxC}</span> °C
              </dd>
            </div>
            <div className="px-3 py-2.5">
              <dt className="text-xs text-muted">ความชื้น</dt>
              <dd className="text-sm text-ink">
                <span className="measured">{sel.rhMinPct}</span> ถึง <span className="measured">{sel.rhMaxPct}</span>%
              </dd>
            </div>
            <div className="px-3 py-2.5">
              <dt className="text-xs text-muted">แสง</dt>
              <dd className="text-sm text-ink">
                {sel.lightHoursPerDay > 0 ? (
                  <>
                    <span className="measured">{sel.lightHoursPerDay}</span> ชม./วัน{' '}
                    <span className="block text-xs text-muted">
                      <span className="measured">{hh(sel.lightOnHour)}</span> ถึง{' '}
                      <span className="measured">{hh(sel.lightOnHour + sel.lightHoursPerDay)}</span>
                    </span>
                  </>
                ) : (
                  'มืดทั้งวัน'
                )}
              </dd>
            </div>
            <div className="px-3 py-2.5">
              <dt className="text-xs text-muted">รดน้ำ</dt>
              <dd className="text-sm text-ink">
                {sel.wateringPulsesPerDay > 0 ? (
                  <>
                    <span className="measured">{sel.wateringPulsesPerDay}</span> ครั้ง/วัน
                    <span className="block text-xs text-muted">
                      <span className="measured">{sel.wateringHours.map(hh).join(', ')}</span>, ครั้งละ{' '}
                      <span className="measured">{sel.wateringDurationMs / 1000}</span> วินาที
                    </span>
                  </>
                ) : (
                  'ไม่รดน้ำ'
                )}
              </dd>
            </div>
          </dl>

          {sel.preHarvestDryHours > 0 && sel.wateringPulsesPerDay > 0 && (
            <p className="text-xs text-muted">
              หยุดรดน้ำ <span className="measured">{sel.preHarvestDryHours}</span> ชม. ก่อนเก็บเกี่ยว
            </p>
          )}

          {selected.state === 'active' && targetHours > 0 && (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-muted">ความคืบหน้าเวลา</span>
                <span className="text-ink">
                  <span className="measured">
                    {elapsedHours.toFixed(1)} / {targetHours}
                  </span>{' '}
                  ชม.
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-pill bg-paper-3">
                <div
                  className={`scale-bar-fill h-full w-full ${selected.overdue ? 'bg-bad' : 'bg-accent'}`}
                  style={{ transform: `scaleX(${activeStagePct / 100})` }}
                />
              </div>
            </div>
          )}

          {selected.state === 'active' && (
            <button type="button" onClick={onGoToBatchTab} className="btn btn-primary min-h-11 w-full">
              จัดการขั้นตอนและบันทึกเหตุการณ์
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
