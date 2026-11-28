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
    <section className="rounded-2xl bg-paper-3 p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-rule-2 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-ink">
            ควบคุมอุปกรณ์ (Manual Override)
          </h2>
          <p className="text-xs text-muted">
            การสั่งงานด้วยตนเองคงอยู่ 30 นาทีแล้วกลับอัตโนมัติ (ปั๊มน้ำทำงานเป็นรอบเวลาเพื่อความปลอดภัย)
          </p>
        </div>

        {countdownText ? (
          <div className="flex flex-wrap items-center gap-2 rounded-pill bg-warn-soft px-3.5 py-1.5 text-xs font-medium text-warn">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-mono tabular-nums">
              โหมดสั่งเอง (กลับอัตโนมัติใน {countdownText})
            </span>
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
              className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-pill bg-paper-2 px-3 text-xs font-medium text-ink transition-colors hover:bg-paper"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              กลับอัตโนมัติ
            </button>
          </div>
        ) : (
          <span className="rounded-pill bg-ok-soft px-3.5 py-1.5 text-xs font-medium text-ok">
            โหมดควบคุมอัตโนมัติทำงานอยู่
          </span>
        )}
      </div>

      {errorMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {errorMsg}
        </div>
      )}

      {/* Stage Conflict Confirmation Banner */}
      {pendingConflict && (
        <div className="mt-4 rounded-xl bg-warn-soft p-4">
          <p className="text-sm font-bold text-warn">คำสั่งขัดกับระยะการเติบโตปัจจุบัน</p>
          <p className="mt-1 text-sm text-ink">{pendingConflict.warning}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ ...pendingConflict.cmd, forceOverride: true })}
              className="h-9 whitespace-nowrap rounded-pill bg-paper-2 px-4 text-xs font-medium text-warn transition-colors hover:bg-paper"
            >
              ยืนยันสั่งงานต่อ (Override 30 นาที)
            </button>
            <button
              type="button"
              onClick={() => setPendingConflict(null)}
              className="h-9 whitespace-nowrap rounded-pill bg-paper-2 px-4 text-xs font-medium text-ink transition-colors hover:bg-paper"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {/* 3 Tactile Control Columns */}
      <div className="mt-5 grid grid-cols-1 divide-y divide-rule-2 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {/* Water Pumps */}
        <div className="pb-5 lg:pb-0 lg:pr-5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <Droplet className="h-4 w-4 text-water" aria-hidden="true" />
              ปั๊มน้ำ (รดจากด้านล่าง)
            </span>
            <select
              aria-label="ระยะเวลารดน้ำ"
              value={pulseMs}
              onChange={(e) => setPulseMs(Number(e.target.value))}
              className="h-8 rounded-pill bg-paper-2 px-3 font-mono text-xs text-ink tabular-nums"
            >
              <option value={5000}>5 วินาที</option>
              <option value={10000}>10 วินาที</option>
              <option value={15000}>15 วินาที</option>
            </select>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={busy || !overview.water.waterPresent}
              onClick={() => sendCommand({ pump1: !act.pump1, duration_ms: pulseMs })}
              className={`h-11 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors ${
                act.pump1
                  ? 'border-water bg-water-soft text-water'
                  : 'border-transparent bg-paper-2 text-ink hover:bg-paper'
              }`}
            >
              ปั๊ม #1 ซ้าย: {act.pump1 ? 'กำลังทำงาน' : 'เปิดรดน้ำ'}
            </button>
            <button
              type="button"
              disabled={busy || !overview.water.waterPresent}
              onClick={() => sendCommand({ pump2: !act.pump2, duration_ms: pulseMs })}
              className={`h-11 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors ${
                act.pump2
                  ? 'border-water bg-water-soft text-water'
                  : 'border-transparent bg-paper-2 text-ink hover:bg-paper'
              }`}
            >
              ปั๊ม #2 ขวา: {act.pump2 ? 'กำลังทำงาน' : 'เปิดรดน้ำ'}
            </button>
          </div>

          <button
            type="button"
            disabled={busy || !overview.water.waterPresent}
            onClick={() => sendCommand({ pump1: true, pump2: true, duration_ms: pulseMs })}
            className="mt-2.5 h-10 w-full whitespace-nowrap rounded-pill bg-paper-2 px-4 text-xs font-medium text-ink transition-colors hover:bg-paper"
          >
            รดน้ำพร้อมกันทั้ง 2 โซน ({pulseMs / 1000} วินาที)
          </button>

          {!overview.water.waterPresent && (
            <p className="mt-2 text-xs text-danger">
              ถังน้ำสำรองหมด: ระบบตัดปั๊มอัตโนมัติ
            </p>
          )}
        </div>

        {/* Ventilation Fans */}
        <div className="py-5 lg:px-5 lg:py-0">
          <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <Fan className="h-4 w-4 text-ok" aria-hidden="true" />
            พัดลมระบายอากาศ
          </span>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ fan1: !act.fan1 })}
              className={`h-11 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors ${
                act.fan1
                  ? 'border-ok bg-ok-soft text-ok'
                  : 'border-transparent bg-paper-2 text-ink hover:bg-paper'
              }`}
            >
              พัดลม #1 เป่าเข้า: {act.fan1 ? 'เปิด' : 'ปิด'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ fan2: !act.fan2 })}
              className={`h-11 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors ${
                act.fan2
                  ? 'border-ok bg-ok-soft text-ok'
                  : 'border-transparent bg-paper-2 text-ink hover:bg-paper'
              }`}
            >
              พัดลม #2 ดูดออก: {act.fan2 ? 'เปิด' : 'ปิด'}
            </button>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendCommand({ fan1: !(act.fan1 && act.fan2), fan2: !(act.fan1 && act.fan2) })}
            className="mt-2.5 h-10 w-full whitespace-nowrap rounded-pill bg-paper-2 px-4 text-xs font-medium text-ink transition-colors hover:bg-paper"
          >
            {act.fan1 && act.fan2 ? 'ปิดพัดลมทั้งหมด' : 'เปิดพัดลมทั้ง 2 ตัว'}
          </button>
        </div>

        {/* Grow Lights */}
        <div className="pt-5 lg:pl-5 lg:pt-0">
          <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <Lightbulb className="h-4 w-4 text-kmutt-orange" aria-hidden="true" />
            ไฟปลูกพืช (LAMPTAN T5 9W x2)
          </span>
          <p className="mt-2 text-xs text-muted">
            สถานะปัจจุบัน:{' '}
            <strong className="font-medium text-ink">
              {act.light ? 'เปิดไฟอยู่' : 'ปิดไฟอยู่'}
            </strong>
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendCommand({ light: !act.light })}
            className={`mt-3 h-11 w-full whitespace-nowrap rounded-xl border px-4 text-sm font-medium transition-colors ${
              act.light
                ? 'border-kmutt-yellow bg-yellow-soft text-ink'
                : 'border-transparent bg-paper-2 text-ink hover:bg-paper'
            }`}
          >
            {act.light ? 'สั่งปิดไฟปลูกพืช' : 'สั่งเปิดไฟปลูกพืช'}
          </button>
        </div>
      </div>
    </section>
  );
}
