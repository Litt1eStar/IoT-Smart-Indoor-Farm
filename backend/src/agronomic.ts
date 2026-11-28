import type { DualDhtMergeResult, MoldRiskLevel, WaterEstimateResult } from './types.js';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes Dew Point (°C) using the Magnus-Tetens approximation.
 */
export function calculateDewPointC(tempC: number, rhPercent: number): number {
  const rh = Math.min(Math.max(rhPercent, 1), 100);
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(rh / 100) + (a * tempC) / (b + tempC);
  return round2((b * gamma) / (a - gamma));
}

/**
 * Computes Vapor Pressure Deficit (kPa) from air temperature (°C) and RH (%).
 */
export function calculateVpdKpa(tempC: number, rhPercent: number): number {
  const rh = Math.min(Math.max(rhPercent, 0), 100);
  const svpKpa = 0.61078 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const avpKpa = svpKpa * (rh / 100);
  return Math.round(Math.max(0, svpKpa - avpKpa) * 1000) / 1000;
}

/**
 * Evaluates mold risk:
 * - high: RH > 80% & Temp > 28°C sustained > 120 minutes, or dew point spread < 1.5°C
 * - medium: RH > 80% & Temp > 28°C (<= 120 min), or RH >= 78%
 * - low: otherwise
 */
export function evaluateMoldRisk(
  tempC: number,
  rhPercent: number,
  highHumidityMinutes: number
): MoldRiskLevel {
  const dewPoint = calculateDewPointC(tempC, rhPercent);
  const dewSpread = tempC - dewPoint;

  if ((rhPercent > 80 && tempC > 28 && highHumidityMinutes > 120) || dewSpread < 1.5) {
    return 'high';
  }
  if ((rhPercent > 80 && tempC > 28) || rhPercent >= 78) {
    return 'medium';
  }
  return 'low';
}

/**
 * Merges Dual DHT22 readings with single-sensor NaN failover and divergence detection.
 */
export function mergeDualDht(
  t1: number | null,
  h1: number | null,
  t2: number | null,
  h2: number | null
): DualDhtMergeResult {
  const ok1 = t1 !== null && h1 !== null && Number.isFinite(t1) && Number.isFinite(h1);
  const ok2 = t2 !== null && h2 !== null && Number.isFinite(t2) && Number.isFinite(h2);

  if (ok1 && ok2) {
    const tAvg = round2((t1 + t2) / 2);
    const hAvg = round2((h1 + h2) / 2);
    const divergenceAlert = Math.abs(t1 - t2) > 2.0 || Math.abs(h1 - h2) > 8.0;
    return { tAvg, hAvg, divergenceAlert, degradedSensor: null };
  }
  if (ok1) {
    return { tAvg: round2(t1), hAvg: round2(h1), divergenceAlert: false, degradedSensor: 'dht2' };
  }
  if (ok2) {
    return { tAvg: round2(t2), hAvg: round2(h2), divergenceAlert: false, degradedSensor: 'dht1' };
  }
  return { tAvg: null, hAvg: null, divergenceAlert: false, degradedSensor: 'both' };
}

/**
 * Estimates remaining tank water percentage from dead-reckoning usage + physical empty sensor.
 */
export function estimateWaterRemainingPercent(
  capacityMl: number,
  usedMl: number,
  waterPresentSensor: boolean
): WaterEstimateResult {
  if (!waterPresentSensor) {
    return { remainingPercent: 0, status: 'empty' };
  }
  const safeCap = Math.max(1, capacityMl);
  const remainingMl = Math.max(0, safeCap - Math.max(0, usedMl));
  const remainingPercent = Math.round((remainingMl / safeCap) * 100);
  const status = remainingPercent <= 20 ? 'nearly_empty' : 'ok';
  return { remainingPercent, status };
}

/**
 * Binary water tank status driven strictly by the physical XKC-Y25-V sensor (no percentage estimation).
 */
export function evaluateBinaryWaterStatus(waterPresentSensor: boolean): {
  waterPresent: boolean;
  remainingPercent: number;
  status: 'ok' | 'empty';
} {
  const waterPresent = Boolean(waterPresentSensor);
  return {
    waterPresent,
    remainingPercent: waterPresent ? 100 : 0,
    status: waterPresent ? 'ok' : 'empty',
  };
}

/**
 * Throttles TimescaleDB telemetry inserts to once per intervalMs unless forced by an alert/state change.
 */
export function shouldPersistTelemetry(
  nowMs: number,
  lastPersistedAtMs: number | null,
  intervalMs = 60000,
  forcePersist = false
): boolean {
  if (forcePersist || lastPersistedAtMs === null) return true;
  return nowMs - lastPersistedAtMs >= intervalMs;
}

/**
 * Accumulates real wall-clock minutes of high temp+humidity regardless of telemetry interval (e.g. 2s vs 60s).
 */
export function updateHighHumidityStreakMinutes(
  isHighTempAndHumidity: boolean,
  prevStreakMinutes: number,
  prevSampleAtMs: number | null,
  nowMs: number
): number {
  if (!isHighTempAndHumidity) return 0;
  if (prevSampleAtMs === null) return prevStreakMinutes;
  const elapsedMinutes = Math.max(0, nowMs - prevSampleAtMs) / 60000;
  return prevStreakMinutes + elapsedMinutes;
}
