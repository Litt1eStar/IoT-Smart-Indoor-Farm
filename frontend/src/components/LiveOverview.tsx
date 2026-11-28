import { useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  CheckCircle2,
  Droplets,
  PlusCircle,
  ShieldAlert,
  Thermometer,
  Wind,
} from 'lucide-react';
import { api } from '../api';
import type { OverviewResponse, PlantProfile } from '../types';

interface Props {
  overview: OverviewResponse;
  profiles: PlantProfile[];
  onRefresh: () => Promise<void>;
  onGoToBatchTab: () => void;
}

function formatThaiDateTime(iso: string | null): string {
  if (!iso) return 'ไม่มีข้อมูล';
  return new Date(iso).toLocaleString('th-TH', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function getRangeBadge(
  value: number | null,
  min: number | undefined,
  max: number | undefined
): { label: string; cls: string } {
  if (value === null || min === undefined || max === undefined) {
    return { label: 'รอข้อมูล', cls: 'bg-surface-muted text-muted' };
  }
  if (value < min) return { label: 'ต่ำไป', cls: 'bg-warn-soft text-warn' };
  if (value > max) return { label: 'สูงไป', cls: 'bg-danger-soft text-danger' };
  return { label: 'อยู่ในช่วง', cls: 'bg-ok-soft text-ok' };
}

export function LiveOverview({ overview, profiles, onRefresh, onGoToBatchTab }: Props) {
  const [seedWeightG, setSeedWeightG] = useState('140');
  const [startingBatch, setStartingBatch] = useState(false);
  const [ackingId, setAckingId] = useState<number | 'all' | null>(null);
  const [alertErr, setAlertErr] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const tel = overview.telemetry;
  const stage = overview.activeBatch?.currentStage ?? null;

  const tempBadge = getRangeBadge(tel?.tAvg ?? null, stage?.tempMinC, stage?.tempMaxC);
  const rhBadge = getRangeBadge(tel?.hAvg ?? null, stage?.rhMinPct, stage?.rhMaxPct);

  const daysSinceStart = overview.activeBatch
    ? Math.max(
        1,
        Math.floor(
          (Date.now() - new Date(overview.activeBatch.startedAt).getTime()) / (24 * 3600 * 1000)
        ) + 1
      )
    : null;

  const expectedHarvestDate = overview.activeBatch
    ? new Date(
        new Date(overview.activeBatch.startedAt).getTime() + 8 * 24 * 3600 * 1000
      ).toLocaleDateString('th-TH', { dateStyle: 'medium' })
    : null;

  async function handleStartBatch(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    const weight = Number(seedWeightG);
    if (!Number.isFinite(weight) || weight <= 0) {
      setErrMsg('กรุณากรอกน้ำหนักเมล็ดแห้งเริ่มต้น (กรัม) ให้ถูกต้อง');
      return;
    }
    setStartingBatch(true);
    try {
      await api.createBatch(profiles[0]?.id || 'sunflower-microgreen', weight);
      await onRefresh();
    } catch (err: any) {
      setErrMsg(err.message);
    } finally {
      setStartingBatch(false);
    }
  }

  async function handleMarkRead(id: number) {
    setAlertErr(null);
    setAckingId(id);
    try {
      await api.markAlertRead(id);
      await onRefresh();
    } catch (err: any) {
      setAlertErr(err.message || 'ไม่สามารถบันทึกการรับทราบได้');
    } finally {
      setAckingId(null);
    }
  }

  async function handleMarkAllRead() {
    setAlertErr(null);
    setAckingId('all');
    try {
      await api.markAllAlertsRead();
      await onRefresh();
    } catch (err: any) {
      setAlertErr(err.message || 'ไม่สามารถบันทึกการอ่านทั้งหมดได้');
    } finally {
      setAckingId(null);
    }
  }

  const moldLabel =
    tel?.moldRisk === 'high'
      ? { text: 'เสี่ยงเชื้อราสูง', cls: 'bg-danger-soft text-danger' }
      : tel?.moldRisk === 'medium'
      ? { text: 'เฝ้าระวังความชื้น', cls: 'bg-warn-soft text-warn' }
      : { text: 'ความเสี่ยงต่ำ', cls: 'bg-ok-soft text-ok' };

  return (
    <div className="space-y-6">
      {/* 1. Active Batch / Next Action Banner */}
      <section className="rounded-lg border border-rule bg-surface p-5">
        {overview.activeBatch ? (
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent tabular-nums">
                  รอบที่ #{overview.activeBatch.batchNumber}
                </span>
                <span className="rounded bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink tabular-nums">
                  วันที่ {daysSinceStart} ของรอบ
                </span>
                <span className="text-xs text-muted tabular-nums">
                  เมล็ดแห้ง {overview.activeBatch.seedWeightG} กรัม
                </span>
              </div>
              <h2 className="text-xl font-semibold text-ink">
                ขั้นตอนที่ {overview.activeBatch.currentStageOrder}: {stage?.nameTh}
              </h2>
              <p className="text-sm text-muted">
                เก็บเกี่ยวที่คาดไว้: <span className="font-medium text-ink">{expectedHarvestDate}</span>
                {stage?.stageType === 'human' && ': รอการยืนยันจากผู้ใช้'}
              </p>
            </div>

            <button
              type="button"
              onClick={onGoToBatchTab}
              className="inline-flex h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:opacity-90"
            >
              จัดการขั้นตอนและบันทึกเหตุการณ์
            </button>
          </div>
        ) : (
          <form onSubmit={handleStartBatch} className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-ink">ยังไม่มีรอบการปลูกที่กำลังทำงาน</h2>
              <p className="text-sm text-muted">
                กรอกน้ำหนักเมล็ดแห้งเริ่มต้น (แนะนำ 120-150 กรัมต่อถาด 50 ซม.) เพื่อเริ่มรอบใหม่
              </p>
              {errMsg && <p className="text-sm font-medium text-danger">{errMsg}</p>}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted">น้ำหนักเมล็ดแห้ง (กรัม)</span>
                <input
                  type="number"
                  min={20}
                  max={500}
                  step="1"
                  value={seedWeightG}
                  onChange={(e) => setSeedWeightG(e.target.value)}
                  className="h-10 w-36 rounded-md border border-rule bg-paper px-3 text-sm tabular-nums"
                />
              </label>
              <button
                type="submit"
                disabled={startingBatch}
                className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:opacity-90 disabled:opacity-50"
              >
                <PlusCircle className="h-4 w-4" />
                {startingBatch ? 'กำลังเริ่มรอบ...' : 'เริ่มรอบต้นอ่อนทานตะวัน'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 2. Sensor Metrics & Agronomic Indices */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-lg border border-rule bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <Thermometer className="h-4 w-4" />
              อุณหภูมิเฉลี่ย
            </span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${tempBadge.cls}`}>
              {tempBadge.label}
            </span>
          </div>
          <p className="mt-2 text-3xl font-semibold text-ink tabular-nums">
            {tel?.tAvg !== null && tel?.tAvg !== undefined ? `${tel.tAvg.toFixed(1)} °C` : '--'}
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            ถาดเพาะ #1: {tel?.t1 !== null && tel?.t1 !== undefined ? `${tel.t1.toFixed(1)}°C` : 'ERR'} | ด้านบน #2:{' '}
            {tel?.t2 !== null && tel?.t2 !== undefined ? `${tel.t2.toFixed(1)}°C` : 'ERR'}
          </p>
        </div>

        <div className="rounded-lg border border-rule bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <Wind className="h-4 w-4" />
              ความชื้นสัมพัทธ์
            </span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${rhBadge.cls}`}>
              {rhBadge.label}
            </span>
          </div>
          <p className="mt-2 text-3xl font-semibold text-ink tabular-nums">
            {tel?.hAvg !== null && tel?.hAvg !== undefined ? `${tel.hAvg.toFixed(1)} %` : '--'}
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            ถาดเพาะ #1: {tel?.h1 !== null && tel?.h1 !== undefined ? `${tel.h1.toFixed(1)}%` : 'ERR'} | ด้านบน #2:{' '}
            {tel?.h2 !== null && tel?.h2 !== undefined ? `${tel.h2.toFixed(1)}%` : 'ERR'}
          </p>
        </div>

        <div className="rounded-lg border border-rule bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <ShieldAlert className="h-4 w-4" />
              VPD และความเสี่ยงรา
            </span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${moldLabel.cls}`}>
              {moldLabel.text}
            </span>
          </div>
          <p className="mt-2 text-3xl font-semibold text-ink tabular-nums">
            {tel?.vpdKpa !== null && tel?.vpdKpa !== undefined ? `${tel.vpdKpa.toFixed(2)} kPa` : '--'}
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            จุดน้ำค้าง (Dew Point):{' '}
            {tel?.dewPointC !== null && tel?.dewPointC !== undefined ? `${tel.dewPointC.toFixed(1)} °C` : '--'}
          </p>
        </div>

        <div className="rounded-lg border border-rule bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <Droplets className="h-4 w-4" />
              ถังน้ำสำรอง
            </span>
            <span
              className={`rounded px-2 py-0.5 text-xs font-medium ${
                overview.water.waterPresent
                  ? 'bg-ok-soft text-ok'
                  : 'bg-danger-soft text-danger'
              }`}
            >
              {overview.water.waterPresent ? 'มีน้ำพร้อมใช้' : 'น้ำหมด (ตัดปั๊ม)'}
            </span>
          </div>
          <p
            className={`mt-2 text-3xl font-semibold ${
              overview.water.waterPresent ? 'text-ink' : 'text-danger'
            }`}
          >
            {overview.water.waterPresent ? 'มีน้ำ' : 'น้ำหมด'}
          </p>
          <p className="mt-2 text-xs text-muted">
            {overview.water.waterPresent
              ? 'เซนเซอร์ XKC-Y25-V: ตรวจพบน้ำปกติ'
              : 'เซนเซอร์ XKC-Y25-V: ไม่พบน้ำ ตัดปั๊มอัตโนมัติ'}
          </p>
        </div>
      </section>

      {/* 3. Unread Alerts */}
      <section className="rounded-lg border border-rule bg-surface p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
            <AlertTriangle className="h-4 w-4 text-warn" />
            การแจ้งเตือนที่ยังไม่อ่าน ({overview.unreadAlerts.length})
          </h3>
          {overview.unreadAlerts.length > 0 && (
            <button
              type="button"
              disabled={ackingId !== null}
              onClick={handleMarkAllRead}
              className="inline-flex h-8 items-center gap-1.5 rounded border border-rule px-3 text-xs font-medium text-muted transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-50"
            >
              <BellOff className="h-3.5 w-3.5" />
              {ackingId === 'all' ? 'กำลังบันทึก...' : 'อ่านทั้งหมดแล้ว'}
            </button>
          )}
        </div>

        {alertErr && (
          <p className="mb-3 rounded bg-danger-soft px-3 py-2 text-sm text-danger">{alertErr}</p>
        )}

        {overview.unreadAlerts.length === 0 ? (
          <div className="flex items-center gap-2 rounded-md bg-surface-muted px-4 py-3 text-sm text-muted">
            <CheckCircle2 className="h-4 w-4 text-ok" />
            ไม่มีการแจ้งเตือนค้างอยู่ ระบบทำงานปกติ
          </div>
        ) : (
          <ul className="divide-y divide-rule">
            {overview.unreadAlerts.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-medium ${
                        a.severity === 'critical'
                          ? 'bg-danger-soft text-danger'
                          : a.severity === 'warning'
                          ? 'bg-warn-soft text-warn'
                          : 'bg-accent-soft text-accent'
                      }`}
                    >
                      {a.severity === 'critical' ? 'วิกฤต' : a.severity === 'warning' ? 'เตือน' : 'แจ้งข้อมูล'}
                    </span>
                    <span className="text-sm font-semibold text-ink">{a.title}</span>
                    <span className="text-xs text-muted tabular-nums">{formatThaiDateTime(a.created_at)}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{a.message}</p>
                </div>
                <button
                  type="button"
                  disabled={ackingId !== null}
                  onClick={() => handleMarkRead(a.id)}
                  className="h-8 shrink-0 rounded border border-rule px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
                >
                  {ackingId === a.id ? 'กำลังบันทึก...' : 'รับทราบ'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
