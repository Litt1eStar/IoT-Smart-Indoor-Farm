import { useCallback, useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { api } from './api';
import { ActuatorControls } from './components/ActuatorControls';
import { BatchComparison } from './components/BatchComparison';
import { BatchStepper } from './components/BatchStepper';
import { LiveOverview } from './components/LiveOverview';
import { SystemHealth } from './components/SystemHealth';
import { TelemetryCharts } from './components/TelemetryCharts';
import { TRACE_MAX_POINTS } from './types';
import type { BatchSummary, HealthStats, OverviewResponse, PlantProfile, TracePoint } from './types';

type TabKey = 'overview' | 'batch' | 'history' | 'health';

type Mode = 'dark' | 'light';

function getInitialMode(): Mode {
  return document.documentElement.dataset.mode === 'light' ? 'light' : 'dark';
}

function getInitialTab(): TabKey {
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param === 'batch' || param === 'history' || param === 'health') return param;
  return 'overview';
}

export function App() {
  const [tab, setTab] = useState<TabKey>(getInitialTab);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [profiles, setProfiles] = useState<PlantProfile[]>([]);
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [health, setHealth] = useState<HealthStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [trace, setTrace] = useState<TracePoint[]>([]);
  const [mode, setMode] = useState<Mode>(getInitialMode);

  useEffect(() => {
    document.documentElement.dataset.mode = mode;
    try {
      localStorage.setItem('farm-mode', mode);
    } catch {
      // storage unavailable: the choice lasts for this visit only
    }
  }, [mode]);

  const loadAll = useCallback(async () => {
    try {
      const [ov, prof, bat, hl] = await Promise.all([
        api.getOverview(),
        api.getProfiles(),
        api.getBatches(),
        api.getHealthStats(),
      ]);
      setOverview(ov);
      setProfiles(prof);
      setBatches(bat);
      setHealth(hl);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState(null, '', url.toString());
  }, [tab]);

  // Real-time WebSocket updates without page refresh
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'telemetry' && msg.data) {
            const at = new Date(msg.data.recordedAt).getTime();
            if (Number.isFinite(at)) {
              setTrace((prev) =>
                prev.length > 0 && prev[prev.length - 1].at >= at
                  ? prev
                  : [
                      ...prev,
                      { at, tAvg: msg.data.tAvg, hAvg: msg.data.hAvg, vpdKpa: msg.data.vpdKpa },
                    ].slice(-TRACE_MAX_POINTS)
              );
            }
            setOverview((prev) =>
              prev
                ? {
                    ...prev,
                    telemetry: {
                      recordedAt: msg.data.recordedAt,
                      t1: msg.data.t1,
                      h1: msg.data.h1,
                      dht1Ok: msg.data.dht1Ok,
                      t2: msg.data.t2,
                      h2: msg.data.h2,
                      dht2Ok: msg.data.dht2Ok,
                      tAvg: msg.data.tAvg,
                      hAvg: msg.data.hAvg,
                      vpdKpa: msg.data.vpdKpa,
                      dewPointC: msg.data.dewPointC,
                      moldRisk: msg.data.moldRisk,
                      inOptimalRange: msg.data.inOptimalRange,
                    },
                    water: {
                      ...prev.water,
                      waterPresent: msg.data.waterPresent,
                      remainingPercent: msg.data.waterRemainingPercent,
                      status: msg.data.waterStatus,
                    },
                    actuators: {
                      ...prev.actuators,
                      esp32Online: true,
                      lastSeenAt: msg.data.recordedAt,
                    },
                  }
                : prev
            );
            setHealth((prev) =>
              prev ? { ...prev, esp32Online: true, lastSeenAt: msg.data.recordedAt } : prev
            );
            return;
          }
          if (msg.type === 'actuator_state' && msg.data) {
            if (msg.data.revertedToAuto) {
              loadAll();
              return;
            }
            setOverview((prev) =>
              prev
                ? {
                    ...prev,
                    water: { ...prev.water, waterPresent: msg.data.waterPresent },
                    actuators: {
                      ...prev.actuators,
                      esp32Online: true,
                      pump1: msg.data.pump1,
                      pump2: msg.data.pump2,
                      fan1: msg.data.fan1,
                      fan2: msg.data.fan2,
                      light: msg.data.light,
                    },
                  }
                : prev
            );
            return;
          }
          if (msg.type === 'device_status' && msg.data) {
            setOverview((prev) =>
              prev ? { ...prev, actuators: { ...prev.actuators, esp32Online: msg.data.online } } : prev
            );
            if (!msg.data.online) loadAll();
            return;
          }
        } catch {
          // Fallback to full refresh if payload is malformed
        }
        loadAll();
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [loadAll]);

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'overview', label: 'ภาพรวมและไทม์ไลน์' },
    { key: 'batch', label: 'บันทึกและกราฟเชิงลึก' },
    { key: 'history', label: 'เปรียบเทียบผลผลิต' },
    { key: 'health', label: 'สุขภาพอุปกรณ์' },
  ];

  const activeBatchRecord = batches.find((b) => b.id === overview?.activeBatch?.id);
  const lastReadingAt = overview?.telemetry?.recordedAt ?? null;

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a className="skip" href="#main-workspace">
        ข้ามไปยังพื้นที่ควบคุมหลัก
      </a>

      <header className="sticky top-0 z-[300] border-b border-rule bg-paper">
        <div className="container flex flex-wrap items-center justify-between gap-x-4 xl:flex-nowrap xl:gap-x-6">
          <div className="order-1 min-w-0 py-2.5 xl:shrink-0 xl:py-3">
            <p className="wordmark text-lg leading-tight text-ink">Smart Indoor Farm</p>
            <p className="hidden text-xs text-muted sm:block">ระบบปลูกต้นอ่อนทานตะวันอัจฉริยะ (KMUTT Smart Lab)</p>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="order-2 flex shrink-0 flex-wrap items-center gap-2 py-2 text-xs xl:order-3 xl:gap-3 xl:py-0"
          >
            <span className={`chip ${overview?.actuators.esp32Online ? 'chip-ok' : 'chip-bad'}`}>
              ESP32 {overview?.actuators.esp32Online ? 'ออนไลน์' : 'ออฟไลน์'}
            </span>
            <span className="hidden text-muted sm:inline">
              {wsConnected ? 'ล่าสุด ' : 'ต่อใหม่ '}
              <span className="measured text-ink-2">
                {lastReadingAt
                  ? new Date(lastReadingAt).toLocaleTimeString('th-TH', { hour12: false })
                  : '--:--:--'}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')}
              aria-label={mode === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'}
              title={mode === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
              className="btn min-h-10 w-10 px-0 xl:btn-sm xl:min-h-8 xl:w-9"
            >
              {mode === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav
            aria-label="เมนูหลักแดชบอร์ด"
            className="order-3 -mb-px flex w-full min-w-0 gap-4 overflow-x-auto overflow-y-hidden border-t border-rule/60 [scrollbar-width:none] sm:gap-5 xl:order-2 xl:w-auto xl:flex-1 xl:border-t-0"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? 'page' : undefined}
                className="tab"
              >
                {t.label}
                {t.key === 'overview' && overview && overview.unreadAlerts.length > 0 && (
                  <span className="chip chip-bad measured" aria-label={`แจ้งเตือนที่ยังไม่อ่าน ${overview.unreadAlerts.length} รายการ`}>
                    {overview.unreadAlerts.length}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main id="main-workspace" className="container py-5 sm:py-6 xl:py-8">
        {loading && (
          <div className="space-y-4" aria-busy="true">
            <div className="panels grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-4 p-6">
                  <div className="h-4 w-24 rounded bg-paper-3" />
                  <div className="h-12 w-40 rounded bg-paper-3" />
                  <div className="h-16 w-full rounded bg-paper-3" />
                </div>
              ))}
            </div>
            <p className="text-sm text-muted">กำลังโหลดข้อมูลระบบ Smart Indoor Farm…</p>
          </div>
        )}

        {!loading && error && (
          <div className="panel flex flex-col gap-3 border-bad bg-bad-soft p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-bad">
              เกิดข้อผิดพลาดในการเชื่อมต่อ: {error}
            </p>
            <button type="button" onClick={() => loadAll()} className="btn shrink-0">
              ลองเชื่อมต่อใหม่
            </button>
          </div>
        )}

        {!loading && !error && overview && (
          <>
            {tab === 'overview' && (
              <LiveOverview
                overview={overview}
                profiles={profiles}
                trace={trace}
                stageLogs={activeBatchRecord?.stageLogs || []}
                onRefresh={loadAll}
                onGoToBatchTab={() => setTab('batch')}
                controls={<ActuatorControls overview={overview} onRefresh={loadAll} />}
              />
            )}

            {tab === 'batch' && (
              <div className="space-y-8">
                <BatchStepper
                  overview={overview}
                  notes={activeBatchRecord?.notes || []}
                  stageLogs={activeBatchRecord?.stageLogs || []}
                  onRefresh={loadAll}
                />
                <TelemetryCharts overview={overview} batches={batches} />
              </div>
            )}

            {tab === 'history' && <BatchComparison batches={batches} loading={loading} />}

            {tab === 'health' && <SystemHealth health={health} loading={loading} onRefresh={loadAll} />}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
