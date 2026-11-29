import { useState } from 'react';
import { api } from '../api';
import type { HealthStats } from '../types';

interface Props {
  health: HealthStats | null;
  loading: boolean;
  onRefresh?: () => Promise<void>;
}

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hrs} ชม. ${mins} นาที`;
}

/** How far the two DHT22s disagree, against the alert ceiling. */
function AgreementBar({ label, value, ceiling, unit }: { label: string; value: number | null; ceiling: number; unit: string }) {
  const pct = value !== null ? Math.min(100, Math.round((value / ceiling) * 100)) : 0;
  const over = pct >= 100;
  return (
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-ink">{label}</h3>
        <span className="text-sm text-ink">
          {value !== null ? (
            <>
              <span className="measured">{value}</span> / <span className="measured">{ceiling.toFixed(1)}</span> {unit}
            </>
          ) : (
            'รอข้อมูล'
          )}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-pill bg-paper-3">
        <div
          className={`scale-bar-fill h-full w-full ${over ? 'bg-bad' : 'bg-cool'}`}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
}

export function SystemHealth({ health, loading, onRefresh }: Props) {
  const [testingLine, setTestingLine] = useState(false);
  const [lineFeedback, setLineFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (loading || !health) {
    return (
      <div className="panel h-44 p-6 text-sm text-muted" aria-busy="true">
        กำลังโหลดสถานะสุขภาพระบบ…
      </div>
    );
  }

  async function handleTestLine() {
    setTestingLine(true);
    setLineFeedback(null);
    try {
      await api.sendLineTest();
      setLineFeedback({ ok: true, text: 'ส่งข้อความทดสอบเข้า LINE แล้ว' });
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      setLineFeedback({ ok: false, text: err.message || 'ส่งข้อความเข้า LINE ไม่สำเร็จ' });
      if (onRefresh) await onRefresh();
    } finally {
      setTestingLine(false);
    }
  }

  return (
    <div className="space-y-8">
      <section aria-label="สถานะอุปกรณ์" className="panels grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-3 p-5 xl:p-6">
          <div className="flex items-start justify-between gap-2">
            <h3 className="label">สถานะ ESP32</h3>
            <span className={`chip ${health.esp32Online ? 'chip-ok' : 'chip-bad'}`}>
              {health.esp32Online ? 'ออนไลน์' : 'ออฟไลน์'}
            </span>
          </div>
          <p className="text-3xl leading-none text-ink">{formatUptime(health.esp32UptimeS)}</p>
          <p className="text-xs text-muted">
            ส่งข้อมูลล่าสุด{' '}
            <span className="measured text-ink-2">
              {health.lastSeenAt
                ? new Date(health.lastSeenAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'medium' })
                : 'ไม่มีข้อมูล'}
            </span>
          </p>
        </div>

        <div className="space-y-3 p-5 xl:p-6">
          <h3 className="label">การเชื่อมต่อหลุด / อ่านพลาด</h3>
          <p className="measured whitespace-nowrap text-4xl leading-none text-ink">
            {health.disconnectCount} <span className="text-muted">/</span> {health.sensorErrorCount}
          </p>
          <p className="text-xs text-muted">จำนวนครั้งที่หลุด (LWT) / อ่าน DHT พลาดสะสม</p>
        </div>

        <div className="space-y-3 p-5 xl:p-6">
          <h3 className="label">ความต่าง DHT22 สองจุด</h3>
          <p className="flex flex-wrap items-baseline gap-x-1 text-2xl leading-none text-ink">
            <span>
              <span className="measured">{health.dhtDeltaT !== null ? `±${health.dhtDeltaT}` : '--'}</span>
              <span className="text-base text-muted"> °C</span>
            </span>
            <span className="mx-1 text-muted">/</span>
            <span>
              <span className="measured">{health.dhtDeltaH !== null ? `±${health.dhtDeltaH}` : '--'}</span>
              <span className="text-base text-muted"> %</span>
            </span>
          </p>
          <p className="text-xs text-muted">เกณฑ์เตือนเมื่อต่างเกิน 2.0 °C หรือ 8.0 %RH</p>
        </div>

        <div className="space-y-3 p-5 xl:p-6">
          <h3 className="label">การใช้งานอุปกรณ์สะสม</h3>
          <p className="reading">
            {health.totalPumpMinutes}
            <span className="reading-unit">นาที</span>
          </p>
          <p className="text-xs text-muted">
            ปั๊มทำงาน <span className="measured text-ink-2">{health.totalPumpPulses}</span> ครั้ง
            <span className="mx-2 text-rule-2" aria-hidden="true">|</span>
            เปิดไฟ <span className="measured text-ink-2">{health.lightOnEvents}</span> รอบ
          </p>
        </div>
      </section>

      <section aria-labelledby="dht-head" className="panel">
        <div className="space-y-1 border-b border-rule px-5 py-5 sm:px-6">
          <h2 id="dht-head" className="text-lg text-ink">
            ความสอดคล้องของเซนเซอร์วัดอากาศ 2 จุด (Dual-DHT Agreement)
          </h2>
          <p className="text-xs text-muted">
            เทียบค่าต่างระหว่างเซนเซอร์ระดับถาดเพาะกับด้านบนเทียบกับเพดานแจ้งเตือน
          </p>
        </div>
        <div className="grid grid-cols-1 divide-y divide-rule md:grid-cols-2 md:divide-x md:divide-y-0">
          <AgreementBar label="ความต่างอุณหภูมิ (Δ°C)" value={health.dhtDeltaT} ceiling={2.0} unit="°C" />
          <AgreementBar label="ความต่างความชื้นสัมพัทธ์ (Δ%RH)" value={health.dhtDeltaH} ceiling={8.0} unit="%" />
        </div>
      </section>

      <section aria-labelledby="line-head" className="panel">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-5 sm:px-6">
          <div className="space-y-1">
            <h2 id="line-head" className="text-lg text-ink">
              การแจ้งเตือนผ่าน LINE (LINE Messaging API)
            </h2>
            <p className="text-xs text-muted">
              แจ้งเตือนอัตโนมัติเมื่อใกล้ครบเวลาทำขั้นตอน 30 ถึง 60 นาที, เริ่มงดน้ำก่อนตัด, เปลี่ยนระยะ และเมื่อเกิดเหตุฉุกเฉิน
            </p>
          </div>
          <span className={`chip ${health.lineConfigured ? 'chip-ok' : ''}`}>
            {health.lineConfigured ? 'พร้อมส่งแจ้งเตือน' : 'รอตั้งค่า .env'}
          </span>
        </div>

        <div className="grid grid-cols-1 divide-y divide-rule sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="space-y-1 p-5">
            <p className="label">ผู้รับปลายทาง</p>
            <p className="measured text-sm text-ink">
              {health.lineTargetMasked || 'ยังไม่มี Target ID'}
            </p>
          </div>
          <div className="space-y-1 p-5">
            <p className="label">เตือนล่วงหน้าก่อนจบระยะ</p>
            <p className="text-sm text-ink">
              <span className="measured">{health.lineUpcomingMinutes}</span> นาที (ระยะหลายวัน{' '}
              <span className="measured">60</span> นาที)
            </p>
          </div>
          <div className="space-y-1 p-5">
            <p className="label">ส่งล่าสุด</p>
            <p className="measured text-sm text-ink-2">
              {health.lineLastSentAt
                ? new Date(health.lineLastSentAt).toLocaleString('th-TH', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })
                : 'ยังไม่เคยส่ง'}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-rule px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0 text-xs">
            {lineFeedback ? (
              <p className={lineFeedback.ok ? 'font-medium text-ok' : 'font-medium text-bad'}>
                {lineFeedback.text}
              </p>
            ) : health.lineLastError ? (
              <p className="text-bad">ข้อผิดพลาดล่าสุด: {health.lineLastError}</p>
            ) : (
              <p className="text-muted">
                ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN และ LINE_TARGET_USER_ID ในไฟล์ .env หรือรับ ID อัตโนมัติผ่าน /api/line/webhook
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={testingLine}
            onClick={handleTestLine}
            className="btn min-h-11 w-full shrink-0 sm:min-h-10 sm:w-auto"
          >
            {testingLine ? 'กำลังส่ง…' : 'ส่งข้อความทดสอบ LINE'}
          </button>
        </div>
      </section>
    </div>
  );
}
