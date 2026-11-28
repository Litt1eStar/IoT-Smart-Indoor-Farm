import { useState } from 'react';
import { Check, Clock, FileText, Scissors, XCircle } from 'lucide-react';
import { api } from '../api';
import type { BatchNote, OverviewResponse } from '../types';

interface Props {
  overview: OverviewResponse;
  notes: BatchNote[];
  onRefresh: () => Promise<void>;
}

export function BatchStepper({ overview, notes, onRefresh }: Props) {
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
      <section className="rounded-lg border border-rule bg-surface p-6 text-center text-sm text-muted">
        ยังไม่มีรอบการปลูกที่กำลังทำงาน: สามารถเริ่มรอบใหม่ได้ในแท็บ "ภาพรวมและสั่งงาน"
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
    try {
      await api.addBatchNote(batch.id, noteText.trim());
      setNoteText('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  const lightTarget = curStage?.lightHoursPerDay || 0;
  const lightPct = lightTarget > 0 ? Math.min(100, Math.round((overview.todayStats.lightOnEventsToday / 1) * 100)) : 0;

  return (
    <section className="rounded-lg border border-rule bg-surface p-5 space-y-6">
      <div className="flex flex-col gap-3 border-b border-rule pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-ink">
            ไทม์ไลน์ขั้นตอนรอบที่ #{batch.batchNumber} (เมล็ดแห้ง {batch.seedWeightG} กรัม)
          </h3>
          <p className="text-xs text-muted tabular-nums">
            รดน้ำล่าสุด:{' '}
            {overview.todayStats.lastWateredAt
              ? new Date(overview.todayStats.lastWateredAt).toLocaleString('th-TH', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })
              : 'ยังไม่มีการรดน้ำในรอบนี้'}
            {lightTarget > 0 && ` | เป้าหมายแสงวันนี้: ${lightTarget} ชม./วัน (${lightPct}%)`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCancel(!showCancel)}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-rule px-3 text-xs font-medium text-danger hover:bg-danger-soft"
        >
          <XCircle className="h-3.5 w-3.5" />
          ยกเลิกรอบ (กรณีเสียหาย/ขึ้นรา)
        </button>
      </div>

      {errMsg && <p className="rounded bg-danger-soft px-3 py-2 text-sm text-danger">{errMsg}</p>}

      {showCancel && (
        <form onSubmit={handleCancel} className="rounded-md border border-danger bg-danger-soft p-4 space-y-3">
          <p className="text-sm font-semibold text-danger">ยืนยันการยกเลิกรอบการปลูก #{batch.batchNumber}</p>
          <input
            type="text"
            required
            placeholder="ระบุสาเหตุ เช่น พบเชื้อรากลางถาด..."
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            className="h-10 w-full rounded border border-rule bg-surface px-3 text-sm"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="h-9 rounded bg-danger px-4 text-xs font-medium text-accent-ink"
            >
              ยืนยันยกเลิกรอบ
            </button>
            <button
              type="button"
              onClick={() => setShowCancel(false)}
              className="h-9 rounded border border-rule bg-surface px-3 text-xs font-medium text-ink"
            >
              ปิด
            </button>
          </div>
        </form>
      )}

      {/* 6-Step List */}
      <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {batch.allStages.map((s) => {
          const done = s.stageOrder < batch.currentStageOrder;
          const active = s.stageOrder === batch.currentStageOrder;
          return (
            <li
              key={s.stageOrder}
              className={`rounded-md border p-3.5 ${
                active
                  ? 'border-accent bg-accent-soft'
                  : done
                  ? 'border-rule bg-surface-muted'
                  : 'border-rule bg-paper'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink tabular-nums">
                  {s.stageOrder}. {s.nameTh}
                </span>
                <span className="rounded bg-surface px-2 py-0.5 text-muted">
                  {done ? 'เสร็จแล้ว' : active ? 'กำลังทำ' : s.stageType === 'human' ? 'คนทำ' : 'อัตโนมัติ'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-muted tabular-nums">
                อุณหภูมิ {s.tempMinC}-{s.tempMaxC}°C | ความชื้น {s.rhMinPct}-{s.rhMaxPct}% | แสง {s.lightHoursPerDay} ชม.
              </p>
            </li>
          );
        })}
      </ol>

      {/* Active Stage Actions */}
      {curStage && (
        <div className="rounded-md bg-surface-muted p-4 space-y-3">
          {curStage.stageType === 'human' && !isLastStage && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-ink">
                ขั้นตอนนี้ต้องให้ผู้ใช้ดำเนินการและกดยืนยันเพื่อเข้าสู่ขั้นตอนถัดไป
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirm}
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-accent-ink hover:opacity-90"
              >
                <Check className="h-4 w-4" />
                ยืนยันทำขั้นตอนนี้เสร็จแล้ว
              </button>
            </div>
          )}

          {curStage.stageType === 'auto' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-sm text-ink tabular-nums">
                <Clock className="h-4 w-4 text-accent" />
                ขั้นตอนอัตโนมัติ (กำหนด {curStage.durationHours + batch.stageExtendedHours} ชม.)
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExtend(12, false)}
                  className="h-9 rounded border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-paper"
                >
                  ขยายเวลา +12 ชม.
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExtend(0, true)}
                  className="h-9 rounded border border-accent bg-surface px-3 text-xs font-medium text-accent hover:bg-accent-soft"
                >
                  พร้อมเก็บเกี่ยวก่อนกำหนด
                </button>
              </div>
            </div>
          )}

          {isLastStage && (
            <form onSubmit={handleHarvest} className="space-y-3">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Scissors className="h-4 w-4 text-accent" />
                บันทึกน้ำหนักผลผลิตสดเพื่อปิดรอบการปลูก
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs">
                  <span className="mb-1 block text-muted">น้ำหนักผลผลิตสด (กิโลกรัม)</span>
                  <input
                    type="number"
                    required
                    min={0.01}
                    max={10}
                    step="0.001"
                    placeholder="เช่น 0.560"
                    value={yieldKg}
                    onChange={(e) => setYieldKg(e.target.value)}
                    className="h-10 w-full rounded border border-rule bg-surface px-3 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block text-muted">บันทึกเพิ่มเติมหลังเก็บเกี่ยว (ไม่บังคับ)</span>
                  <input
                    type="text"
                    placeholder="เช่น ต้นกรอบ เปลือกหลุดดี..."
                    value={harvestNotes}
                    onChange={(e) => setHarvestNotes(e.target.value)}
                    className="h-10 w-full rounded border border-rule bg-surface px-3 text-sm"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted tabular-nums">
                  {previewRatio
                    ? `อัตราส่วนผลผลิตที่คำนวณได้: ${previewRatio} เท่า (ค่ามาตรฐาน 3.5–4.5 เท่า)`
                    : 'กรอกน้ำหนักเพื่อดูอัตราส่วนผลผลิต (Yield Ratio)'}
                </span>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 rounded-md bg-accent px-4 text-sm font-medium text-accent-ink hover:opacity-90"
                >
                  บันทึกผลผลิตและปิดรอบ
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Observation Notes */}
      <div className="space-y-3 border-t border-rule pt-4">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <FileText className="h-4 w-4 text-muted" />
          บันทึกเหตุการณ์ระหว่างรอบ (แสดงบนกราฟย้อนหลัง)
        </h4>
        <form onSubmit={handleAddNote} className="flex gap-2">
          <input
            type="text"
            placeholder="จดบันทึก เช่น วันที่ 3 เปิดถาดครอบ ต้นสูง 4 ซม..."
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            className="h-10 flex-1 rounded-md border border-rule bg-paper px-3 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !noteText.trim()}
            className="h-10 rounded-md border border-rule bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted disabled:opacity-50"
          >
            เพิ่มบันทึก
          </button>
        </form>
        {notes.length > 0 && (
          <ul className="divide-y divide-rule text-xs">
            {notes.map((n) => (
              <li key={n.id} className="flex items-center justify-between py-2">
                <span className="text-ink">{n.note}</span>
                <span className="text-muted tabular-nums">
                  {new Date(n.created_at).toLocaleString('th-TH', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
