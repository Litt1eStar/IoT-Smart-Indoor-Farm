import type {
  ActuatorCommandRequest,
  ActuatorConflictError,
  BatchSummary,
  HealthStats,
  OverviewResponse,
  PlantProfile,
  TelemetrySeriesResponse,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };
  const res = await fetch(url, {
    ...init,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.warning || data.error || `HTTP ${res.status}`), {
      status: res.status,
      payload: data,
    });
  }
  return data as T;
}

export const api = {
  getOverview: () => requestJson<OverviewResponse>('/api/overview'),
  getProfiles: () => requestJson<PlantProfile[]>('/api/profiles'),
  getTelemetry: (range: '24h' | 'batch', batchId?: number) => {
    const q = new URLSearchParams({ range });
    if (batchId) q.set('batchId', String(batchId));
    return requestJson<TelemetrySeriesResponse>(`/api/telemetry?${q.toString()}`);
  },
  getBatches: () => requestJson<BatchSummary[]>('/api/batches'),
  getHealthStats: () => requestJson<HealthStats>('/api/health-stats'),
  sendLineTest: () => requestJson<{ ok: boolean }>('/api/line/test', { method: 'POST' }),

  sendActuatorCommand: async (
    cmd: ActuatorCommandRequest
  ): Promise<{ ok: true; manualOverrideUntil: string } | ActuatorConflictError> => {
    const res = await fetch('/api/actuators', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    const data = await res.json();
    if (res.status === 409 && data.conflict) {
      return data as ActuatorConflictError;
    }
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  },

  returnToAutoMode: () => requestJson('/api/actuators/auto', { method: 'POST' }),
  refillWaterTank: () => requestJson('/api/water/refill', { method: 'POST' }),
  markAlertRead: (id: number) => requestJson(`/api/alerts/${id}/read`, { method: 'POST' }),
  markAllAlertsRead: () => requestJson('/api/alerts/read-all', { method: 'POST' }),

  createBatch: (profileId: string, seedWeightG: number, soakHours?: number, blackoutHours?: number) =>
    requestJson('/api/batches', {
      method: 'POST',
      body: JSON.stringify({ profileId, seedWeightG, soakHours, blackoutHours }),
    }),
  setSoakHours: (batchId: number, hours: number) =>
    requestJson(`/api/batches/${batchId}/soak-hours`, {
      method: 'POST',
      body: JSON.stringify({ hours }),
    }),
  setBlackoutHours: (batchId: number, hours: number) =>
    requestJson(`/api/batches/${batchId}/blackout-hours`, {
      method: 'POST',
      body: JSON.stringify({ hours }),
    }),
  confirmBatchStage: (batchId: number) =>
    requestJson(`/api/batches/${batchId}/confirm-stage`, { method: 'POST' }),
  extendBatchStage: (batchId: number, hours: number, earlyHarvest = false) =>
    requestJson(`/api/batches/${batchId}/extend`, {
      method: 'POST',
      body: JSON.stringify({ hours, earlyHarvest }),
    }),
  harvestBatch: (batchId: number, yieldKg: number, notes?: string) =>
    requestJson(`/api/batches/${batchId}/harvest`, {
      method: 'POST',
      body: JSON.stringify({ yieldKg, notes }),
    }),
  cancelBatch: (batchId: number, reason: string) =>
    requestJson(`/api/batches/${batchId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  addBatchNote: (batchId: number, note: string, category = 'observation') =>
    requestJson(`/api/batches/${batchId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note, category }),
    }),
};
