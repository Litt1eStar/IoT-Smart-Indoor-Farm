import { useEffect, useState } from 'react';
import { api } from '../api';
import type { ActuatorCommandRequest, OverviewResponse } from '../types';

interface Props {
  overview: OverviewResponse;
  onRefresh: () => Promise<void>;
}

/** One relay channel on the board: what it is wired to, its switch, and who switched it. */
function Channel({
  relay,
  gpio,
  name,
  sub,
  on,
  person,
  disabled,
  locked,
  onToggle,
}: {
  relay: string;
  gpio: number;
  name: string;
  sub: string;
  on: boolean;
  person: boolean;
  disabled: boolean;
  locked: boolean;
  onToggle: () => void;
}) {
  const toneCls = person ? 'channel--person' : 'channel--instrument';
  return (
    <div className={`channel ${on ? `channel--on ${toneCls}` : ''} ${locked ? 'channel--locked' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="measured text-xs text-ink-2">{relay}</span>
        <span className="measured text-[11px] text-muted">GPIO {gpio}</span>
      </div>

      <div className="min-h-[2.75rem]">
        <p className="text-base leading-tight text-ink">{name}</p>
        <p className="text-xs text-muted">{sub}</p>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${name} ${sub}`}
        disabled={disabled}
        onClick={onToggle}
        className="relay-switch"
      >
        <span className="relay-switch__thumb">{on ? 'เปิด' : 'ปิด'}</span>
      </button>

      <span className="run-bar" aria-hidden="true">
        <span className="run-bar__flow" />
      </span>

      <span
        className={`chip w-full justify-center ${
          locked ? 'chip-bad' : on ? (person ? 'chip-person' : 'chip-instrument') : ''
        }`}
      >
        {locked ? 'ล็อก ถังน้ำหมด' : on ? (person ? 'ทำงาน สั่งเอง' : 'ทำงาน อัตโนมัติ') : 'หยุด'}
      </span>
    </div>
  );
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

  const overrideActive = countdownText !== null;
  const tankEmpty = !overview.water.waterPresent;

  async function returnToAuto() {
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
  }

  return (
    <section aria-labelledby="controls-head" className="panel">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-4">
        <div className="space-y-1">
          <h2 id="controls-head" className="text-lg text-ink">
            ควบคุมอุปกรณ์
          </h2>
          <p className="max-w-[60ch] text-xs text-muted">
            การสั่งงานด้วยตนเองคงอยู่ 30 นาทีแล้วกลับอัตโนมัติ (ปั๊มน้ำทำงานเป็นรอบเวลาเพื่อความปลอดภัย)
          </p>
        </div>
        {overrideActive ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip chip-person">
              สั่งเอง กลับอัตโนมัติใน <span className="measured">{countdownText}</span>
            </span>
            <button type="button" disabled={busy} onClick={returnToAuto} className="btn btn-sm">
              กลับอัตโนมัติ
            </button>
          </div>
        ) : (
          <span className="chip chip-instrument">โหมดควบคุมอัตโนมัติทำงานอยู่</span>
        )}
      </div>

      {errorMsg && (
        <div role="alert" className="border-b border-rule bg-bad-soft px-5 py-3 text-sm font-medium text-bad">
          {errorMsg}
        </div>
      )}

      {/* Stage conflict: a person has to decide */}
      {pendingConflict && (
        <div className="space-y-3 border-b border-rule bg-accent-soft px-5 py-4">
          <div>
            <p className="text-sm font-medium text-accent">คำสั่งขัดกับระยะการเติบโตปัจจุบัน</p>
            <p className="mt-1 text-sm text-ink">{pendingConflict.warning}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => sendCommand({ ...pendingConflict.cmd, forceOverride: true })}
              className="btn btn-sm btn-on-person"
            >
              ยืนยันสั่งงานต่อ (Override 30 นาที)
            </button>
            <button type="button" onClick={() => setPendingConflict(null)} className="btn btn-sm">
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {/* The relay board: one channel per relay, as wired on the ESP32 */}
      <div className="p-4 sm:p-5">
        <div className="board grid grid-cols-1 sm:grid-cols-[2fr_2fr_1fr]">
          <div className="board-group">
            <h3 className="board-group__head">ปั๊มน้ำ (รดจากด้านล่าง)</h3>
            <div className="grid grid-cols-2">
              <Channel
                relay="IN1"
                gpio={33}
                name="ปั๊ม #1"
                sub="โซนซ้าย"
                on={act.pump1}
                person={overrideActive}
                locked={tankEmpty}
                disabled={busy || tankEmpty}
                onToggle={() => sendCommand({ pump1: !act.pump1, duration_ms: pulseMs })}
              />
              <Channel
                relay="IN2"
                gpio={25}
                name="ปั๊ม #2"
                sub="โซนขวา"
                on={act.pump2}
                person={overrideActive}
                locked={tankEmpty}
                disabled={busy || tankEmpty}
                onToggle={() => sendCommand({ pump2: !act.pump2, duration_ms: pulseMs })}
              />
            </div>
          </div>

          <div className="board-group">
            <h3 className="board-group__head">พัดลมระบายอากาศ</h3>
            <div className="grid grid-cols-2">
              <Channel
                relay="IN3"
                gpio={26}
                name="พัดลม #1"
                sub="เป่าเข้า"
                on={act.fan1}
                person={overrideActive}
                locked={false}
                disabled={busy}
                onToggle={() => sendCommand({ fan1: !act.fan1 })}
              />
              <Channel
                relay="IN4"
                gpio={27}
                name="พัดลม #2"
                sub="ดูดออก"
                on={act.fan2}
                person={overrideActive}
                locked={false}
                disabled={busy}
                onToggle={() => sendCommand({ fan2: !act.fan2 })}
              />
            </div>
          </div>

          <div className="board-group">
            <h3 className="board-group__head">ไฟปลูกพืช</h3>
            <Channel
              relay="รีเลย์ไฟ"
              gpio={21}
              name="LAMPTAN T5"
              sub="9W x2"
              on={act.light}
              person={overrideActive}
              locked={false}
              disabled={busy}
              onToggle={() => sendCommand({ light: !act.light })}
            />
          </div>
        </div>

        {/* Group actions */}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-muted">
            ระยะเวลารดน้ำ
            <select
              aria-label="ระยะเวลารดน้ำ"
              value={pulseMs}
              onChange={(e) => setPulseMs(Number(e.target.value))}
              className="measured h-10 rounded-pill px-2 text-sm"
            >
              <option value={5000}>5 วินาที</option>
              <option value={10000}>10 วินาที</option>
              <option value={15000}>15 วินาที</option>
            </select>
          </label>
          <button
            type="button"
            disabled={busy || tankEmpty}
            onClick={() => sendCommand({ pump1: true, pump2: true, duration_ms: pulseMs })}
            className="btn"
          >
            รดน้ำพร้อมกันทั้ง 2 โซน (<span className="measured">{pulseMs / 1000}</span> วินาที)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendCommand({ fan1: !(act.fan1 && act.fan2), fan2: !(act.fan1 && act.fan2) })}
            className="btn"
          >
            {act.fan1 && act.fan2 ? 'ปิดพัดลมทั้งหมด' : 'เปิดพัดลมทั้ง 2 ตัว'}
          </button>
        </div>

        {tankEmpty && (
          <p className="mt-3 text-xs text-bad">ถังน้ำสำรองหมด: ระบบตัดปั๊มอัตโนมัติ</p>
        )}
      </div>
    </section>
  );
}
