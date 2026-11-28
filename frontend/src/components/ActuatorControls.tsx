import { useEffect, useState } from 'react';
import { AlertCircle, Clock, Droplet, Fan, Lightbulb, RotateCcw } from 'lucide-react';
import { api } from '../api';
import type { ActuatorCommandRequest, OverviewResponse } from '../types';

interface Props {
  overview: OverviewResponse;
  onRefresh: () => Promise<void>;
}

export function ActuatorControls({ overview, onRefresh }: Props) {
  const [pulseMs, setPulseMs] = useState(10000);
  const [busy, setBusy] = useState(false);
  const [pendingConflict, setPendingConflict] = useState<{
    cmd: ActuatorCommandRequest;
    warning: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [countdownText, setCountdownText] = useState<string | null>(null);

  const act = overview.actuators;

  useEffect(() => {
    const update = () => {
      if (!act.manualOverrideUntil) {
        setCountdownText(null);
        return;
      }
      const diffMs = new Date(act.manualOverrideUntil).getTime() - Date.now();
      if (diffMs <= 0) {
        setCountdownText(null);
        return;
      }
      const mins = Math.floor(diffMs / 60000);
      const secs = Math.floor((diffMs % 60000) / 1000);
      setCountdownText(`${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [act.manualOverrideUntil]);

  async function sendCommand(cmd: ActuatorCommandRequest) {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.sendActuatorCommand(cmd);
      if ('conflict' in res && res.conflict) {
        if (res.waterEmpty) {
          setErrorMsg(res.warning);
        } else {
          setPendingConflict({ cmd, warning: res.warning });
        }
        return;
      }
      setPendingConflict(null);
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-rule bg-surface p-5">
      <div className="mb-4 flex flex-col gap-3 border-b border-rule pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-ink">ควบคุมอุปกรณ์ (Manual Override)</h3>
          <p className="text-xs text-muted">
            การสั่งงานด้วยตนเองจะคงอยู่ 30 นาทีแล้วกลับเป็นโหมดอัตโนมัติ (ปั๊มน้ำทำงานเป็นรอบเวลาเพื่อความปลอดภัย)
          </p>
        </div>

        {countdownText ? (
          <div className="flex items-center gap-2 rounded-md bg-warn-soft px-3 py-1.5 text-xs font-medium text-warn">
            <Clock className="h-3.5 w-3.5" />
            <span className="tabular-nums">โหมดสั่งเอง (กลับอัตโนมัติใน {countdownText})</span>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setErrorMsg(null);
                setBusy(true);
                try {
                  await api.returnToAutoMode();
                  await onRefresh();
                } catch (err: any) {
                  setErrorMsg(err.message || 'ไม่สามารถกลับโหมดอัตโนมัติได้');
                } finally {
                  setBusy(false);
                }
              }}
              className="ml-1 inline-flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-ink hover:bg-surface-muted disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              กลับอัตโนมัติ
            </button>
          </div>
        ) : (
          <span className="rounded-md bg-ok-soft px-3 py-1.5 text-xs font-medium text-ok">
            โหมดควบคุมอัตโนมัติทำงานอยู่
          </span>
        )}
      </div>

      {errorMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-md bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Stage Conflict Confirmation Banner */}
      {pendingConflict && (
        <div className="mb-4 rounded-md border border-warn bg-warn-soft p-4">
          <p className="text-sm font-semibold text-warn">คำสั่งขัดกับระยะการเติบโตปัจจุบัน</p>
          <p className="mt-1 text-sm text-ink">{pendingConflict.warning}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ ...pendingConflict.cmd, forceOverride: true })}
              className="h-9 rounded bg-warn px-3 text-xs font-medium text-accent-ink hover:opacity-90"
            >
              ยืนยันสั่งงานต่อ (Override 30 นาที)
            </button>
            <button
              type="button"
              onClick={() => setPendingConflict(null)}
              className="h-9 rounded border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Water Pumps (Duration-Based) */}
        <div className="rounded-md bg-surface-muted p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Droplet className="h-4 w-4 text-accent" />
              ปั๊มน้ำ (รดจากด้านล่าง)
            </span>
            <select
              aria-label="ระยะเวลารดน้ำ"
              value={pulseMs}
              onChange={(e) => setPulseMs(Number(e.target.value))}
              className="h-8 rounded border border-rule bg-surface px-2 text-xs tabular-nums"
            >
              <option value={5000}>5 วินาที</option>
              <option value={10000}>10 วินาที</option>
              <option value={15000}>15 วินาที</option>
            </select>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy || !overview.water.waterPresent}
              onClick={() => sendCommand({ pump1: !act.pump1, duration_ms: pulseMs })}
              className={`h-10 rounded text-xs font-medium transition-colors disabled:opacity-40 ${
                act.pump1
                  ? 'bg-accent text-accent-ink'
                  : 'border border-rule bg-surface text-ink hover:bg-paper'
              }`}
            >
              ปั๊ม #1 ซ้าย: {act.pump1 ? 'กำลังทำงาน' : 'เปิดรดน้ำ'}
            </button>
            <button
              type="button"
              disabled={busy || !overview.water.waterPresent}
              onClick={() => sendCommand({ pump2: !act.pump2, duration_ms: pulseMs })}
              className={`h-10 rounded text-xs font-medium transition-colors disabled:opacity-40 ${
                act.pump2
                  ? 'bg-accent text-accent-ink'
                  : 'border border-rule bg-surface text-ink hover:bg-paper'
              }`}
            >
              ปั๊ม #2 ขวา: {act.pump2 ? 'กำลังทำงาน' : 'เปิดรดน้ำ'}
            </button>
          </div>
          <button
            type="button"
            disabled={busy || !overview.water.waterPresent}
            onClick={() => sendCommand({ pump1: true, pump2: true, duration_ms: pulseMs })}
            className="mt-2 h-9 w-full rounded border border-rule bg-surface text-xs font-medium text-ink transition-colors hover:bg-paper disabled:opacity-40"
          >
            รดน้ำพร้อมกันทั้ง 2 โซน ({pulseMs / 1000} วินาที)
          </button>
        </div>

        {/* Fans */}
        <div className="rounded-md bg-surface-muted p-4">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Fan className="h-4 w-4 text-accent" />
            พัดลมระบายอากาศ
          </span>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ fan1: !act.fan1 })}
              className={`h-10 rounded text-xs font-medium transition-colors ${
                act.fan1
                  ? 'bg-accent text-accent-ink'
                  : 'border border-rule bg-surface text-ink hover:bg-paper'
              }`}
            >
              พัดลม #1 เป่าเข้า: {act.fan1 ? 'เปิด' : 'ปิด'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ fan2: !act.fan2 })}
              className={`h-10 rounded text-xs font-medium transition-colors ${
                act.fan2
                  ? 'bg-accent text-accent-ink'
                  : 'border border-rule bg-surface text-ink hover:bg-paper'
              }`}
            >
              พัดลม #2 ดูดออก: {act.fan2 ? 'เปิด' : 'ปิด'}
            </button>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendCommand({ fan1: !(act.fan1 && act.fan2), fan2: !(act.fan1 && act.fan2) })}
            className="mt-2 h-9 w-full rounded border border-rule bg-surface text-xs font-medium text-ink transition-colors hover:bg-paper"
          >
            {act.fan1 && act.fan2 ? 'ปิดพัดลมทั้งหมด' : 'เปิดพัดลมทั้ง 2 ตัว'}
          </button>
        </div>

        {/* Grow Lights */}
        <div className="rounded-md bg-surface-muted p-4">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Lightbulb className="h-4 w-4 text-accent" />
            ไฟปลูกพืช (LAMPTAN T5 9W x2)
          </span>
          <p className="mt-2 text-xs text-muted">
            สถานะปัจจุบัน: <strong className="text-ink">{act.light ? 'เปิดไฟอยู่' : 'ปิดไฟอยู่'}</strong>
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendCommand({ light: !act.light })}
            className={`mt-3 h-10 w-full rounded text-sm font-medium transition-colors ${
              act.light
                ? 'bg-accent text-accent-ink'
                : 'border border-rule bg-surface text-ink hover:bg-paper'
            }`}
          >
            {act.light ? 'สั่งปิดไฟปลูกพืช' : 'สั่งเปิดไฟปลูกพืช'}
          </button>
        </div>
      </div>
    </section>
  );
}
