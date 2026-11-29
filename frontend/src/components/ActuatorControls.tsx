import { useEffect, useRef, useState } from 'react';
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
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);

  const act = overview.actuators;

  useEffect(() => {
    if (!pendingConflict) return;
    confirmBtnRef.current?.focus({ preventScroll: true });
    if (window.innerWidth >= 1024) {
      confirmBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingConflict(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingConflict]);

  useEffect(() => {
    if (errorMsg) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [errorMsg]);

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
            <button type="button" disabled={busy} onClick={returnToAuto} className="btn btn-sm min-h-10 sm:min-h-8">
              กลับอัตโนมัติ
            </button>
          </div>
        ) : (
          <span className="chip chip-instrument">โหมดควบคุมอัตโนมัติทำงานอยู่</span>
        )}
      </div>

      {errorMsg && (
        <div
          ref={errorRef}
          role="alert"
          className="border-b border-rule bg-bad-soft px-5 py-3 text-sm font-medium text-bad"
        >
          {errorMsg}
        </div>
      )}

      {/* Stage conflict: bottom sheet on mobile/tablet so it is immediately tappable, inline banner on desktop */}
      {pendingConflict && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setPendingConflict(null)}
            className="fixed inset-0 z-[390] bg-paper/75 lg:hidden"
          />
          <div
            role="alertdialog"
            aria-labelledby="conflict-title"
            aria-describedby="conflict-desc"
            className="fixed inset-x-0 bottom-0 z-[400] space-y-3.5 border-t-2 border-accent bg-paper-2 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:z-auto lg:border-t-0 lg:border-b lg:border-rule lg:bg-accent-soft lg:px-5 lg:py-4"
          >
            <div>
              <p id="conflict-title" className="text-base font-medium text-accent lg:text-sm">
                คำสั่งขัดกับระยะการเติบโตปัจจุบัน
              </p>
              <p id="conflict-desc" className="mt-1 text-sm text-ink">
                {pendingConflict.warning}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <button
                ref={confirmBtnRef}
                type="button"
                disabled={busy}
                onClick={() => sendCommand({ ...pendingConflict.cmd, forceOverride: true })}
                className="btn btn-on-person min-h-12 w-full text-sm sm:min-h-11 sm:w-auto sm:px-5"
              >
                ยืนยันสั่งงานต่อ (Override 30 นาที)
              </button>
              <button
                type="button"
                onClick={() => setPendingConflict(null)}
                className="btn min-h-12 w-full text-sm sm:min-h-11 sm:w-auto sm:px-5"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </>
      )}

      {/* The relay board: one channel per relay, as wired on the ESP32 */}
      <div className="p-4 sm:p-5">
        <div className="board grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr]">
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

          <div className="board-group md:col-span-2 lg:col-span-1">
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
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <label className="flex items-center justify-between gap-2 text-xs text-muted sm:justify-start">
            ระยะเวลารดน้ำ
            <select
              aria-label="ระยะเวลารดน้ำ"
              value={pulseMs}
              onChange={(e) => setPulseMs(Number(e.target.value))}
              className="measured min-h-11 flex-1 rounded-pill px-3 text-base sm:h-10 sm:min-h-0 sm:flex-none sm:px-2 sm:text-sm"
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
            className="btn min-h-11 w-full sm:min-h-10 sm:w-auto"
          >
            รดน้ำพร้อมกันทั้ง 2 โซน (<span className="measured">{pulseMs / 1000}</span> วินาที)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendCommand({ fan1: !(act.fan1 && act.fan2), fan2: !(act.fan1 && act.fan2) })}
            className="btn min-h-11 w-full sm:min-h-10 sm:w-auto"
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
