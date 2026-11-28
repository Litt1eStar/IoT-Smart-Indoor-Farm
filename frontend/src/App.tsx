import { useCallback, useEffect, useState } from 'react';
import { Sprout } from 'lucide-react';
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
      ws.onmessage = () => {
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
    { key: 'overview', label: 'ภาพรวมและสั่งงาน' },
    { key: 'batch', label: 'รอบการปลูกและกราฟ' },
    { key: 'history', label: 'ประวัติและเปรียบเทียบรอบ' },
    { key: 'health', label: 'สุขภาพระบบ' },
  ];

  const activeBatchRecord = batches.find((b) => b.id === overview?.activeBatch?.id);

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Sprout className="h-6 w-6 text-accent" />
            <div>
              <h1 className="text-lg font-bold leading-tight text-ink">
                Smart Indoor Farm (ต้นอ่อนทานตะวัน)
              </h1>
              <p className="text-xs text-muted">ชั้นวาง #1 ระบบควบคุมอัตโนมัติและวิเคราะห์ผลผลิต</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`rounded px-2.5 py-1 font-medium ${
                overview?.actuators.esp32Online
                  ? 'bg-ok-soft text-ok'
                  : 'bg-danger-soft text-danger'
              }`}
            >
              ESP32: {overview?.actuators.esp32Online ? 'ออนไลน์' : 'ออฟไลน์'}
            </span>
            <span
              className={`rounded px-2.5 py-1 font-medium ${
                wsConnected ? 'bg-accent-soft text-accent' : 'bg-surface-muted text-muted'
              }`}
            >
              เรียลไทม์: {wsConnected ? 'เชื่อมต่อแล้ว' : 'กำลังต่อใหม่'}
            </span>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                tab === t.key
                  ? 'border-accent text-accent'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
              {t.key === 'overview' && overview && overview.unreadAlerts.length > 0 && (
                <span className="ml-1.5 rounded bg-danger-soft px-1.5 py-0.5 text-xs text-danger tabular-nums">
                  {overview.unreadAlerts.length}
                </span>
              )}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {loading && (
          <div className="h-56 animate-pulse rounded-lg border border-rule bg-surface p-6 text-sm text-muted">
            กำลังโหลดข้อมูลระบบ Smart Indoor Farm...
          </div>
        )}

        {!loading && error && (
          <div className="rounded-lg border border-danger bg-danger-soft p-5 text-sm text-danger">
            เกิดข้อผิดพลาดในการเชื่อมต่อ: {error}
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
