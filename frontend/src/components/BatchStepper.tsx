import { useState } from 'react';
import { Check, Clock, FileText, Scissors, Sparkles, XCircle } from 'lucide-react';
import { api } from '../api';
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
  badgeCls: string;
  title: string;
  subtitle: string | null;
}

export function BatchStepper({ overview, notes, stageLogs = [], onRefresh }: Props) {
  const batch = overview.activeBatch;
  const [busy, setBusy] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [yieldKg, setYieldKg] = useState('');
  const [harvestNotes, setHarvestNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (!batch) {
    return (
      <section className="surface-elevated rounded-2xl p-6 text-center text-sm text-muted">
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

  // Merge stageLogs + notes into a single chronological status stream
  const feedItems: TimelineEvent[] = [
    ...stageLogs.map((l) => ({
      id: `log-${l.id}`,
      at: l.occurred_at,
      badge: l.actor === 'user' ? 'ผู้ใช้' : 'ระบบ',
      badgeCls: l.actor === 'user' ? 'bg-accent-soft text-accent' : 'bg-ok-soft text-ok',
      title: `ขั้นตอนที่ ${l.stage_order}: ${l.action}`,
      subtitle: l.details,
    })),
    ...notes.map((n) => ({
      id: `note-${n.id}`,
      at: n.created_at,
      badge: n.category === 'water_refill' ? 'เติมน้ำ' : 'บันทึก',
      badgeCls:
        n.category === 'water_refill'
          ? 'bg-water-soft text-water'
          : 'bg-yellow-soft text-ink',
      title: n.note,
      subtitle: null,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left 7 Cols: Connected Vertical 6-Stage Status Timeline */}
      <section className="surface-elevated space-y-5 rounded-2xl p-5 sm:p-6 lg:col-span-7">
        <div className="flex flex-col gap-3 border-b border-rule pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              ไทม์ไลน์ขั้นตอนรอบที่ #{batch.batchNumber} (เมล็ดแห้ง {batch.seedWeightG} กรัม)
            </h2>
            <p className="mt-1 text-xs text-muted tabular-nums">
              รดน้ำล่าสุด:{' '}
              {overview.todayStats.lastWateredAt
                ? new Date(overview.todayStats.lastWateredAt).toLocaleString('th-TH', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })
                : 'ยังไม่มีการรดน้ำในรอบนี้'}
              {lightTarget > 0
                ? ` | แสง: ${lightTarget} ชม./วัน (เริ่ม ${String(lightStartHour).padStart(2, '0')}:00 น.)`
                : ' | ระยะบ่มมืด'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCancel(!showCancel)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill bg-danger-soft px-3.5 text-xs font-medium text-danger transition-colors hover:opacity-85"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            ยกเลิกรอบ (กรณีเสียหาย/ขึ้นรา)
          </button>
        </div>

        {errMsg && (
          <p className="rounded-2xl bg-danger-soft px-4 py-2.5 text-sm text-danger">
            {errMsg}
          </p>
        )}

        {showCancel && (
          <form onSubmit={handleCancel} className="space-y-3 rounded-2xl bg-danger-soft p-4">
            <p className="text-sm font-bold text-danger">
              ยืนยันการยกเลิกรอบการปลูก #{batch.batchNumber}
            </p>
            <input
              type="text"
              name="cancelReason"
              required
              placeholder="ระบุสาเหตุ เช่น พบเชื้อรากลางถาด…"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="h-10 w-full rounded-pill bg-paper-2 px-4 text-sm text-ink"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy}
                className="h-9 whitespace-nowrap rounded-pill bg-danger px-4 text-xs font-medium text-accent-ink"
              >
                ยืนยันยกเลิกรอบ
              </button>
              <button
                type="button"
                onClick={() => setShowCancel(false)}
                className="h-9 whitespace-nowrap rounded-pill bg-paper-2 px-4 text-xs font-medium text-ink"
              >
                ปิด
              </button>
            </div>
          </form>
        )}

        {/* Vertical Spine Stepper */}
        <ol className="relative space-y-4">
          {batch.allStages.map((s, idx) => {
            const done = s.stageOrder < batch.currentStageOrder;
            const active = s.stageOrder === batch.currentStageOrder;
            const isLastItem = idx === batch.allStages.length - 1;
            const completedLog = stageLogs.find(
              (l) => l.stage_order === s.stageOrder && l.action === 'stage_confirmed'
            );

            return (
              <li key={s.stageOrder} className="relative flex gap-4">
                {/* Vertical Spine Connector */}
                {!isLastItem && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-4 top-9 -bottom-4 w-0.5 ${
                      done ? 'bg-kmutt-orange' : 'bg-rule'
                    }`}
                  />
                )}

                {/* Node */}
                <span
                  className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-pill font-mono text-xs font-bold tabular-nums ${
                    done
                      ? 'bg-kmutt-orange text-accent-ink'
                      : active
                      ? 'bg-kmutt-yellow text-ink ring-4 ring-accent-soft'
                      : 'bg-paper-3 text-muted'
                  }`}
                >
                  {done ? <Check className="h-4 w-4" aria-hidden="true" /> : s.stageOrder}
                </span>

                {/* Stage Content */}
                <div
                  className={`min-w-0 flex-1 rounded-xl p-4 ${
                    active ? 'bg-yellow-soft' : done ? 'bg-paper-3' : 'bg-paper'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">
                      {s.stageOrder}. {s.nameTh}
                    </span>
                    <span
                      className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                        active
                          ? 'bg-accent text-accent-ink'
                          : done
                          ? 'bg-ok-soft text-ok'
                          : 'bg-paper-2 text-muted'
                      }`}
                    >
                      {done
                        ? 'เสร็จแล้ว'
                        : active
                        ? 'กำลังดำเนินการ'
                        : s.stageType === 'human'
                        ? 'งานผู้ใช้'
                        : 'อัตโนมัติ'}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-muted tabular-nums">
                    อุณหภูมิ {s.tempMinC} ถึง {s.tempMaxC}°C | ความชื้น {s.rhMinPct} ถึง{' '}
                    {s.rhMaxPct}% | แสง {s.lightHoursPerDay} ชม.
                    {completedLog &&
                      ` | ยืนยันเมื่อ ${new Date(completedLog.occurred_at).toLocaleString('th-TH', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}`}
                  </p>

                  {/* Expanded Active Controls Inline on the Spine */}
                  {active && curStage && (
                    <div className="mt-4 space-y-3 border-t border-rule pt-3">
                      {curStage.instructions_th && (
                        <p className="text-sm text-ink-2">{curStage.instructions_th}</p>
                      )}

                      {targetHours > 0 && (
                        <div className="space-y-2 py-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="inline-flex items-center gap-1 text-muted">
                              <Sparkles className="h-3.5 w-3.5 text-kmutt-orange" aria-hidden="true" />
                              เวลาสะสมในขั้นตอนนี้
                            </span>
                            <span className="font-mono font-bold text-ink tabular-nums">
                              {elapsedHours.toFixed(1)} / {targetHours} ชม. ({stagePct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-pill bg-paper-2">
                            <div
                              className="scale-bar-fill h-full w-full rounded-pill bg-kmutt-orange"
                              style={{ transform: `scaleX(${stagePct / 100})` }}
                            />
                          </div>
                        </div>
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
                            className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-pill bg-accent px-5 text-sm font-medium text-accent-ink transition-colors hover:opacity-90"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                            ยืนยันทำขั้นตอนนี้เสร็จแล้ว
                          </button>
                        </div>
                      )}

                      {curStage.stageType === 'auto' && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs text-ink tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                            ควบคุมอัตโนมัติ (กำหนด {curStage.durationHours + batch.stageExtendedHours}{' '}
                            ชม.)
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleExtend(12, false)}
                              className="h-9 whitespace-nowrap rounded-pill bg-paper-2 px-3.5 text-xs font-medium text-ink transition-colors hover:bg-paper"
                            >
                              ขยายเวลา +12 ชม.
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleExtend(0, true)}
                              className="h-9 whitespace-nowrap rounded-pill bg-accent px-3.5 text-xs font-medium text-accent-ink transition-colors hover:opacity-90"
                            >
                              พร้อมเก็บเกี่ยวก่อนกำหนด
                            </button>
                          </div>
                        </div>
                      )}

                      {isLastStage && (
                        <form onSubmit={handleHarvest} className="space-y-3">
                          <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                            <Scissors className="h-4 w-4 text-accent" aria-hidden="true" />
                            บันทึกน้ำหนักผลผลิตสดเพื่อปิดรอบการปลูก
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <label className="block text-xs">
                              <span className="mb-1 block text-muted">
                                น้ำหนักผลผลิตสด (กิโลกรัม)
                              </span>
                              <input
                                type="number"
                                name="yieldKg"
                                required
                                min={0.01}
                                max={10}
                                step="0.001"
                                placeholder="เช่น 0.560"
                                value={yieldKg}
                                onChange={(e) => setYieldKg(e.target.value)}
                                className="h-10 w-full rounded-pill bg-paper-2 px-3.5 font-mono text-sm text-ink tabular-nums"
                              />
                            </label>
                            <label className="block text-xs sm:col-span-2">
                              <span className="mb-1 block text-muted">
                                บันทึกเพิ่มเติมหลังเก็บเกี่ยว (ไม่บังคับ)
                              </span>
                              <input
                                type="text"
                                name="harvestNotes"
                                placeholder="เช่น ต้นกรอบ เปลือกหลุดดี…"
                                value={harvestNotes}
                                onChange={(e) => setHarvestNotes(e.target.value)}
                                className="h-10 w-full rounded-pill bg-paper-2 px-3.5 text-sm text-ink"
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <span className="text-xs text-ink-2 tabular-nums">
                              {previewRatio
                                ? `อัตราส่วนผลผลิต: ${previewRatio} เท่า (มาตรฐาน 3.5 ถึง 4.5 เท่า)`
                                : 'กรอกน้ำหนักเพื่อดูอัตราส่วนผลผลิต (Yield Ratio)'}
                            </span>
                            <button
                              type="submit"
                              disabled={busy}
                              className="h-10 whitespace-nowrap rounded-pill bg-accent px-5 text-sm font-medium text-accent-ink transition-colors hover:opacity-90"
                            >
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

      {/* Right 5 Cols: Live Chronological Status & Observation Stream */}
      <section className="surface-elevated flex flex-col gap-4 rounded-2xl p-5 sm:p-6 lg:col-span-5">
        <div>
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-ink">
            <FileText className="h-4 w-4 text-kmutt-orange" aria-hidden="true" />
            ไทม์ไลน์เหตุการณ์และบันทึกการสังเกตการณ์
          </h3>
          <p className="mt-1 text-xs text-muted">
            รวมประวัติการเปลี่ยนระยะ เติมน้ำ และบันทึกของคุณ (แสดงบนกราฟย้อนหลัง)
          </p>
        </div>

        <form onSubmit={handleAddNote} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            name="noteText"
            placeholder="จดบันทึก เช่น วันที่ 3 เปิดถาดครอบ ต้นสูง 4 ซม.…"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            className="h-10 flex-1 rounded-pill bg-paper px-4 text-sm text-ink"
          />
          <button
            type="submit"
            disabled={busy || !noteText.trim()}
            className="h-10 shrink-0 whitespace-nowrap rounded-pill bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:opacity-90"
          >
            เพิ่มบันทึก
          </button>
        </form>

        {feedItems.length === 0 ? (
          <div className="rounded-2xl bg-paper-3 p-5 text-center text-sm text-muted">
            ยังไม่มีบันทึกเหตุการณ์ในรอบนี้
          </div>
        ) : (
          <ol className="relative space-y-4 border-l-2 border-rule pl-4">
            {feedItems.map((item) => (
              <li key={item.id} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-pill bg-kmutt-orange"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`rounded-pill px-2 py-0.5 text-xs font-medium ${item.badgeCls}`}>
                    {item.badge}
                  </span>
                  <span className="font-mono text-xs text-muted tabular-nums">
                    {new Date(item.at).toLocaleString('th-TH', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
                <p className="mt-1 text-sm text-ink">{item.title}</p>
                {item.subtitle && <p className="mt-0.5 text-xs text-muted">{item.subtitle}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
