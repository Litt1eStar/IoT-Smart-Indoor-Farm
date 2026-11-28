import { Activity, AlertTriangle, Cpu, Wifi, WifiOff } from 'lucide-react';
import type { HealthStats } from '../types';

interface Props {
  health: HealthStats | null;
  loading: boolean;
}

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hrs} ชม. ${mins} นาที`;
}

export function SystemHealth({ health, loading }: Props) {
  if (loading || !health) {
    return (
      <div className="h-44 animate-pulse rounded-lg border border-rule bg-surface p-6 text-sm text-muted">
        กำลังโหลดสถานะสุขภาพระบบ...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-lg border border-rule bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              {health.esp32Online ? <Wifi className="h-4 w-4 text-ok" /> : <WifiOff className="h-4 w-4 text-danger" />}
              สถานะ ESP32
            </span>
            <span
              className={`rounded px-2 py-0.5 text-xs font-medium ${
                health.esp32Online ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'
              }`}
            >
              {health.esp32Online ? 'ออนไลน์' : 'ออฟไลน์'}
            </span>
          </div>
          <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">
            {formatUptime(health.esp32UptimeS)}
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            ส่งข้อมูลล่าสุด:{' '}
            {health.lastSeenAt
              ? new Date(health.lastSeenAt).toLocaleString('th-TH', {
                  dateStyle: 'short',
                  timeStyle: 'medium',
                })
              : 'ไม่มีข้อมูล'}
          </p>
        </div>

        <div className="rounded-lg border border-rule bg-surface p-4">
          <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <AlertTriangle className="h-4 w-4" />
            การเชื่อมต่อหลุด / อ่านพลาด
          </span>
          <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">
            {health.disconnectCount} / {health.sensorErrorCount}
          </p>
          <p className="mt-2 text-xs text-muted">จำนวนครั้งที่หลุด (LWT) / อ่าน DHT พลาดสะสม</p>
        </div>

        <div className="rounded-lg border border-rule bg-surface p-4">
          <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <Activity className="h-4 w-4" />
            ความต่าง DHT22 สองจุด
          </span>
          <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">
            {health.dhtDeltaT !== null ? `±${health.dhtDeltaT} °C` : '--'} /{' '}
            {health.dhtDeltaH !== null ? `±${health.dhtDeltaH}%` : '--'}
          </p>
          <p className="mt-2 text-xs text-muted">เกณฑ์เตือนเมื่อต่างเกิน 2.0°C หรือ 8.0%RH</p>
        </div>

        <div className="rounded-lg border border-rule bg-surface p-4">
          <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <Cpu className="h-4 w-4" />
            การใช้งานอุปกรณ์สะสม
          </span>
          <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">
            {health.totalPumpMinutes} นาที
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            ปั๊มทำงาน {health.totalPumpPulses} ครั้ง | เปิดไฟ {health.lightOnEvents} รอบ
          </p>
        </div>
      </section>
    </div>
  );
}
