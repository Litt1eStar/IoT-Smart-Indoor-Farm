import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { ActuatorControls } from './components/ActuatorControls';
import { BatchComparison } from './components/BatchComparison';
import { BatchStepper } from './components/BatchStepper';
import { LiveOverview } from './components/LiveOverview';
import { SystemHealth } from './components/SystemHealth';
import { TelemetryCharts } from './components/TelemetryCharts';
import type { BatchSummary, HealthStats, OverviewResponse, PlantProfile } from './types';

type TabKey = 'overview' | 'batch' | 'history' | 'health';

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

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a className="skip" href="#main-workspace">
        ข้ามไปยังพื้นที่ควบคุมหลัก
      </a>

      {/* KMUTT Identity Top Accent Bar */}
      <div className="flex h-1.5 w-full" aria-hidden="true">
        <div className="h-full w-2/3 bg-kmutt-orange" />
        <div className="h-full w-1/3 bg-kmutt-yellow" />
      </div>

      <header className="border-b border-rule bg-paper-2">
        <div className="container flex flex-col gap-4 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kmutt-orange text-accent-ink"
              aria-hidden="true"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="4" fill="var(--color-kmutt-yellow)" />
                <path
                  d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div>
              <h1 className="wordmark text-xl text-ink sm:text-2xl">
                Smart Indoor Farm
              </h1>
              <p className="text-xs text-muted">
                ระบบปลูกต้นอ่อนทานตะวันอัจฉริยะ (KMUTT Smart Lab)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented Pill Navigation */}
            <nav
              aria-label="เมนูหลักแดชบอร์ด"
              className="flex gap-1 overflow-x-auto rounded-pill bg-paper-3 p-1"
            >
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-pill px-4 py-1.5 text-sm font-medium transition-colors ${
                    tab === t.key
                      ? 'bg-paper-2 text-accent'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {t.label}
                  {t.key === 'overview' && overview && overview.unreadAlerts.length > 0 && (
                    <span className="ml-2 rounded-pill bg-danger-soft px-1.5 py-0.5 font-mono text-xs text-danger tabular-nums">
                      {overview.unreadAlerts.length}
                    </span>
                  )}
                </button>
              ))}
            </nav>

            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <span
                className={`rounded-pill px-3 py-1 font-medium ${
                  overview?.actuators.esp32Online
                    ? 'bg-ok-soft text-ok'
                    : 'bg-danger-soft text-danger'
                }`}
              >
                ESP32: {overview?.actuators.esp32Online ? 'ออนไลน์' : 'ออฟไลน์'}
              </span>
              <span
                className={`rounded-pill px-3 py-1 font-medium ${
                  wsConnected
                    ? 'bg-accent-soft text-accent'
                    : 'bg-paper-3 text-muted'
                }`}
              >
                {wsConnected ? 'สด 2 วินาที' : 'กำลังต่อใหม่'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main id="main-workspace" className="container py-6">
        {loading && (
          <div className="surface-elevated space-y-4 rounded-2xl p-6">
            <div className="h-6 w-56 animate-pulse rounded bg-paper-3" />
            <div className="h-44 w-full animate-pulse rounded-xl bg-paper-3" />
            <p className="text-sm text-muted">กำลังโหลดข้อมูลระบบ Smart Indoor Farm…</p>
          </div>
        )}

        {!loading && error && (
          <div className="flex flex-col gap-3 rounded-2xl bg-danger-soft p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-danger">
              เกิดข้อผิดพลาดในการเชื่อมต่อ: {error}
            </p>
            <button
              type="button"
              onClick={() => loadAll()}
              className="h-10 shrink-0 whitespace-nowrap rounded-pill bg-paper-2 px-4 text-xs font-medium text-ink transition-colors hover:bg-paper-3"
            >
              ลองเชื่อมต่อใหม่
            </button>
          </div>
        )}

        {!loading && !error && overview && (
          <>
            {tab === 'overview' && (
              <div className="space-y-6">
                <LiveOverview
                  overview={overview}
                  profiles={profiles}
                  onRefresh={loadAll}
                  onGoToBatchTab={() => setTab('batch')}
                />
                <ActuatorControls overview={overview} onRefresh={loadAll} />
              </div>
            )}

            {tab === 'batch' && (
              <div className="space-y-6">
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

            {tab === 'health' && <SystemHealth health={health} loading={loading} />}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
