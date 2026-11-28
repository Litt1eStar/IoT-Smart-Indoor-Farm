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
      <div className="surface-elevated h-44 animate-pulse rounded-xl p-6 text-sm text-muted">
        กำลังโหลดสถานะสุขภาพระบบ…
      </div>
    );
  }

  const tempDeltaPct =
    health.dhtDeltaT !== null ? Math.min(100, Math.round((health.dhtDeltaT / 2.0) * 100)) : 0;
  const rhDeltaPct =
    health.dhtDeltaH !== null ? Math.min(100, Math.round((health.dhtDeltaH / 8.0) * 100)) : 0;

  return (
    <div className="space-y-6">
      <section className="surface-elevated grid grid-cols-1 divide-y divide-rule rounded-2xl md:grid-cols-4 md:divide-x md:divide-y-0">
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
              {health.esp32Online ? (
                <Wifi className="h-4 w-4 text-ok" aria-hidden="true" />
              ) : (
                <WifiOff className="h-4 w-4 text-danger" aria-hidden="true" />
              )}
              สถานะ ESP32
            </span>
            <span
              className={`rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                health.esp32Online ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'
              }`}
            >
              {health.esp32Online ? 'ออนไลน์' : 'ออฟไลน์'}
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-ink tabular-nums">
            {formatUptime(health.esp32UptimeS)}
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            ส่งข้อมูลล่าสุด:{' '}
            <span className="font-mono">
              {health.lastSeenAt
                ? new Date(health.lastSeenAt).toLocaleString('th-TH', {
                    dateStyle: 'short',
                    timeStyle: 'medium',
                  })
                : 'ไม่มีข้อมูล'}
            </span>
          </p>
        </div>

        <div className="p-5">
          <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <AlertTriangle className="h-4 w-4 text-warn" aria-hidden="true" />
            การเชื่อมต่อหลุด / อ่านพลาด
          </span>
          <p className="mt-2 font-display text-2xl font-bold text-ink tabular-nums">
            {health.disconnectCount} / {health.sensorErrorCount}
          </p>
          <p className="mt-2 text-xs text-muted">
            จำนวนครั้งที่หลุด (LWT) / อ่าน DHT พลาดสะสม
          </p>
        </div>

        <div className="p-5">
          <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <Activity className="h-4 w-4 text-kmutt-orange" aria-hidden="true" />
            ความต่าง DHT22 สองจุด
          </span>
          <p className="mt-2 font-display text-2xl font-bold text-ink tabular-nums">
            {health.dhtDeltaT !== null ? `±${health.dhtDeltaT} °C` : '--'} /{' '}
            {health.dhtDeltaH !== null ? `±${health.dhtDeltaH}%` : '--'}
          </p>
          <p className="mt-2 text-xs text-muted">
            เกณฑ์เตือนเมื่อต่างเกิน 2.0 °C หรือ 8.0 %RH
          </p>
        </div>

        <div className="p-5">
          <span className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <Cpu className="h-4 w-4 text-water" aria-hidden="true" />
            การใช้งานอุปกรณ์สะสม
          </span>
          <p className="mt-2 font-display text-2xl font-bold text-ink tabular-nums">
            {health.totalPumpMinutes} นาที
          </p>
          <p className="mt-2 text-xs text-muted tabular-nums">
            ปั๊มทำงาน <span className="font-mono">{health.totalPumpPulses}</span> ครั้ง | เปิดไฟ <span className="font-mono">{health.lightOnEvents}</span> รอบ
          </p>
        </div>
      </section>

      {/* Visual Dual-DHT Agreement Gauge */}
      <section className="surface-elevated rounded-2xl p-5 sm:p-6">
        <h2 className="font-display text-base font-bold text-ink">
          ความสอดคล้องของเซนเซอร์วัดอากาศ 2 จุด (Dual-DHT Agreement)
        </h2>
        <p className="mt-1 text-xs text-muted">
          เทียบค่าต่างระหว่างเซนเซอร์ระดับถาดเพาะกับด้านบนเทียบกับเพดานแจ้งเตือน
        </p>

        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="rounded-xl bg-paper-3 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink">ความต่างอุณหภูมิ (Δ°C)</span>
              <span className="font-mono font-bold text-ink tabular-nums">
                {health.dhtDeltaT !== null ? `${health.dhtDeltaT} / 2.0 °C` : 'รอข้อมูล'}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-pill bg-paper-2">
              <div
                className={`scale-bar-fill h-full w-full rounded-pill ${
                  tempDeltaPct >= 100 ? 'bg-danger' : 'bg-kmutt-orange'
                }`}
                style={{ transform: `scaleX(${tempDeltaPct / 100})` }}
              />
            </div>
          </div>

          <div className="rounded-xl bg-paper-3 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink">ความต่างความชื้นสัมพัทธ์ (Δ%RH)</span>
              <span className="font-mono font-bold text-ink tabular-nums">
                {health.dhtDeltaH !== null ? `${health.dhtDeltaH} / 8.0 %` : 'รอข้อมูล'}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-pill bg-paper-2">
              <div
                className={`scale-bar-fill h-full w-full rounded-pill ${
                  rhDeltaPct >= 100 ? 'bg-danger' : 'bg-water'
                }`}
                style={{ transform: `scaleX(${rhDeltaPct / 100})` }}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
