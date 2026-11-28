import { describe, expect, it } from 'vitest';
import {
  calculateDewPointC,
  calculateVpdKpa,
  estimateWaterRemainingPercent,
  evaluateBinaryWaterStatus,
  evaluateMoldRisk,
  mergeDualDht,
  shouldPersistTelemetry,
  updateHighHumidityStreakMinutes,
} from '../src/agronomic.js';

describe('Agronomic Calculations', () => {
  it('computes Dew Point (°C) and VPD (kPa) accurately from temp and RH', () => {
    const dewPoint = calculateDewPointC(28, 80);
    const vpd = calculateVpdKpa(28, 80);
    expect(dewPoint).toBeCloseTo(24.2, 1);
    expect(vpd).toBeCloseTo(0.76, 2);
  });

  it('evaluates Mold Risk as high after >120 min at RH > 80% and Temp > 28°C', () => {
    expect(evaluateMoldRisk(29, 82, 125)).toBe('high');
    expect(evaluateMoldRisk(29, 82, 60)).toBe('medium');
    expect(evaluateMoldRisk(26, 62, 0)).toBe('low');
  });

  it('handles single DHT22 NaN failover and detects sensor divergence', () => {
    const failover = mergeDualDht(27.0, 68.0, null, null);
    expect(failover).toEqual({
      tAvg: 27.0,
      hAvg: 68.0,
      divergenceAlert: false,
      degradedSensor: 'dht2',
    });

    const diverged = mergeDualDht(26.0, 65.0, 29.0, 75.0);
    expect(diverged.divergenceAlert).toBe(true);
    expect(diverged.degradedSensor).toBeNull();
    expect(diverged.tAvg).toBe(27.5);
    expect(diverged.hAvg).toBe(70.0);
  });

  it('estimates remaining water percent and flags nearly_empty or empty cutoff', () => {
    expect(estimateWaterRemainingPercent(5000, 4200, true)).toEqual({
      remainingPercent: 16,
      status: 'nearly_empty',
    });

    expect(estimateWaterRemainingPercent(5000, 1000, false)).toEqual({
      remainingPercent: 0,
      status: 'empty',
    });

    expect(estimateWaterRemainingPercent(5000, 1000, true)).toEqual({
      remainingPercent: 80,
      status: 'ok',
    });
  });

  it('throttles TimescaleDB persistence to 60s unless forced by state/alert change', () => {
    const t0 = 1_700_000_000_000;
    expect(shouldPersistTelemetry(t0, null, 60000, false)).toBe(true);
    expect(shouldPersistTelemetry(t0 + 2000, t0, 60000, false)).toBe(false);
    expect(shouldPersistTelemetry(t0 + 30000, t0, 60000, false)).toBe(false);
    expect(shouldPersistTelemetry(t0 + 2000, t0, 60000, true)).toBe(true);
    expect(shouldPersistTelemetry(t0 + 60000, t0, 60000, false)).toBe(true);
  });

  it('tracks high-humidity mold streak by real wall-clock minutes across 2s ticks', () => {
    let streak = 0;
    let prevMs: number | null = null;
    const startMs = 1_700_000_000_000;

    for (let i = 0; i <= 30; i++) {
      const nowMs = startMs + i * 2000;
      streak = updateHighHumidityStreakMinutes(true, streak, prevMs, nowMs);
      prevMs = nowMs;
    }
    expect(streak).toBeCloseTo(1.0, 2);

    streak = updateHighHumidityStreakMinutes(false, streak, prevMs, startMs + 62000);
    expect(streak).toBe(0);
  });

  it('evaluates binary water tank status without percentage estimation', () => {
    expect(evaluateBinaryWaterStatus(true)).toEqual({
      waterPresent: true,
      remainingPercent: 100,
      status: 'ok',
    });
    expect(evaluateBinaryWaterStatus(false)).toEqual({
      waterPresent: false,
      remainingPercent: 0,
      status: 'empty',
    });
  });
});
