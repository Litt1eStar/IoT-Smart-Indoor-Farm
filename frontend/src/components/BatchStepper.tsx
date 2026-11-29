import { useEffect, useState } from 'react';
import { api } from '../api';
import {
  BLACKOUT_MAX_HOURS,
  BLACKOUT_MIN_HOURS,
  BLACKOUT_STAGE_KEY,
  SOAK_MAX_HOURS,
  SOAK_MIN_HOURS,
  SOAK_STAGE_KEY,
} from '../types';
import type { BatchNote, BatchStageLog, OverviewResponse } from '../types';

interface Props {
  overview: OverviewResponse;
  notes: BatchNote[];
  stageLogs?: BatchStageLog[];
  onRefresh: () => Promise<void>;
}

interface TimelineEvent {
  id: string;
  at: string;
  badge: string;
  /** who wrote the entry: a person (amber) or the system (cool) */
  who: 'person' | 'instrument';
  title: string;
  subtitle: string | null;
}

const fmtShort = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });

export function BatchStepper({ overview, notes, stageLogs = [], onRefresh }: Props) {
  const batch = overview.activeBatch;
  const [busy, setBusy] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [yieldKg, setYieldKg] = useState('');
  const [harvestNotes, setHarvestNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const soakTarget = batch?.currentStage
    ? batch.currentStage.durationHours + batch.stageExtendedHours
    : SOAK_MIN_HOURS;
  const [soakInput, setSoakInput] = useState(String(soakTarget));
  const blackoutTarget =
    batch?.currentStage?.stageKey === BLACKOUT_STAGE_KEY
      ? batch.currentStage.durationHours + batch.stageExtendedHours
      : batch?.plannedBlackoutHours ?? BLACKOUT_MAX_HOURS;
  const [blackoutInput, setBlackoutInput] = useState(String(blackoutTarget));

  // follow the stored value when it changes elsewhere (another tab, the start form)
  useEffect(() => {
    setSoakInput(String(soakTarget));
  }, [soakTarget]);

  useEffect(() => {
    setBlackoutInput(String(blackoutTarget));
  }, [blackoutTarget]);

  if (!batch) {
    return (
      <section className="panel p-6 text-center text-sm text-muted">
        ยังไม่มีรอบการปลูกที่กำลังทำงาน: สามารถเริ่มรอบใหม่ได้ในแท็บ "ภาพรวมและไทม์ไลน์"
      </section>
    );
  }

  const curStage = batch.currentStage;
  const isLastStage = batch.currentStageOrder >= batch.allStages.length;
  const previewRatio =
    yieldKg && Number(yieldKg) > 0
      ? ((Number(yieldKg) * 1000) / batch.seedWeightG).toFixed(2)
      : null;

  async function handleConfirm() {
    if (!batch) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await api.confirmBatchStage(batch.id);
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleExtend(hours: number, earlyHarvest = false) {
    if (!batch) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await api.extendBatchStage(batch.id, hours, earlyHarvest);
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetSoak(e: React.FormEvent) {
    e.preventDefault();
    if (!batch) return;
    const hours = Number(soakInput);
    if (!Number.isFinite(hours) || hours < SOAK_MIN_HOURS || hours > SOAK_MAX_HOURS) {
      setErrMsg(`กรุณากรอกเวลาแช่เมล็ด ${SOAK_MIN_HOURS} ถึง ${SOAK_MAX_HOURS} ชั่วโมง`);
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      await api.setSoakHours(batch.id, hours);
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetBlackout(e: React.FormEvent) {
    e.preventDefault();
    if (!batch) return;
    const hours = Number(blackoutInput);
    if (!Number.isFinite(hours) || hours < BLACKOUT_MIN_HOURS || hours > BLACKOUT_MAX_HOURS) {
      setErrMsg(`กรุณากรอกเวลาบ่มมืด ${BLACKOUT_MIN_HOURS} ถึง ${BLACKOUT_MAX_HOURS} ชั่วโมง`);
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      await api.setBlackoutHours(batch.id, hours);
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleHarvest(e: React.FormEvent) {
    e.preventDefault();
    if (!batch) return;
    const kg = Number(yieldKg);
    if (!Number.isFinite(kg) || kg <= 0) {
      setErrMsg('กรุณากรอกน้ำหนักผลผลิตสด (กิโลกรัม) ให้ถูกต้อง');
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      await api.harvestBatch(batch.id, kg, harvestNotes || undefined);
      setYieldKg('');
      setHarvestNotes('');
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!batch || !cancelReason.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await api.cancelBatch(batch.id, cancelReason.trim());
      setShowCancel(false);
      setCancelReason('');
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!batch || !noteText.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await api.addBatchNote(batch.id, noteText.trim());
      setNoteText('');
      await onRefresh();
    } catch (e: any) {
      setErrMsg(e.message || 'ไม่สามารถบันทึกเหตุการณ์ได้');
    } finally {
      setBusy(false);
    }
  }

  const lightTarget = curStage?.lightHoursPerDay || 0;
  const lightStartHour = curStage?.lightOnHour ?? 6;
  const targetHours = curStage ? curStage.durationHours + batch.stageExtendedHours : 0;
  const elapsedHours = Math.max(
    0,
    (Date.now() - new Date(batch.stageStartedAt).getTime()) / 3600000
  );
  const stagePct = targetHours > 0 ? Math.min(100, Math.round((elapsedHours / targetHours) * 100)) : 100;

  const overdue = targetHours > 0 && elapsedHours > targetHours;

  // Merge stageLogs + notes into a single chronological record
  const feedItems: TimelineEvent[] = [
    ...stageLogs.map((l) => ({
      id: `log-${l.id}`,
      at: l.occurred_at,
      badge: l.actor === 'user' ? 'ผู้ใช้' : 'ระบบ',
      who: (l.actor === 'user' ? 'person' : 'instrument') as TimelineEvent['who'],
      title: `ขั้นตอนที่ ${l.stage_order}: ${l.action}`,
      subtitle: l.details,
    })),
    ...notes.map((n) => ({
      id: `note-${n.id}`,
      at: n.created_at,
      badge: n.category === 'water_refill' ? 'เติมน้ำ' : 'บันทึก',
      who: 'person' as const,
      title: n.note,
      subtitle: null,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-12">
      {/* The stages and what to do now */}
      <section aria-labelledby="stepper-head" className="panel min-w-0 xl:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-5 sm:px-6">
          <div className="space-y-1.5">
            <h2 id="stepper-head" className="text-2xl text-ink">
              ขั้นตอนรอบที่ <span className="measured">#{batch.batchNumber}</span>
            </h2>
            <p className="text-sm text-muted">
              เมล็ดแห้ง <span className="measured text-ink-2">{batch.seedWeightG}</span> กรัม
              <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
              รดน้ำล่าสุด{' '}
              <span className="text-ink-2">
                {overview.todayStats.lastWateredAt
                  ? fmtShort(overview.todayStats.lastWateredAt)
                  : 'ยังไม่มีการรดน้ำในรอบนี้'}
              </span>
              <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
              {lightTarget > 0 ? (
                <>
                  แสง <span className="measured text-ink-2">{lightTarget}</span> ชม./วัน เริ่ม{' '}
                  <span className="measured text-ink-2">{String(lightStartHour).padStart(2, '0')}:00</span> น.
                </>
              ) : (
                'ระยะบ่มมืด'
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCancel(!showCancel)}
            aria-expanded={showCancel}
            className="btn btn-sm min-h-10 w-full shrink-0 text-bad sm:min-h-8 sm:w-auto"
          >
            ยกเลิกรอบ (กรณีเสียหาย/ขึ้นรา)
          </button>
        </div>

        {errMsg && (
          <p role="alert" className="border-b border-rule bg-bad-soft px-6 py-3 text-sm text-bad">
            {errMsg}
          </p>
        )}

        {showCancel && (
          <form onSubmit={handleCancel} className="space-y-3 border-b border-rule bg-bad-soft px-6 py-4">
            <p className="text-sm font-medium text-bad">
              ยืนยันการยกเลิกรอบการปลูก <span className="measured">#{batch.batchNumber}</span>
            </p>
            <label className="block">
              <span className="visually-hidden">สาเหตุที่ยกเลิกรอบ</span>
              <input
                type="text"
                name="cancelReason"
                required
                placeholder="ระบุสาเหตุ เช่น พบเชื้อรากลางถาด…"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:text-sm"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy}
                className="btn btn-sm min-h-10 flex-1 border-bad bg-bad text-paper-3 hover:!bg-bad sm:min-h-8 sm:flex-none"
              >
                ยืนยันยกเลิกรอบ
              </button>
              <button type="button" onClick={() => setShowCancel(false)} className="btn btn-sm min-h-10 sm:min-h-8">
                ปิด
              </button>
            </div>
          </form>
        )}

        <ol className="relative px-3 py-4 sm:px-4">
          <span
            className="absolute bottom-10 top-10 w-px bg-rule-2 left-[calc(0.75rem+1.25rem)] sm:left-[calc(1rem+1.25rem)]"
            aria-hidden="true"
          />
          {batch.allStages.map((s) => {
            const done = s.stageOrder < batch.currentStageOrder;
            const active = s.stageOrder === batch.currentStageOrder;
            const completedLog = stageLogs.find(
              (l) => l.stage_order === s.stageOrder && l.action === 'stage_confirmed'
            );

            return (
              <li key={s.stageOrder} className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 py-2">
                <span
                  className={`measured relative z-[1] mx-auto mt-2 flex h-8 w-8 items-center justify-center rounded-pill border text-sm ${
                    active
                      ? 'border-accent bg-accent text-accent-ink'
                      : done
                      ? 'border-rule-2 bg-paper-3 text-ok'
                      : 'border-rule-2 bg-paper-2 text-muted'
                  }`}
                >
                  {done ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-label="เสร็จแล้ว">
                      <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    s.stageOrder
                  )}
                </span>

                <div className={`min-w-0 rounded-pill px-3 py-2.5 ${active ? 'bg-paper' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`text-base ${active ? 'font-medium text-ink' : done ? 'text-ink-2' : 'text-muted'}`}>
                      {s.nameTh}
                    </span>
                    <span
                      className={`chip ${
                        active
                          ? overdue
                            ? 'chip-bad'
                            : 'chip-person'
                          : done
                          ? 'chip-ok'
                          : s.stageType === 'human'
                          ? 'chip-person'
                          : 'chip-instrument'
                      }`}
                    >
                      {done
                        ? 'เสร็จแล้ว'
                        : active
                        ? overdue
                          ? 'เลยเวลาแล้ว'
                          : 'กำลังดำเนินการ'
                        : s.stageType === 'human'
                        ? 'งานผู้ใช้'
                        : 'อัตโนมัติ'}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-muted">
                    อุณหภูมิ <span className="measured">{s.tempMinC}</span> ถึง{' '}
                    <span className="measured">{s.tempMaxC}</span>°C
                    <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
                    ความชื้น <span className="measured">{s.rhMinPct}</span> ถึง{' '}
                    <span className="measured">{s.rhMaxPct}</span>%
                    <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
                    แสง <span className="measured">{s.lightHoursPerDay}</span> ชม.
                    {active && s.stageKey === SOAK_STAGE_KEY && (
                      <>
                        <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
                        แช่ <span className="measured">{targetHours}</span> ชม.
                      </>
                    )}
                    {active && s.stageKey === BLACKOUT_STAGE_KEY && (
                      <>
                        <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
                        บ่มมืด <span className="measured">{targetHours}</span> ชม.
                      </>
                    )}
                    {completedLog && (
                      <>
                        <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
                        ยืนยันเมื่อ <span className="text-ink-2">{fmtShort(completedLog.occurred_at)}</span>
                      </>
                    )}
                  </p>

                  {active && curStage && (
                    <div className="mt-4 space-y-4 border-t border-rule pt-4">
                      {curStage.instructions_th && (
                        <p className="text-sm text-ink-2">{curStage.instructions_th}</p>
                      )}

                      {targetHours > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-baseline justify-between text-xs">
                            <span className="text-muted">เวลาสะสมในขั้นตอนนี้</span>
                            <span className="text-ink">
                              <span className="measured">
                                {elapsedHours.toFixed(1)} / {targetHours}
                              </span>{' '}
                              ชม. (<span className="measured">{stagePct}%</span>)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-pill bg-paper-3">
                            <div
                              className={`scale-bar-fill h-full w-full ${overdue ? 'bg-bad' : 'bg-accent'}`}
                              style={{ transform: `scaleX(${stagePct / 100})` }}
                            />
                          </div>
                        </div>
                      )}

                      {curStage.stageKey === SOAK_STAGE_KEY && (
                        <form
                          onSubmit={handleSetSoak}
                          className="flex flex-wrap items-end justify-between gap-3 rounded-pill border border-rule px-3 py-3"
                        >
                          <label className="block">
                            <span className="label mb-1.5 block">
                              เวลาแช่เมล็ด ({SOAK_MIN_HOURS} ถึง {SOAK_MAX_HOURS} ชม.)
                            </span>
                            <span className="flex items-center gap-2">
                              <input
                                type="number"
                                name="soakHours"
                                inputMode="decimal"
                                min={SOAK_MIN_HOURS}
                                max={SOAK_MAX_HOURS}
                                step={0.5}
                                required
                                value={soakInput}
                                onChange={(e) => setSoakInput(e.target.value)}
                                className="measured min-h-11 w-28 rounded-pill px-3 text-base sm:h-9 sm:min-h-0 sm:w-24 sm:text-sm"
                              />
                              <span className="text-sm text-muted">ชั่วโมง</span>
                            </span>
                          </label>
                          <button
                            type="submit"
                            disabled={busy || Number(soakInput) === soakTarget}
                            className="btn btn-sm min-h-10 w-full sm:min-h-8 sm:w-auto"
                          >
                            บันทึกเวลาแช่
                          </button>
                        </form>
                      )}

                      {curStage.stageType === 'human' && !isLastStage && (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-xs text-ink-2">
                            เมื่อดำเนินการเสร็จแล้ว กดยืนยันเพื่อเข้าสู่ขั้นตอนถัดไป
                          </p>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleConfirm}
                            className="btn btn-primary min-h-11 w-full shrink-0 sm:min-h-10 sm:w-auto"
                          >
                            ยืนยันทำขั้นตอนนี้เสร็จแล้ว
                          </button>
                        </div>
                      )}

                      {curStage.stageKey === BLACKOUT_STAGE_KEY && (
                        <form
                          onSubmit={handleSetBlackout}
                          className="flex flex-wrap items-end justify-between gap-3 rounded-pill border border-rule px-3 py-3"
                        >
                          <label className="block">
                            <span className="label mb-1.5 block">
                              เวลาบ่มมืด ({BLACKOUT_MIN_HOURS} ถึง {BLACKOUT_MAX_HOURS} ชม.)
                            </span>
                            <span className="flex items-center gap-2">
                              <input
                                type="number"
                                name="blackoutHours"
                                inputMode="decimal"
                                min={BLACKOUT_MIN_HOURS}
                                max={BLACKOUT_MAX_HOURS}
                                step={0.5}
                                required
                                value={blackoutInput}
                                onChange={(e) => setBlackoutInput(e.target.value)}
                                className="measured min-h-11 w-28 rounded-pill px-3 text-base sm:h-9 sm:min-h-0 sm:w-24 sm:text-sm"
                              />
                              <span className="text-sm text-muted">ชั่วโมง</span>
                            </span>
                          </label>
                          <button
                            type="submit"
                            disabled={busy || Number(blackoutInput) === blackoutTarget}
                            className="btn btn-sm min-h-10 w-full sm:min-h-8 sm:w-auto"
                          >
                            บันทึกเวลาบ่มมืด
                          </button>
                        </form>
                      )}

                      {curStage.stageType === 'auto' && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-ink-2">
                            ควบคุมอัตโนมัติ (กำหนด{' '}
                            <span className="measured">{curStage.durationHours + batch.stageExtendedHours}</span> ชม.)
                          </span>
                          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleExtend(12, false)}
                              className="btn btn-sm min-h-10 flex-1 sm:min-h-8 sm:flex-none"
                            >
                              ขยายเวลา +12 ชม.
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleExtend(0, true)}
                              className="btn btn-sm btn-on-person min-h-10 flex-1 sm:min-h-8 sm:flex-none"
                            >
                              พร้อมเก็บเกี่ยวก่อนกำหนด
                            </button>
                          </div>
                        </div>
                      )}

                      {isLastStage && (
                        <form onSubmit={handleHarvest} className="space-y-3">
                          <p className="text-sm font-medium text-ink">
                            บันทึกน้ำหนักผลผลิตสดเพื่อปิดรอบการปลูก
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <label className="block">
                              <span className="label mb-1.5 block">น้ำหนักผลผลิตสด (กิโลกรัม)</span>
                              <input
                                type="number"
                                name="yieldKg"
                                inputMode="decimal"
                                required
                                min={0.01}
                                max={10}
                                step="0.001"
                                placeholder="เช่น 0.560"
                                value={yieldKg}
                                onChange={(e) => setYieldKg(e.target.value)}
                                className="measured min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:text-sm"
                              />
                            </label>
                            <label className="block sm:col-span-2">
                              <span className="label mb-1.5 block">บันทึกเพิ่มเติมหลังเก็บเกี่ยว (ไม่บังคับ)</span>
                              <input
                                type="text"
                                name="harvestNotes"
                                placeholder="เช่น ต้นกรอบ เปลือกหลุดดี…"
                                value={harvestNotes}
                                onChange={(e) => setHarvestNotes(e.target.value)}
                                className="min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:text-sm"
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <span className="text-xs text-ink-2">
                              {previewRatio ? (
                                <>
                                  อัตราส่วนผลผลิต <span className="measured text-ink">{previewRatio}</span> เท่า
                                  (มาตรฐาน 3.5 ถึง 4.5 เท่า)
                                </>
                              ) : (
                                'กรอกน้ำหนักเพื่อดูอัตราส่วนผลผลิต (Yield Ratio)'
                              )}
                            </span>
                            <button type="submit" disabled={busy} className="btn btn-primary min-h-11 w-full sm:min-h-10 sm:w-auto">
                              บันทึกผลผลิตและปิดรอบ
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* The record: stage changes, refills and notes, newest first */}
      <section aria-labelledby="record-head" className="panel flex min-w-0 flex-col xl:col-span-5">
        <div className="space-y-1 border-b border-rule px-5 py-5">
          <h2 id="record-head" className="text-lg text-ink">
            บันทึกเหตุการณ์และการสังเกตการณ์
          </h2>
          <p className="text-xs text-muted">
            รวมประวัติการเปลี่ยนระยะ เติมน้ำ และบันทึกของคุณ (แสดงบนกราฟย้อนหลัง)
          </p>
        </div>

        <form onSubmit={handleAddNote} className="flex flex-col gap-2 border-b border-rule px-5 py-4 sm:flex-row">
          <label className="flex-1">
            <span className="visually-hidden">บันทึกการสังเกตการณ์</span>
            <input
              type="text"
              name="noteText"
              placeholder="จดบันทึก เช่น วันที่ 3 เปิดถาดครอบ ต้นสูง 4 ซม.…"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              className="min-h-11 w-full rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:text-sm"
            />
          </label>
          <button type="submit" disabled={busy || !noteText.trim()} className="btn min-h-11 w-full shrink-0 sm:min-h-10 sm:w-auto">
            เพิ่มบันทึก
          </button>
        </form>

        {feedItems.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">ยังไม่มีบันทึกเหตุการณ์ในรอบนี้</p>
        ) : (
          <ol className="relative mx-5 my-4 border-l border-rule-2">
            {feedItems.map((item) => (
              <li key={item.id} className="relative space-y-1 py-3 pl-5">
                <span
                  aria-hidden="true"
                  className={`absolute -left-px top-4 h-4 w-0.5 ${item.who === 'person' ? 'bg-accent' : 'bg-cool'}`}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`chip ${item.who === 'person' ? 'chip-person' : 'chip-instrument'}`}>
                    {item.badge}
                  </span>
                  <span className="measured text-xs text-muted">{fmtShort(item.at)}</span>
                </div>
                <p className="text-sm text-ink">{item.title}</p>
                {item.subtitle && <p className="text-xs text-muted">{item.subtitle}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
