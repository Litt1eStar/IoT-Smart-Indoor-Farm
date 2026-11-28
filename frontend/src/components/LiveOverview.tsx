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
import { BatchTimelineRail } from './BatchTimelineRail';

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
    return { label: 'รอข้อมูล', cls: 'bg-paper-3 text-muted' };
  }
  if (value < min) return { label: 'ต่ำไป', cls: 'bg-warn-soft text-warn' };
  if (value > max) return { label: 'สูงไป', cls: 'bg-danger-soft text-danger' };
  return { label: 'อยู่ในช่วง', cls: 'bg-ok-soft text-ok' };
}

function clampPct(val: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
}

export function LiveOverview({ overview, profiles, onRefresh, onGoToBatchTab }: Props) {
  const [seedWeightG, setSeedWeightG] = useState('140');
  const [startingBatch, setStartingBatch] = useState(false);
  const [refilling, setRefilling] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const tel = overview.telemetry;
  const stage = overview.activeBatch?.currentStage ?? null;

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
      ? { text: 'เสี่ยงเชื้อราสูง', cls: 'bg-danger-soft text-danger', level: 3 }
      : tel?.moldRisk === 'medium'
      ? { text: 'เฝ้าระวังความชื้น', cls: 'bg-warn-soft text-warn', level: 2 }
      : { text: 'ความเสี่ยงต่ำ', cls: 'bg-ok-soft text-ok', level: 1 };

  const tempMinBand = stage ? clampPct(stage.tempMinC, 15, 38) : 30;
  const tempMaxBand = stage ? clampPct(stage.tempMaxC, 15, 38) : 60;
  const tempPin = tel?.tAvg !== null && tel?.tAvg !== undefined ? clampPct(tel.tAvg, 15, 38) : null;

  const rhMinBand = stage ? clampPct(stage.rhMinPct, 30, 100) : 30;
  const rhMaxBand = stage ? clampPct(stage.rhMaxPct, 30, 100) : 65;
  const rhPin = tel?.hAvg !== null && tel?.hAvg !== undefined ? clampPct(tel.hAvg, 30, 100) : null;

  return (
    <div className="space-y-6">
      {/* 1. Hero: Live Hybrid 6-Stage Batch Status Timeline OR Start Launchpad */}
      {overview.activeBatch ? (
        <BatchTimelineRail overview={overview} onGoToBatchTab={onGoToBatchTab} />
      ) : (
        <section className="rounded-2xl bg-yellow-soft p-6">
          <form
            onSubmit={handleStartBatch}
            className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
          >
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-ink">
                พร้อมเริ่มรอบการปลูกต้นอ่อนทานตะวันใหม่
              </h2>
              <p className="text-sm text-ink-2">
                กรอกน้ำหนักเมล็ดแห้งเริ่มต้น (แนะนำ 120 ถึง 150 กรัมต่อถาด 50 ซม.) เพื่อเปิดไทม์ไลน์ 6 ขั้นตอนอัตโนมัติ
              </p>
              {errMsg && <p className="text-sm font-medium text-danger">{errMsg}</p>}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-ink-2">
                  น้ำหนักเมล็ดแห้ง (กรัม)
                </span>
                <input
                  type="number"
                  name="seedWeightG"
                  min={20}
                  max={500}
                  step="1"
                  value={seedWeightG}
                  onChange={(e) => setSeedWeightG(e.target.value)}
                  className="h-10 w-36 rounded-pill bg-paper-2 px-4 font-mono text-sm text-ink tabular-nums"
                />
              </label>
              <button
                type="submit"
                disabled={startingBatch}
                className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-pill bg-accent px-5 text-sm font-medium text-accent-ink transition-colors hover:opacity-90"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                {startingBatch ? 'กำลังเริ่มรอบ…' : 'เริ่มรอบต้นอ่อนทานตะวัน'}
              </button>
            </div>
          </form>
        </section>
      )}

      {errMsg && overview.activeBatch && (
        <div className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          {errMsg}
        </div>
      )}

      {/* 2. Visual Comfort-Band Sensor Gauges (4-col open daylight island, zero nested cards) */}
      <section
        aria-label="ค่าเซนเซอร์และช่วงเหมาะสมแบบเรียลไทม์"
        className="surface-elevated grid grid-cols-1 divide-y divide-rule rounded-2xl sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0"
      >
        {/* Temperature Gauge */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <Thermometer className="h-4 w-4 text-kmutt-orange" aria-hidden="true" />
              อุณหภูมิเฉลี่ย
            </span>
            <span className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${tempBadge.cls}`}>
              {tempBadge.label}
            </span>
          </div>

          <p className="mt-2 font-display text-3xl font-bold text-ink tabular-nums">
            {tel?.tAvg !== null && tel?.tAvg !== undefined ? `${tel.tAvg.toFixed(1)} °C` : '--'}
          </p>

          {/* Comfort-Band Range Bar (15°C to 38°C) */}
          <div className="relative mt-3 h-2 w-full rounded-pill bg-paper-3">
            <div
              className="absolute top-0 h-full rounded-pill bg-ok-soft"
              style={{
                left: `${tempMinBand}%`,
                width: `${Math.max(4, tempMaxBand - tempMinBand)}%`,
              }}
            />
            {tempPin !== null && (
              <div
                className="absolute -top-1 h-4 w-2 -translate-x-1/2 rounded-pill bg-kmutt-orange"
                style={{ left: `${tempPin}%` }}
              />
            )}
          </div>

          <p className="mt-2.5 text-xs text-muted tabular-nums">
            ถาดเพาะ #1: <span className="font-mono">{tel?.t1 !== null && tel?.t1 !== undefined ? `${tel.t1.toFixed(1)}°` : 'ERR'}</span> | ด้านบน #2:{' '}
            <span className="font-mono">{tel?.t2 !== null && tel?.t2 !== undefined ? `${tel.t2.toFixed(1)}°` : 'ERR'}</span>
          </p>
        </div>

        {/* Humidity Gauge */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <Wind className="h-4 w-4 text-water" aria-hidden="true" />
              ความชื้นสัมพัทธ์
            </span>
            <span className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${rhBadge.cls}`}>
              {rhBadge.label}
            </span>
          </div>

          <p className="mt-2 font-display text-3xl font-bold text-ink tabular-nums">
            {tel?.hAvg !== null && tel?.hAvg !== undefined ? `${tel.hAvg.toFixed(1)} %` : '--'}
          </p>

          {/* Comfort-Band Range Bar (30% to 100%) */}
          <div className="relative mt-3 h-2 w-full rounded-pill bg-paper-3">
            <div
              className="absolute top-0 h-full rounded-pill bg-ok-soft"
              style={{
                left: `${rhMinBand}%`,
                width: `${Math.max(4, rhMaxBand - rhMinBand)}%`,
              }}
            />
            {rhPin !== null && (
              <div
                className="absolute -top-1 h-4 w-2 -translate-x-1/2 rounded-pill bg-water"
                style={{ left: `${rhPin}%` }}
              />
            )}
          </div>

          <p className="mt-2.5 text-xs text-muted tabular-nums">
            ถาดเพาะ #1: <span className="font-mono">{tel?.h1 !== null && tel?.h1 !== undefined ? `${tel.h1.toFixed(1)}%` : 'ERR'}</span> | ด้านบน #2:{' '}
            <span className="font-mono">{tel?.h2 !== null && tel?.h2 !== undefined ? `${tel.h2.toFixed(1)}%` : 'ERR'}</span>
          </p>
        </div>

        {/* VPD & 3-Step Mold Risk */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <ShieldAlert className="h-4 w-4 text-warn" aria-hidden="true" />
              VPD และเชื้อรา
            </span>
            <span className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${moldLabel.cls}`}>
              {moldLabel.text}
            </span>
          </div>

          <p className="mt-2 font-display text-3xl font-bold text-ink tabular-nums">
            {tel?.vpdKpa !== null && tel?.vpdKpa !== undefined ? `${tel.vpdKpa.toFixed(2)} kPa` : '--'}
          </p>

          <div className="mt-3 grid grid-cols-3 gap-1.5" aria-hidden="true">
            <div className={`h-2 rounded-pill ${moldLabel.level >= 1 ? 'bg-ok' : 'bg-paper-3'}`} />
            <div className={`h-2 rounded-pill ${moldLabel.level >= 2 ? 'bg-warn' : 'bg-paper-3'}`} />
            <div className={`h-2 rounded-pill ${moldLabel.level >= 3 ? 'bg-danger' : 'bg-paper-3'}`} />
          </div>

          <p className="mt-2.5 text-xs text-muted tabular-nums">
            จุดน้ำค้าง:{' '}
            <span className="font-mono">
              {tel?.dewPointC !== null && tel?.dewPointC !== undefined
                ? `${tel.dewPointC.toFixed(1)} °C`
                : '--'}
            </span>
          </p>
        </div>

        {/* Water Tank Gauge */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <Droplets className="h-4 w-4 text-water" aria-hidden="true" />
              ถังน้ำสำรอง
            </span>
            <span
              className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                overview.water.status === 'empty'
                  ? 'bg-danger-soft text-danger'
                  : overview.water.status === 'nearly_empty'
                  ? 'bg-warn-soft text-warn'
                  : 'bg-ok-soft text-ok'
              }`}
            >
              {overview.water.status === 'empty'
                ? 'น้ำหมด (ตัดปั๊ม)'
                : overview.water.status === 'nearly_empty'
                ? 'น้ำใกล้หมด'
                : 'มีน้ำพร้อมใช้'}
            </span>
          </div>

          <p className="mt-2 font-display text-3xl font-bold text-ink tabular-nums">
            {overview.water.remainingPercent}%
          </p>

          <div className="mt-3 h-2 w-full overflow-hidden rounded-pill bg-paper-3">
            <div
              className={`scale-bar-fill h-full w-full rounded-pill ${
                overview.water.status === 'empty'
                  ? 'bg-danger'
                  : overview.water.status === 'nearly_empty'
                  ? 'bg-warn'
                  : 'bg-water'
              }`}
              style={{
                transform: `scaleX(${Math.max(0, Math.min(100, overview.water.remainingPercent)) / 100})`,
              }}
            />
          </div>

          <button
            type="button"
            disabled={refilling}
            onClick={handleRefill}
            className="mt-3 h-8 w-full whitespace-nowrap rounded-pill bg-paper-3 px-3 text-xs font-medium text-ink transition-colors hover:bg-rule"
          >
            {refilling ? 'กำลังบันทึก…' : 'เติมน้ำเต็มถัง (รีเซ็ตตัวนับ)'}
          </button>
        </div>
      </section>

      {/* 3. Compact Smart Alerts Strip */}
      {overview.unreadAlerts.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-2xl bg-ok-soft px-4 py-3 text-sm font-medium text-ok">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>ไม่มีการแจ้งเตือนค้างอยู่ สภาพแวดล้อมและอุปกรณ์ทำงานปกติ</span>
        </div>
      ) : (
        <section className="surface-elevated rounded-2xl p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <AlertTriangle className="h-4 w-4 text-warn" aria-hidden="true" />
              การแจ้งเตือนที่ยังไม่อ่าน ({overview.unreadAlerts.length})
            </h3>
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-pill bg-paper-3 px-3.5 text-xs font-medium text-ink-2 transition-colors hover:bg-rule hover:text-ink"
            >
              <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
              อ่านทั้งหมดแล้ว
            </button>
          </div>

          <ul className="divide-y divide-rule">
            {overview.unreadAlerts.map((a) => (
              <li
                key={a.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                        a.severity === 'critical'
                          ? 'bg-danger-soft text-danger'
                          : a.severity === 'warning'
                          ? 'bg-warn-soft text-warn'
                          : 'bg-accent-soft text-accent'
                      }`}
                    >
                      {a.severity === 'critical'
                        ? 'วิกฤต'
                        : a.severity === 'warning'
                        ? 'เตือน'
                        : 'แจ้งข้อมูล'}
                    </span>
                    <span className="text-sm font-medium text-ink">{a.title}</span>
                    <span className="font-mono text-xs text-muted tabular-nums">
                      {formatThaiDateTime(a.created_at)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{a.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleMarkRead(a.id)}
                  className="h-9 shrink-0 whitespace-nowrap rounded-pill bg-paper-3 px-4 text-xs font-medium text-ink transition-colors hover:bg-rule"
                >
                  รับทราบ
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
